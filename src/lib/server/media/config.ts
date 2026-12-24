/**
 * @module server/media/config
 * @description Constantes, limites, répertoires et types MIME autorisés pour les médias.
 */

import path from 'node:path';

import { HOST_DATA_PATH } from '$app/env/private';

const baseDataFolder = HOST_DATA_PATH || 'data';

export const DATA_DIR = path.resolve(baseDataFolder);
export const UPLOAD_DIR = path.resolve(baseDataFolder, 'uploads');
export const BACKUPS_DIR = path.resolve(baseDataFolder, 'backups');
export const FEDERATION_CACHE_DIR = path.resolve(baseDataFolder, 'federation_cache');
