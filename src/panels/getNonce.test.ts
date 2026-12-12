import { getNonce } from './getNonce';

describe('getNonce', () => {
    test('should return a 32-character hexadecimal string', () => {
        const nonce = getNonce();
        expect(nonce).toMatch(/^[0-9a-f]{32}$/);
    });

    test('should generate unique nonces across consecutive calls', () => {
        const nonces = new Set<string>();
        for (let i = 0; i < 100; i += 1) {
            nonces.add(getNonce());
        }
        expect(nonces.size).toBe(100);
    });
});
