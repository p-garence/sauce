/**
 * @module server/permissions
 * @description Point d'entrée barrel des permissions (blocage global, visibilité SQL et assertions d'accès).
 */

export { UUID_REGEX, isValidUuid } from '#lib/utils/validation.ts';
export * from './blocks';
export * from './visibility';
export * from './assertions';
