/**
 * @module components/admin/backups/types
 * @description Types et formatage partagés par les cartes d'administration des sauvegardes.
 */

export interface BackupConfigItem {
	id: string;
	name: string;
	webdavUrl: string;
	webdavUsername: string;
	hasPassword: boolean;
	frequency: 'daily' | 'weekly' | 'manual';
	retentionCount: number;
	chunkSizeMb: number;
	enabled: boolean;
	lastRunAt: string | null;
	lastRunStatus: string | null;
	lastRunError: string | null;
}

export interface RestoreStatusState {
	status: 'idle' | 'running' | 'success' | 'error';
	error?: string | null;
}

export interface BackupInspectResult {
	inspectToken: string;
	isEncrypted: boolean;
	manifest: {
		createdAt: string;
		instance: { url: string };
		stats: {
			databaseSizeBytes: number;
			uploadsCount: number;
			uploadsSizeBytes: number;
		};
	};
}

import { formatFullDate } from '#lib/dates.ts';
import { t } from '#lib/i18n/index.ts';

export function formatBackupDate(iso: string | null): string {
	if (!iso) return t('admin.backups.dateNever');
	const d = new Date(iso);
	if (isNaN(d.getTime())) return t('admin.backups.dateUnknown');
	return formatFullDate(d, { withTime: true });
}
