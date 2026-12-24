/**
 * @module env
 * @description Déclaration explicite des variables d'environnement SvelteKit 3 (publiques et privées).
 */
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_VAPID_KEY: { public: true, schema: (input) => input },
	VAPID_PRIVATE_KEY: { schema: (input) => input },
	SMTP_HOST: { schema: (input) => input },
	MANAGED_HOSTING: { schema: (input) => input },
	MANAGED_RECO_URL: { schema: (input) => input },
	MANAGED_RECO_TOKEN: { schema: (input) => input },
	PUBLIC_VITRINE_URL: { public: true, schema: (input) => input },
	ORIGIN: { schema: (input) => input },
	BETTER_AUTH_SECRET: { schema: (input) => input },
	SMTP_PORT: { schema: (input) => input },
	SMTP_SECURE: { schema: (input) => input },
	SMTP_USER: { schema: (input) => input },
	SMTP_PASS: { schema: (input) => input },
	SMTP_FROM: { schema: (input) => input },
	VAPID_SUBJECT: { schema: (input) => input },
	ADMIN_SETUP_TOKEN: { schema: (input) => input },
	INITIAL_ADMIN_EMAIL: { schema: (input) => input },
	UPDATE_SERVER_URL: { schema: (input) => input },
	UPDATE_TOKEN: { schema: (input) => input },
	UPDATER_API_URL: { schema: (input) => input },
	DOCKER_IMAGE: { schema: (input) => input },
	RECO_SERVICE_URL: { schema: (input) => input },
	RECO_API_TOKEN: { schema: (input) => input },
	HOST_DATA_PATH: { schema: (input) => input },
	MANAGED_STORAGE_QUOTA_BYTES: { schema: (input) => input },
	INSTANCE_STORAGE_QUOTA_GB: { schema: (input) => input },
	PUBLIC_ORIGIN: { schema: (input) => input },
	BETTER_AUTH_URL: { schema: (input) => input },
	FEDERATION_ALLOW_LOCAL: { schema: (input) => input },
	DATABASE_URL: { schema: (input) => input }
});
