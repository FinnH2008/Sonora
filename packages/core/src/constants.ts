/**
 * Single source of truth for the default project name.
 * Override at runtime via the APP_NAME environment variable in EnvConfigSchema.
 */
export const DEFAULT_APP_NAME = 'Sonora' as const;

/**
 * Maximum number of tracks allowed when seeding or replacing a Jam/Party queue.
 */
export const MAX_JAM_QUEUE_ITEMS = 2000 as const;
