# Étape 1 : Construction
FROM node:22-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL="postgres://dummy:dummy@localhost:5432/dummy" \
	BETTER_AUTH_SECRET="un-faux-secret-tres-long-pour-passer-le-build" \
	BETTER_AUTH_URL="http://localhost:3000" \
	ORIGIN="http://localhost:3000" \
	npm run build

# Étape 2 : Production
FROM node:22-alpine AS runner

ARG APP_VERSION=0.0.1
ARG BUILD_DATE=""
ARG APP_CHANGELOG=""

LABEL org.opencontainers.image.title="Sauce Social"
LABEL org.opencontainers.image.version="${APP_VERSION}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.description="${APP_CHANGELOG}"

RUN apk add --no-cache ffmpeg libc6-compat postgresql-client

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --chown=node:node package*.json ./
COPY --chown=node:node version.json ./version.json
RUN npm ci --omit=dev

COPY --chown=node:node --from=builder /app/build ./build
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node scripts/migrate.js ./scripts/migrate.js

USER node

EXPOSE 3000

# On chaîne les deux commandes : si scripts/migrate.js réussit, exec remplace sh par Node (PID 1) pour recevoir SIGTERM immédiatement.
CMD ["sh", "-c", "node scripts/migrate.js && exec node build/index.js"]