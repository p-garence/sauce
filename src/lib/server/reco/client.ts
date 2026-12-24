/**
 * @module server/reco/client
 * @description Client HTTP typé avec timeouts courts et circuit-breaker en mémoire pour communiquer avec les moteurs social_reco.
 */

import type { RecoAlgorithmManifest } from '#lib/types/reco.ts';

export interface RecoServerTarget {
	id: string;
	baseUrl: string;
	apiToken: string;
}

export interface RecoIngestPostPayload {
	originDomain: string;
	postId: string;
	authorUsername: string;
	mediaType: 'text' | 'image' | 'video' | 'carousel';
	tags: string[];
	likesCount: number;
	commentsCount: number;
	createdAt: string;
}

export interface RecoIngestEventPayload {
	anonActorKey: string;
	action: 'add' | 'remove';
	kind: 'like' | 'comment' | 'hide' | 'follow';
	originDomain: string;
	postId?: string;
	authorUsername?: string;
}

export interface RecoEphemeralSeeds {
	likedPostKeys: string[];
	engagedAuthorKeys: string[];
	followedAuthorKeys: string[];
	hiddenPostKeys: string[];
}

export interface RecoRecommendPayload {
	algoId: string;
	params?: Record<string, string | number | boolean>;
	limit: number;
	sessionId?: string | null;
	offset?: number;
	anonActorKey?: string | null;
	ephemeralSeeds?: RecoEphemeralSeeds | null;
	excludePostKeys?: string[];
	excludedDomains?: string[];
}

export interface RecoRecommendResponse {
	algoId: string;
	items: Array<{ originDomain: string; postId: string; score: number }>;
	nextSession: { sessionId: string; nextOffset: number } | null;
}

export interface RecoHealthResponse {
	ok: boolean;
	version: string;
	postsCount: number;
	algorithmsCount: number;
}

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_MS = 30_000;

const circuitBreakers = new Map<string, { failures: number; openUntil: number }>();

export function isRecoCircuitOpen(serverId: string, nowMs = Date.now()): boolean {
	const state = circuitBreakers.get(serverId);
	if (!state) return false;
	if (state.openUntil > nowMs) return true;
	return false;
}

function recordRecoSuccess(serverId: string): void {
	circuitBreakers.delete(serverId);
}

function recordRecoFailure(serverId: string): void {
	const prev = circuitBreakers.get(serverId) ?? { failures: 0, openUntil: 0 };
	const failures = prev.failures + 1;
	circuitBreakers.set(serverId, {
		failures,
		openUntil: failures >= CIRCUIT_FAILURE_THRESHOLD ? Date.now() + CIRCUIT_OPEN_MS : 0
	});
}

const BLOCKED_METADATA_HOSTS = new Set([
	'169.254.169.254',
	'metadata.google.internal',
	'[fd00:ec2::254]',
	'fd00:ec2::254'
]);

export function resetRecoCircuitBreaker(serverId?: string): void {
	if (serverId) {
		circuitBreakers.delete(serverId);
	} else {
		circuitBreakers.clear();
	}
}

export function normalizeRecoBaseUrl(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, '');
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new Error('URL du serveur social_reco invalide (ex: http://localhost:4550).');
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error("L'URL du serveur social_reco doit commencer par http:// ou https://.");
	}
	if (parsed.username || parsed.password) {
		throw new Error("L'URL du serveur social_reco ne doit pas contenir d'identifiants intégrés.");
	}
	if (parsed.search || parsed.hash) {
		throw new Error(
			"L'URL du serveur social_reco ne doit contenir ni paramètres de requête ni ancre."
		);
	}
	if (BLOCKED_METADATA_HOSTS.has(parsed.hostname.toLowerCase())) {
		throw new Error('Hôte du serveur social_reco non autorisé.');
	}
	return trimmed;
}

async function callRecoEndpoint<T>(params: {
	server: RecoServerTarget;
	method: 'GET' | 'POST';
	path: string;
	body?: unknown;
	timeoutMs: number;
	bypassCircuit?: boolean;
}): Promise<T> {
	if (!params.bypassCircuit && isRecoCircuitOpen(params.server.id)) {
		throw new Error('Serveur social_reco temporairement mis en pause (circuit-breaker).');
	}

	const url = `${params.server.baseUrl.replace(/\/+$/, '')}${params.path}`;
	const headers: Record<string, string> = {
		Authorization: `Bearer ${params.server.apiToken}`
	};
	if (params.body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}

	try {
		const res = await fetch(url, {
			method: params.method,
			headers,
			body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
			signal: AbortSignal.timeout(params.timeoutMs)
		});

		const json = (await res.json().catch(() => ({}))) as T & { error?: string };
		if (!res.ok) {
			throw new Error(json.error || `Erreur HTTP ${res.status} depuis social_reco.`);
		}

		recordRecoSuccess(params.server.id);
		return json;
	} catch (err) {
		if (!params.bypassCircuit) {
			recordRecoFailure(params.server.id);
		}
		throw err;
	}
}

export async function fetchRecoHealth(server: RecoServerTarget): Promise<RecoHealthResponse> {
	return callRecoEndpoint<RecoHealthResponse>({
		server,
		method: 'GET',
		path: '/v1/health',
		timeoutMs: 3000,
		bypassCircuit: true
	});
}

export async function fetchRecoAlgorithms(
	server: RecoServerTarget
): Promise<RecoAlgorithmManifest[]> {
	const res = await callRecoEndpoint<{ algorithms: RecoAlgorithmManifest[] }>({
		server,
		method: 'GET',
		path: '/v1/algorithms',
		timeoutMs: 3500,
		bypassCircuit: true
	});
	return Array.isArray(res.algorithms) ? res.algorithms : [];
}

export async function postRecoIngestPosts(
	server: RecoServerTarget,
	posts: RecoIngestPostPayload[],
	options?: { bypassCircuit?: boolean }
): Promise<{ upserted: number }> {
	return callRecoEndpoint<{ upserted: number }>({
		server,
		method: 'POST',
		path: '/v1/ingest/posts',
		body: { posts },
		timeoutMs: 8000,
		bypassCircuit: options?.bypassCircuit
	});
}

export async function postRecoDeletePosts(
	server: RecoServerTarget,
	payload: {
		originDomain: string;
		postIds?: string[];
		authorUsername?: string;
		purgeAllDomain?: boolean;
	}
): Promise<{ deleted: number }> {
	return callRecoEndpoint<{ deleted: number }>({
		server,
		method: 'POST',
		path: '/v1/ingest/posts/delete',
		body: payload,
		timeoutMs: 3500
	});
}

export async function postRecoIngestEvents(
	server: RecoServerTarget,
	events: RecoIngestEventPayload[]
): Promise<{ processed: number }> {
	return callRecoEndpoint<{ processed: number }>({
		server,
		method: 'POST',
		path: '/v1/ingest/events',
		body: { events },
		timeoutMs: 3500
	});
}

export async function postRecoPurgeActor(
	server: RecoServerTarget,
	anonActorKey: string
): Promise<{ purgedEvents: number; purgedFollows: number }> {
	return callRecoEndpoint<{ purgedEvents: number; purgedFollows: number }>({
		server,
		method: 'POST',
		path: '/v1/ingest/actors/purge',
		body: { anonActorKey },
		timeoutMs: 4000,
		bypassCircuit: true
	});
}

export async function postRecoRefreshGraph(
	server: RecoServerTarget
): Promise<{ similarityEdges: number; authorBaselines: number }> {
	return callRecoEndpoint<{ similarityEdges: number; authorBaselines: number }>({
		server,
		method: 'POST',
		path: '/v1/graph/refresh',
		body: {},
		timeoutMs: 10000,
		bypassCircuit: true
	});
}

export async function postRecoRecommend(
	server: RecoServerTarget,
	payload: RecoRecommendPayload
): Promise<RecoRecommendResponse> {
	return callRecoEndpoint<RecoRecommendResponse>({
		server,
		method: 'POST',
		path: '/v1/recommend',
		body: payload,
		timeoutMs: 1500
	});
}
