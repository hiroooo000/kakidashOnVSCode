import * as vscode from 'vscode';
import { TextEncoder } from 'util';
import { MindMapPanel } from './MindMapPanel';

if (typeof globalThis.TextEncoder === 'undefined') {
    Object.defineProperty(globalThis, 'TextEncoder', {
        value: TextEncoder,
        configurable: true,
        writable: true
    });
}

jest.mock('vscode', () => {
    const fileTypeMap: Record<string, number> = {};
    fileTypeMap['File'] = 1;

    const createUri = (fsPath: string) => ({
        fsPath,
        toString: () => `file://${fsPath}`
    });

    class MockRange {
        constructor(public start: number, public end: number) {}
    }

    class MockWorkspaceEdit {
        public replace = jest.fn();
    }

    return {
        window: {
            registerCustomEditorProvider: jest.fn().mockReturnValue({ dispose: jest.fn() }),
            showInformationMessage: jest.fn(),
            showWarningMessage: jest.fn(),
            showOpenDialog: jest.fn(),
            showSaveDialog: jest.fn(),
            showErrorMessage: jest.fn()
        },
        workspace: {
            getConfiguration: jest.fn().mockReturnValue({
                get: jest.fn((_key: string, def?: unknown) => def)
            }),
            onDidChangeTextDocument: jest.fn().mockReturnValue({ dispose: jest.fn() }),
            onDidChangeConfiguration: jest.fn().mockReturnValue({ dispose: jest.fn() }),
            onDidSaveTextDocument: jest.fn().mockReturnValue({ dispose: jest.fn() }),
            applyEdit: jest.fn().mockResolvedValue(true),
            fs: {
                readDirectory: jest.fn().mockResolvedValue([]),
                readFile: jest.fn(),
                writeFile: jest.fn().mockResolvedValue(undefined),
                createDirectory: jest.fn().mockResolvedValue(undefined),
                delete: jest.fn().mockResolvedValue(undefined)
            }
        },
        env: {
            language: 'en',
            clipboard: {
                writeText: jest.fn().mockResolvedValue(undefined)
            }
        },
        commands: {
            executeCommand: jest.fn().mockResolvedValue(undefined)
        },
        uriMock: createUri,
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Uri: {
            joinPath: jest.fn((base: { fsPath: string }, ...segments: string[]) =>
                createUri([base.fsPath, ...segments].join('/'))
            ),
            file: jest.fn((fsPath: string) => createUri(fsPath))
        },
        // eslint-disable-next-line @typescript-eslint/naming-convention
        WorkspaceEdit: MockWorkspaceEdit,
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Range: MockRange,
        // eslint-disable-next-line @typescript-eslint/naming-convention
        FileType: fileTypeMap
    };
}, { virtual: true });

describe('MindMapPanel', () => {
    let context: vscode.ExtensionContext;
    let documentText: string;
    let document: vscode.TextDocument;
    let webviewPanel: vscode.WebviewPanel;
    let receiveMessageHandler: ((message: any) => Promise<void>) | undefined;
    let changeTextDocHandler: ((event: any) => void) | undefined;
    let saveDocHandler: ((doc: any) => void) | undefined;

    beforeEach(() => {
        jest.clearAllMocks();
        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root', children: [] }
        }, null, 2);
        receiveMessageHandler = undefined;
        changeTextDocHandler = undefined;
        saveDocHandler = undefined;
        (vscode.env as unknown as { language: string }).language = 'en';

        context = {
            extensionUri: vscode.Uri.file('/ext')
        } as unknown as vscode.ExtensionContext;

        document = {
            uri: vscode.Uri.file('/workspace/test.mindmap'),
            fileName: '/workspace/test.mindmap',
            lineCount: 1,
            getText: jest.fn(() => documentText),
            lineAt: jest.fn(() => ({
                range: { start: 0, end: documentText.length }
            }))
        } as unknown as vscode.TextDocument;

        webviewPanel = {
            webview: {
                options: {},
                html: '',
                cspSource: 'vscode-webview://mock-csp-source',
                asWebviewUri: jest.fn((uri: vscode.Uri) => uri),
                postMessage: jest.fn().mockResolvedValue(true),
                onDidReceiveMessage: jest.fn((handler: (message: any) => Promise<void>) => {
                    receiveMessageHandler = handler;
                    return { dispose: jest.fn() };
                })
            },
            onDidDispose: jest.fn().mockReturnValue({ dispose: jest.fn() })
        } as unknown as vscode.WebviewPanel;

        (vscode.workspace.onDidChangeTextDocument as jest.Mock).mockImplementation((handler: (event: any) => void) => {
            changeTextDocHandler = handler;
            return { dispose: jest.fn() };
        });

        (vscode.workspace.onDidSaveTextDocument as jest.Mock).mockImplementation((handler: (doc: any) => void) => {
            saveDocHandler = handler;
            return { dispose: jest.fn() };
        });

        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([]);
    });

    test('should register custom editor with retainContextWhenHidden enabled', () => {
        MindMapPanel.register(context);

        expect(vscode.window.registerCustomEditorProvider).toHaveBeenCalledWith(
            'kakidash.mindmap',
            expect.any(MindMapPanel),
            { webviewOptions: { retainContextWhenHidden: true } }
        );
    });

    test('should embed locale from vscode.env.language and omit forced textarea CSS overrides', async () => {
        (vscode.env as unknown as { language: string }).language = 'ja';
        const panel = new MindMapPanel(context);

        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        expect(webviewPanel.webview.html).toContain('locale: "ja"');
        expect(webviewPanel.webview.html).not.toContain('body.vscode-dark textarea');
        expect(webviewPanel.webview.html).not.toContain('body.vscode-high-contrast textarea');
    });

    test('should ignore empty contentChanges and semantically identical JSON updates on document change', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        (webviewPanel.webview.postMessage as jest.Mock).mockClear();

        changeTextDocHandler?.({
            document,
            contentChanges: []
        });
        expect(webviewPanel.webview.postMessage).not.toHaveBeenCalled();

        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root', children: [] }
        }) + '\n';
        changeTextDocHandler?.({
            document,
            contentChanges: [{ text: '\n' }]
        });
        expect(webviewPanel.webview.postMessage).not.toHaveBeenCalled();

        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Updated Externally', children: [] }
        }, null, 2);
        changeTextDocHandler?.({
            document,
            contentChanges: [{ text: 'Updated Externally' }]
        });
        await new Promise((r) => setTimeout(r, 0));
        expect(webviewPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'update',
            text: documentText
        }));
    });

    test('should serialize concurrent change edits and ignore echo from first edit completion', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);
        (webviewPanel.webview.postMessage as jest.Mock).mockClear();

        let resolveFirstEdit: (() => void) | undefined;
        let resolveSecondEdit: (() => void) | undefined;
        let editCount = 0;
        (vscode.workspace.applyEdit as jest.Mock).mockImplementation(() => {
            editCount += 1;
            if (editCount === 1) {
                return new Promise<boolean>((resolve) => {
                    resolveFirstEdit = () => resolve(true);
                });
            }
            if (editCount === 2) {
                return new Promise<boolean>((resolve) => {
                    resolveSecondEdit = () => resolve(true);
                });
            }
            return Promise.resolve(true);
        });

        const text1 = JSON.stringify({ nodeData: { id: 'root', topic: 'Edit 1', children: [] } }, null, 2);
        const text2 = JSON.stringify({ nodeData: { id: 'root', topic: 'Edit 2', children: [] } }, null, 2);

        const firstPromise = receiveMessageHandler?.({ type: 'change', text: text1 });
        const secondPromise = receiveMessageHandler?.({ type: 'change', text: text2 });
        await firstPromise;
        await secondPromise;

        // Only first applyEdit should have started while pending
        expect(vscode.workspace.applyEdit).toHaveBeenCalledTimes(1);

        // First edit finishes, second edit starts, and VS Code emits onDidChangeTextDocument for text1
        documentText = text1;
        resolveFirstEdit?.();
        await new Promise((r) => setTimeout(r, 0));

        expect(vscode.workspace.applyEdit).toHaveBeenCalledTimes(2);

        changeTextDocHandler?.({
            document,
            contentChanges: [{ text: text1 }]
        });

        documentText = text2;
        resolveSecondEdit?.();
        await new Promise((r) => setTimeout(r, 0));

        changeTextDocHandler?.({
            document,
            contentChanges: [{ text: text2 }]
        });
        await new Promise((r) => setTimeout(r, 0));

        expect(webviewPanel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
            type: 'update'
        }));
    });

    test('should read .webp images with image/webp MIME type', async () => {
        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['photo.webp', vscode.FileType.File]
        ]);
        (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(Buffer.from('webp-bytes'));

        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);
        await receiveMessageHandler?.({ type: 'client:ready' });

        const expectedImages: Record<string, string> = {};
        expectedImages['photo.webp'] = `data:image/webp;base64,${Buffer.from('webp-bytes').toString('base64')}`;

        expect(webviewPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'update',
            images: expectedImages
        }));
    });

    test('should use Markdown file filter when exporting with format md', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        const saveUri = vscode.Uri.file('/workspace/test.md');
        (vscode.window.showSaveDialog as jest.Mock).mockResolvedValue(saveUri);

        await receiveMessageHandler?.({
            type: 'request-export',
            data: '# Root',
            format: 'md'
        });

        const expectedFilters: Record<string, string[]> = {};
        expectedFilters['Markdown Files'] = ['md'];

        expect(vscode.window.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({
            filters: expectedFilters
        }));
        expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(1);
        const [writtenUri, writtenBytes] = (vscode.workspace.fs.writeFile as jest.Mock).mock.calls[0];
        expect(writtenUri).toBe(saveUri);
        expect(Array.from(writtenBytes as Uint8Array)).toEqual(Array.from(Buffer.from('# Root', 'utf8')));
    });

    test('should slice Uint8Array buffer accurately when importing XMind from non-zero byteOffset', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        const backing = new Uint8Array([99, 99, 10, 20, 30, 99]);
        const slicedView = backing.subarray(2, 5);
        (vscode.window.showOpenDialog as jest.Mock).mockResolvedValue([vscode.Uri.file('/workspace/sample.xmind')]);
        (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(slicedView);

        await receiveMessageHandler?.({
            type: 'request-import',
            requestId: 'req-1',
            format: 'xmind'
        });

        const call = (webviewPanel.webview.postMessage as jest.Mock).mock.calls.find(
            (c: any[]) => c[0]?.type === 'import-response'
        );
        expect(call).toBeDefined();
        const sentBytes = new Uint8Array(call[0].data);
        expect(Array.from(sentBytes)).toEqual([10, 20, 30]);
    });

    test('should write text to vscode.env.clipboard when receiving clipboard-write message', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        await receiveMessageHandler?.({
            type: 'clipboard-write',
            text: 'node topic text'
        });

        expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('node topic text');
    });

    test('should serialize request-undo and request-redo after pending change edits', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        let resolveEdit: (() => void) | undefined;
        (vscode.workspace.applyEdit as jest.Mock).mockImplementationOnce(
            () => new Promise<boolean>((resolve) => {
                resolveEdit = () => resolve(true);
            })
        );

        const nextText = JSON.stringify({ nodeData: { id: 'root', topic: 'Pasted', children: [] } }, null, 2);
        await receiveMessageHandler?.({ type: 'change', text: nextText });
        await receiveMessageHandler?.({ type: 'request-undo' });
        await receiveMessageHandler?.({ type: 'request-redo' });

        // Undo/redo must wait until the pending applyEdit finishes
        expect(vscode.commands.executeCommand).not.toHaveBeenCalled();

        resolveEdit?.();
        await new Promise((r) => setTimeout(r, 0));

        expect(vscode.commands.executeCommand).toHaveBeenNthCalledWith(1, 'undo');
        expect(vscode.commands.executeCommand).toHaveBeenNthCalledWith(2, 'redo');
    });

    test('should skip re-reading images already sent to webview during subsequent updates', async () => {
        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['photo.webp', vscode.FileType.File]
        ]);
        (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(Buffer.from('webp-bytes'));

        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);
        await receiveMessageHandler?.({ type: 'client:ready' });

        expect(vscode.workspace.fs.readFile).toHaveBeenCalledTimes(1);
        (vscode.workspace.fs.readFile as jest.Mock).mockClear();
        (webviewPanel.webview.postMessage as jest.Mock).mockClear();

        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['photo.webp', vscode.FileType.File],
            ['new.png', vscode.FileType.File]
        ]);
        (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(Buffer.from('png-bytes'));

        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Updated', children: [] }
        }, null, 2);
        changeTextDocHandler?.({
            document,
            contentChanges: [{ text: 'Updated' }]
        });
        await new Promise((r) => setTimeout(r, 0));

        expect(vscode.workspace.fs.readFile).toHaveBeenCalledTimes(1);
        expect(vscode.workspace.fs.readFile).toHaveBeenCalledWith(
            expect.objectContaining({ fsPath: '/workspace/test_images/new.png' })
        );

        const expectedImages: Record<string, string> = {};
        expectedImages['new.png'] = `data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`;
        expect(webviewPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'update',
            images: expectedImages
        }));
    });

    test('should skip rewriting already saved images and rewrite after cleanupUnusedImages', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        const imagesPayload: Record<string, string> = {};
        imagesPayload['img_1.png'] = 'data:image/png;base64,AQID';

        const textWithImage = JSON.stringify({
            nodeData: {
                id: 'root',
                topic: 'Root',
                children: [{ id: 'n1', topic: '', imageRef: 'img_1.png' }]
            }
        }, null, 2);

        await receiveMessageHandler?.({ type: 'change', text: textWithImage, images: imagesPayload });
        await new Promise((r) => setTimeout(r, 0));
        expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(1);

        (vscode.workspace.fs.writeFile as jest.Mock).mockClear();
        const textWithImage2 = JSON.stringify({
            nodeData: {
                id: 'root',
                topic: 'Root Edited',
                children: [{ id: 'n1', topic: '', imageRef: 'img_1.png' }]
            }
        }, null, 2);
        await receiveMessageHandler?.({ type: 'change', text: textWithImage2, images: imagesPayload });
        await new Promise((r) => setTimeout(r, 0));
        expect(vscode.workspace.fs.writeFile).not.toHaveBeenCalled();

        // Simulate saving after deleting image node
        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root Edited', children: [] }
        }, null, 2);
        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['img_1.png', vscode.FileType.File]
        ]);
        saveDocHandler?.(document);
        await new Promise((r) => setTimeout(r, 0));
        expect(vscode.workspace.fs.delete).toHaveBeenCalledTimes(1);

        // Undo restores image node -> change includes img_1.png again -> must write back to disk
        await receiveMessageHandler?.({ type: 'change', text: textWithImage, images: imagesPayload });
        await new Promise((r) => setTimeout(r, 0));
        expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(1);
    });

    test('should configure CSP meta tag, restrict localResourceRoots to dist, and close html tag', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        expect(webviewPanel.webview.options.localResourceRoots).toEqual([
            expect.objectContaining({ fsPath: '/ext/dist' })
        ]);

        const html = webviewPanel.webview.html;
        const nonceMatch = html.match(/<script nonce="([0-9a-f]{32})">/);
        expect(nonceMatch).not.toBeNull();
        const nonce = nonceMatch?.[1];

        expect(html).toContain(
            `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src vscode-webview://mock-csp-source data: blob:; style-src vscode-webview://mock-csp-source 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src vscode-webview://mock-csp-source;">`
        );
        expect(html).toContain(`<script nonce="${nonce}" src="`);
        expect(html.trim().endsWith('</html>')).toBe(true);
    });

    test('should escape HTML/script-breaking characters in inline KAKIDASH_OPTIONS and sanitize nodeWidth', async () => {
        (vscode.workspace.getConfiguration as jest.Mock).mockReturnValueOnce({
            get: jest.fn((key: string, def?: unknown) => {
                if (key === 'style.rootNode.color') {
                    return '</script><script>alert(1)&>';
                }
                if (key === 'nodeWidth') {
                    return Number.NaN;
                }
                return def;
            })
        });

        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        const html = webviewPanel.webview.html;
        expect(html).not.toContain('</script><script>alert(1)');
        expect(html).toContain('\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u0026\\u003e');
        expect(html).toContain('maxNodeWidth: 300');
    });

    test('should reject path traversal and unsafe filenames in saveImages while writing safe filenames', async () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const panel = new MindMapPanel(context);
            await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

            const imagesPayload: Record<string, string> = {};
            imagesPayload['../evil.png'] = 'data:image/png;base64,AQID';
            imagesPayload['subdir/evil.png'] = 'data:image/png;base64,AQID';
            imagesPayload['..\\evil.png'] = 'data:image/png;base64,AQID';
            imagesPayload['/etc/passwd'] = 'data:image/png;base64,AQID';
            imagesPayload['..'] = 'data:image/png;base64,AQID';
            imagesPayload['.'] = 'data:image/png;base64,AQID';
            imagesPayload['bad\0name.png'] = 'data:image/png;base64,AQID';
            imagesPayload['valid.png'] = 'data:image/png;base64,AQID';

            await receiveMessageHandler?.({
                type: 'change',
                text: JSON.stringify({ nodeData: { id: 'root', topic: 'Images', children: [] } }, null, 2),
                images: imagesPayload
            });
            await new Promise((r) => setTimeout(r, 0));

            expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(1);
            expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(
                expect.objectContaining({ fsPath: '/workspace/test_images/valid.png' }),
                expect.anything()
            );
            expect(warnSpy).toHaveBeenCalledTimes(7);
        } finally {
            warnSpy.mockRestore();
        }
    });

    test('should forward notify messages to corresponding vscode.window notification methods', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        await receiveMessageHandler?.({ type: 'notify', message: 'Info msg', level: 'info' });
        await receiveMessageHandler?.({ type: 'notify', message: 'Warn msg', level: 'warning' });
        await receiveMessageHandler?.({ type: 'notify', message: 'Error msg', level: 'error' });

        expect(vscode.window.showInformationMessage).toHaveBeenCalledWith('Info msg');
        expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('Warn msg');
        expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('Error msg');
    });

    test('should handle request-confirm with modal dialog and localized confirm button', async () => {
        const panel = new MindMapPanel(context);
        await panel.resolveCustomTextEditor(document, webviewPanel, {} as vscode.CancellationToken);

        (vscode.window.showWarningMessage as jest.Mock).mockResolvedValueOnce('OK');
        await receiveMessageHandler?.({ type: 'request-confirm', requestId: 'c1', message: 'Replace mindmap?' });

        expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('Replace mindmap?', { modal: true }, 'OK');
        expect(webviewPanel.webview.postMessage).toHaveBeenCalledWith({
            type: 'confirm-response',
            requestId: 'c1',
            confirmed: true
        });

        (vscode.env as unknown as { language: string }).language = 'ja';
        (vscode.window.showWarningMessage as jest.Mock).mockResolvedValueOnce(undefined);
        await receiveMessageHandler?.({ type: 'request-confirm', requestId: 'c2', message: '置き換えますか？' });

        expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('置き換えますか？', { modal: true }, 'はい');
        expect(webviewPanel.webview.postMessage).toHaveBeenCalledWith({
            type: 'confirm-response',
            requestId: 'c2',
            confirmed: false
        });
    });
});
