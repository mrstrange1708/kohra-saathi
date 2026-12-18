import { createHash } from 'node:crypto';
/** AppSync Events channel for a trip: unguessable, derived from the driver token hash, handed only to viewers the API already authorized. */
export const rtChannel = (tokenHash?: string) => (tokenHash ? createHash('sha256').update(`rt:${tokenHash}`).digest('hex').slice(0, 32) : undefined);
