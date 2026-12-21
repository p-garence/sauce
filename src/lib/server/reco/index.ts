/**
 * @module server/reco
 * @description Point d'entrée barrel du sous-système de recommandation (client HTTP, administration des serveurs,
 * synchronisation temps réel et calcul d'affinité locale).
 */

export * from './client';
export * from './servers';
export * from './localAffinity';
export * from './sync';
