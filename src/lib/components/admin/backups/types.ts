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

export function formatBackupDate(iso: string | null): string {
	if (!iso) return 'Jamais';
	const d = new Date(iso);
	if (isNaN(d.getTime())) return 'Date inconnue';
	return d.toLocaleString('fr-FR', {
		day: '2-digit',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
}
