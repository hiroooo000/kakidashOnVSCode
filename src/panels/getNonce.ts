
import * as crypto from 'crypto';

/**
 * Generates a cryptographically strong random nonce for Content Security Policy headers.
 */
export function getNonce(): string {
    return crypto.randomBytes(16).toString('hex');
}
