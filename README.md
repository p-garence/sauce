# Sauce et Ail

> **Statut** : Le projet est actuellement en phase **BETA**.

**Sauce et Ail** est un réseau social auto-hébergeable, fédéré, sans publicité et respectueux de la vie privée.

- **Auto-hébergeable** : tout le monde peut déployer et administrer sa propre instance en quelques minutes avec Docker.
- **Fédéré** : les instances peuvent communiquer entre elles de manière signée (Ed25519), selon les réglages de l'instance et de chaque membre.
- **Transparent** : aucun algorithme opaque imposé ; les flux sont personnalisables et les moteurs de recommandation (`social_reco`) sont optionnels et paramétrables.

Plus d'informations sur **[sauce-et-ail.org](https://sauce-et-ail.org/)** et dans la **[documentation complète (Wiki)](https://sauce-et-ail.org/wiki/)**.

---

## Déployer sur un serveur (auto-hébergement)

### Prérequis

- [Docker](https://docs.docker.com/get-docker/) et [Docker Compose](https://docs.docker.com/compose/install/linux/#install-using-the-repository) installés sur le serveur.
- Un reverse-proxy HTTPS (Nginx, Caddy ou Traefik) pointant vers le port de l'application (par défaut `4539`) — voir le **[guide Reverse proxy HTTPS sur le wiki](https://sauce-et-ail.org/wiki/auto-hebergement/reverse-proxy/)**.

### Installation

```bash
git clone https://github.com/p-garence/sauce_et_ail.git
cd sauce_et_ail
cp .env.example .env
```

Configurez ensuite votre fichier `.env` selon votre serveur (voir la [référence du `.env`](#référence-du-env) ci-dessous), puis lancez la pile :

```bash
docker compose up -d --build
```

L'application démarre, exécute automatiquement les migrations PostgreSQL et devient accessible sur le port configuré (`4539` par défaut).  
Lors de la première visite, le premier utilisateur pourra initialiser le compte administrateur et configurer l'instance (`/admin-setup`).

> Consultez le [guide d'auto-hébergement sur le wiki](https://sauce-et-ail.org/wiki/auto-hebergement/installation/) pour l'installation et l'exploitation en production.

---

## Référence du `.env`

### 1. Essentiel (à configurer en production)

| Variable             | Défaut / Exemple           | Description                                                                                                            |
| :------------------- | :------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| `ORIGIN`             | `https://mon-reseau.fr`    | URL publique de l'instance (sans slash final).                                                                         |
| `BETTER_AUTH_SECRET` | _(secret aléatoire)_       | Clé secrète pour signer les sessions et cookies. **À générer en prod** via `openssl rand -base64 32` dans un terminal. |
| `HOST_DATA_PATH`     | `./data_prod`              | Dossier hôte persistant pour PostgreSQL, les médias (`uploads/`) et les caches.                                        |
| `POSTGRES_USER`      | `root`                     | Utilisateur PostgreSQL du conteneur `db`.                                                                              |
| `POSTGRES_PASSWORD`  | _(mot de passe aléatoire)_ | Mot de passe PostgreSQL. **À générer en prod** via `openssl rand -hex 24` dans un terminal (100 % alphanumérique).     |
| `POSTGRES_DB`        | `social`                   | Nom de la base de données PostgreSQL.                                                                                  |

### 2. Optionnel (fonctionnalités avancées)

#### Stockage & portail

| Variable                    | Défaut / Exemple           | Description                                                                                                                               |
| :-------------------------- | :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `INSTANCE_STORAGE_QUOTA_GB` | _(illimité)_               | Plafond manuel d'espace disque de l'instance en Go (verrouillé côté serveur). Laisser vide pour gérer le plafond depuis `/admin/storage`. |
| `PUBLIC_VITRINE_URL`        | `https://sauce-et-ail.org` | URL du portail vitrine (utilisée pour les liens feuille de route / wiki).                                                                 |

#### Notifications Web Push (VAPID)

Pour générer une paire de clés dans votre terminal : `npx web-push generate-vapid-keys`.

| Variable            | Description                                                                  |
| :------------------ | :--------------------------------------------------------------------------- |
| `PUBLIC_VAPID_KEY`  | Clé publique VAPID pour les notifications push navigateur/PWA.               |
| `VAPID_PRIVATE_KEY` | Clé privée VAPID correspondante.                                             |
| `VAPID_SUBJECT`     | Contact administrateur (`mailto:admin@mon-domaine.fr` ou URL `https://...`). |

#### E-mails SMTP

Si non configuré, les liens de vérification et de réinitialisation de mot de passe s'affichent dans les logs du serveur.

| Variable                  | Défaut / Exemple                    | Description                              |
| :------------------------ | :---------------------------------- | :--------------------------------------- |
| `SMTP_HOST`               | `smtp.exemple.fr`                   | Serveur SMTP.                            |
| `SMTP_PORT`               | `587`                               | Port SMTP (`587` STARTTLS ou `465` SSL). |
| `SMTP_SECURE`             | `false`                             | `true` pour SSL direct (port `465`).     |
| `SMTP_USER` / `SMTP_PASS` | —                                   | Identifiants SMTP.                       |
| `SMTP_FROM`               | `Sauce et Ail <noreply@domaine.fr>` | Adresse d'expéditeur.                    |

#### Mises à jour Docker (`/admin/updates`)

| Variable            | Défaut / Exemple                          | Description                                                                                                  |
| :------------------ | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `UPDATE_SERVER_URL` | `https://registry.sauce-et-ail.org`       | Registre Docker vérifié par `/admin/updates`.                                                                |
| `DOCKER_IMAGE`      | `registry.sauce-et-ail.org/social:latest` | Image Docker de l'instance.                                                                                  |
| `UPDATE_TOKEN`      | _(jeton aléatoire)_                       | Jeton partagé entre l'application et le service `updater`. **À générer en prod** via `openssl rand -hex 32`. |
| `UPDATER_API_URL`   | `http://updater:8080`                     | URL interne du service de mise à jour dans le réseau Docker.                                                 |

### 3. Développement local & hébergement managé (ne pas toucher en auto-hébergement)

| Variable                 | Défaut / Exemple                            | Description                                                                                                                |
| :----------------------- | :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | `postgres://root:...@localhost:5432/social` | Utilisé uniquement par `npm run dev` hors Docker (dans Docker, `docker-compose.yaml` construit l'URL depuis `POSTGRES_*`). |
| `FEDERATION_ALLOW_LOCAL` | `false`                                     | **Dev uniquement** : autorise la fédération HTTP vers `localhost` / IPs privées. **Ne jamais activer en production.**      |
| `ADMIN_SETUP_TOKEN`      | _(vide)_                                    | Jeton optionnel pour verrouiller `/admin-setup` avant la 1ʳᵉ visite (injecté automatiquement par `social_provisioner`).    |
| `INITIAL_ADMIN_EMAIL`    | _(vide)_                                    | Pré-remplit l'adresse e-mail sur `/admin-setup` (injecté automatiquement par `social_provisioner`).                        |

---

## Démarrer en local (développement)

### 1. Configurer l'environnement

```bash
cp .env.example .env
```

`.env.example` contient déjà des valeurs prêtes pour un démarrage local.

### 2. Lancer PostgreSQL et initialiser les dossiers

```bash
docker compose up -d init-folders db
```

### 3. Installer les dépendances et appliquer le schéma

```bash
npm install
npm run db:push
```

### 4. Lancer le serveur de développement

```bash
npm run dev
```

L'application est accessible sur **[http://localhost:5173](http://localhost:5173)**.

### Tester le build Docker en local

```bash
docker compose up -d --build
```

L'application est alors accessible sur **[http://localhost:4539](http://localhost:4539)**.

---

## Scripts disponibles

### Développement & base de données

| Commande              | Description                                                      |
| :-------------------- | :--------------------------------------------------------------- |
| `npm run dev`         | Lance le serveur de développement Vite (`localhost:5173`).       |
| `npm run build`       | Compile le build Node.js de production.                          |
| `npm run db:push`     | Pousse directement le schéma Drizzle dans la BDD locale (dev).   |
| `npm run db:generate` | Génère une migration SQL Drizzle après modification du schéma.   |
| `npm run db:migrate`  | Applique les migrations Drizzle en attente.                      |
| `npm run db:studio`   | Ouvre l'interface visuelle Drizzle Studio pour explorer la base. |

### Vérifications & formatage

| Commande         | Description                                                         |
| :--------------- | :------------------------------------------------------------------ |
| `npm run check`  | Exécute `svelte-kit sync` et vérifie le typage avec `svelte-check`. |
| `npm run lint`   | Vérifie le formatage (`prettier --check`) et les règles `eslint`.   |
| `npm run format` | Formate automatiquement le code source et les tests avec Prettier.  |

### Tests

| Commande                      | Description                                                       |
| :---------------------------- | :---------------------------------------------------------------- |
| `npm run test`                | Exécute la suite complète (unitaires + E2E + E2E fédération).     |
| `npm run test:unit`           | Lance les tests unitaires Vitest.                                 |
| `npm run test:e2e`            | Lance les tests de bout en bout Playwright.                       |
| `npm run test:e2e:federation` | Lance la suite E2E inter-instances (fédération, migration, chat). |

### Audits

| Commande                   | Description                                                        |
| :------------------------- | :----------------------------------------------------------------- |
| `npm run audit:bundle`     | Génère l'analyse visuelle de la taille des bundles client/serveur. |
| `npm run audit:lighthouse` | Exécute l'audit de performance et d'accessibilité Lighthouse.      |

---

## Contribuer

Envie de participer à l'aventure, signaler un bug ou proposer une amélioration ?  
Ouvrez une issue sur le dépôt ou contactez **@p-garence**.
