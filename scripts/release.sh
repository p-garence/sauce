#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Script interactif de publication de version (Tests + Build Docker + Push)
# Usage :
#   ./scripts/release.sh [--skip-e2e] [--skip-tests]
# ==============================================================================

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SKIP_TESTS=false
SKIP_E2E=false
POSITIONAL_ARGS=()

for arg in "$@"; do
	case $arg in
		--skip-tests)
			SKIP_TESTS=true
			;;
		--skip-e2e)
			SKIP_E2E=true
			;;
		*)
			POSITIONAL_ARGS+=("$arg")
			;;
	esac
done

# Charger .env (dev/tests) puis .env.release (prioritaire pour la cible du registre)
if [ -f ".env" ]; then
	set -a
	# shellcheck disable=SC1091
	source .env
	set +a
fi

if [ -f ".env.release" ]; then
	set -a
	# shellcheck disable=SC1091
	source .env.release
	set +a
fi

# Déterminer l'hôte du registre depuis PUSH_REGISTRY_HOST, UPDATE_SERVER_URL ou DOCKER_IMAGE
DEFAULT_REGISTRY_HOST="registry.sauce-et-ail.org"
REGISTRY_HOST=""
if [ -n "${UPDATE_SERVER_URL:-}" ]; then
	REGISTRY_HOST="$(echo "$UPDATE_SERVER_URL" | sed -E 's|^https?://||' | sed -E 's|/.*$||')"
elif [ -n "${DOCKER_IMAGE:-}" ]; then
	REGISTRY_HOST="$(echo "$DOCKER_IMAGE" | cut -d'/' -f1)"
else
	REGISTRY_HOST="$DEFAULT_REGISTRY_HOST"
fi

PUSH_TARGET="${PUSH_REGISTRY_HOST:-$REGISTRY_HOST}"

CURRENT_VERSION="$(node -p "require('./version.json').version")"
SUGGESTED_VERSION="$(node -e "
	const parts = '$CURRENT_VERSION'.split('.').map(Number);
	parts[2] = (parts[2] || 0) + 1;
	console.log(parts.join('.'));
")"

echo "========================================================"
echo " Publication d'une nouvelle version (Sauce Social)"
echo " Registre cible   : ${PUSH_TARGET}/social"
if [ -n "$REGISTRY_HOST" ] && [ "$PUSH_TARGET" != "$REGISTRY_HOST" ]; then
	echo " Registre public  : ${REGISTRY_HOST}/social"
fi
echo " Version actuelle : ${CURRENT_VERSION}"
echo "========================================================"
echo ""

# 1. Saisie interactive de la nouvelle version
TARGET_VERSION="${POSITIONAL_ARGS[0]:-}"
while [ -z "$TARGET_VERSION" ] || ! [[ "$TARGET_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; do
	read -r -p "Nouvelle version (défaut : ${SUGGESTED_VERSION}) : " INPUT_VERSION
	TARGET_VERSION="${INPUT_VERSION:-$SUGGESTED_VERSION}"
	TARGET_VERSION="${TARGET_VERSION#v}"

	if ! [[ "$TARGET_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
		echo "Format invalide : veuillez saisir une version au format X.Y.Z (ex: ${SUGGESTED_VERSION})."
		TARGET_VERSION=""
	fi
done

# 2. Saisie interactive du changelog
CHANGELOG="${POSITIONAL_ARGS[1]:-}"
if [ -z "$CHANGELOG" ]; then
	echo ""
	read -r -p "Notes de version (changelog) : " INPUT_CHANGELOG
	CHANGELOG="${INPUT_CHANGELOG:-Mise à jour vers la version $TARGET_VERSION}"
fi

BUILD_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

echo ""
echo "--------------------------------------------------------"
echo " Récapitulatif :"
echo "   Ancienne version : v${CURRENT_VERSION}"
echo "   Nouvelle version : v${TARGET_VERSION}"
echo "   Changelog        : ${CHANGELOG}"
echo "--------------------------------------------------------"
read -r -p "Confirmer et lancer les tests puis le déploiement ? [O/n] : " CONFIRM
if [[ "${CONFIRM:-O}" =~ ^[nN]$ ]]; then
	echo "Publication annulée."
	exit 0
fi

# 3. Exécution des vérifications et des tests avant toute publication
if [ "$SKIP_TESTS" = false ]; then
	echo ""
	echo "[1/4] Vérification du typage SvelteKit / TypeScript (npm run check)..."
	npm run check

	echo ""
	echo "[2/4] Vérification du formatage et du linter (npm run lint)..."
	npm run lint

	echo ""
	echo "[3/4] Exécution des tests unitaires (Vitest)..."
	npm run test:unit -- --run

	if [ "$SKIP_E2E" = false ]; then
		echo ""
		echo "[4/4] Exécution des tests End-to-End (Playwright)..."
		npm run test:e2e
	else
		echo ""
		echo "[4/4] Tests End-to-End ignorés (--skip-e2e)."
	fi
else
	echo ""
	echo "[!] Vérifications et tests ignorés (--skip-tests)."
fi

# 4. Mise à jour de version.json et package.json
echo ""
echo "Mise à jour de version.json et package.json vers v${TARGET_VERSION}..."
node -e "
	const fs = require('fs');
	const versionData = {
		version: process.argv[1],
		publishedAt: process.argv[2],
		changelog: process.argv[3]
	};
	fs.writeFileSync('version.json', JSON.stringify(versionData, null, '\t') + '\n');

	const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
	pkg.version = process.argv[1];
	fs.writeFileSync('package.json', JSON.stringify(pkg, null, '\t') + '\n');
" "$TARGET_VERSION" "$BUILD_DATE" "$CHANGELOG"

# 5. Construction de l'image Docker
IMAGE_VERSION_TAG="${PUSH_TARGET}/social:${TARGET_VERSION}"
IMAGE_LATEST_TAG="${PUSH_TARGET}/social:latest"

echo ""
echo "Construction de l'image Docker (${IMAGE_VERSION_TAG})..."
docker build \
	--build-arg APP_VERSION="$TARGET_VERSION" \
	--build-arg BUILD_DATE="$BUILD_DATE" \
	--build-arg APP_CHANGELOG="$CHANGELOG" \
	-t "$IMAGE_VERSION_TAG" \
	-t "$IMAGE_LATEST_TAG" \
	.

# 6. Envoi sur le registre Docker
echo ""
echo "Envoi de l'image sur le registre ${PUSH_TARGET}..."
docker push "$IMAGE_VERSION_TAG"
docker push "$IMAGE_LATEST_TAG"

# 7. Création du tag Git annoté (si dépôt Git présent et tag inexistant)
if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
	GIT_TAG="v${TARGET_VERSION}"
	if git rev-parse "$GIT_TAG" >/dev/null 2>&1; then
		echo ""
		echo "Note : le tag Git ${GIT_TAG} existe déjà."
	else
		echo ""
		echo "Création du tag Git ${GIT_TAG}..."
		git tag -a "$GIT_TAG" -m "Release ${GIT_TAG} - ${CHANGELOG}"
	fi
fi

echo ""
echo "========================================================"
echo " Release v${TARGET_VERSION} publiée avec succès !"
echo " Image : ${IMAGE_VERSION_TAG}"
if [ -n "$REGISTRY_HOST" ] && [ "$PUSH_TARGET" != "$REGISTRY_HOST" ]; then
	echo " Public : ${REGISTRY_HOST}/social:${TARGET_VERSION}"
fi
echo " Pensez à exécuter : cd ../social_vitrine && npm run docs:sync"
echo "========================================================"
