/**
 * @module types/reco
 * @description Types partagés (client/serveur) pour le Store d'algorithmes de recommandation et la configuration des moteurs social_reco.
 */

export type RecoParamValue = string | number | boolean;
export type RecoParamsRecord = Record<string, RecoParamValue>;

export type RecoAlgorithmParamField =
	| {
			key: string;
			label: string;
			description?: string;
			type: 'range';
			min: number;
			max: number;
			step: number;
			default: number;
	  }
	| {
			key: string;
			label: string;
			description?: string;
			type: 'select';
			options: Array<{ value: string; label: string }>;
			default: string;
	  }
	| {
			key: string;
			label: string;
			description?: string;
			type: 'boolean';
			default: boolean;
	  };

export interface RecoAlgorithmManifest {
	id: string;
	name: string;
	description: string;
	author: string;
	version: string;
	paramsSchema: RecoAlgorithmParamField[];
}

export interface RecoServerPublicSummary {
	id: string;
	name: string;
	baseUrl: string;
	isEnabled: boolean;
	enabledAlgoIds: string[];
	cachedAlgorithms: RecoAlgorithmManifest[];
	lastSyncedAt: string | null;
	createdAt: string;
}

export interface StoreAlgorithmEntry {
	serverId: string;
	serverName: string;
	manifest: RecoAlgorithmManifest;
}
