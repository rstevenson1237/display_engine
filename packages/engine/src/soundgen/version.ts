/** The version of the library. It is not part of any key: `GENERATION` is. */
export const VERSION = '0.1.0';

/**
 * Rises when, and only when, the samples for an unchanged request can change (docs/handoff/image_tools-soundgen-S1-S3.md A.1). It is the first part of
 * every key, so a rise empties every cache.
 */
export const GENERATION = 1;
