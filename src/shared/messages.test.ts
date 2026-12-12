import { isHostToWebviewMessage, isWebviewToHostMessage } from './messages';

describe('messages type guards', () => {
    test('isHostToWebviewMessage accepts known host message types and rejects others', () => {
        expect(isHostToWebviewMessage({ type: 'update', text: '{}' })).toBe(true);
        expect(isHostToWebviewMessage({ type: 'settings', nodeWidth: 300, customStyles: {} })).toBe(true);
        expect(isHostToWebviewMessage({ type: 'import-response', requestId: '1', data: null })).toBe(true);
        expect(isHostToWebviewMessage({ type: 'confirm-response', requestId: '1', confirmed: true })).toBe(true);

        expect(isHostToWebviewMessage({ type: 'change', text: '{}' })).toBe(false);
        expect(isHostToWebviewMessage({ type: 'unknown' })).toBe(false);
        expect(isHostToWebviewMessage({})).toBe(false);
        expect(isHostToWebviewMessage(null)).toBe(false);
        expect(isHostToWebviewMessage('update')).toBe(false);
    });

    test('isWebviewToHostMessage accepts known webview message types and rejects others', () => {
        expect(isWebviewToHostMessage({ type: 'client:ready' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'change', text: '{}' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'request-undo' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'request-redo' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'clipboard-write', text: 'abc' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'request-import', requestId: '1', format: 'xmind' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'request-export', data: '# Title', format: 'md' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'notify', message: 'Saved', level: 'info' })).toBe(true);
        expect(isWebviewToHostMessage({ type: 'request-confirm', requestId: '1', message: 'Replace?' })).toBe(true);

        expect(isWebviewToHostMessage({ type: 'update', text: '{}' })).toBe(false);
        expect(isWebviewToHostMessage({ type: 'unknown' })).toBe(false);
        expect(isWebviewToHostMessage(undefined)).toBe(false);
        expect(isWebviewToHostMessage(123)).toBe(false);
    });
});
