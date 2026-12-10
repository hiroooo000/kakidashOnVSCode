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

    beforeEach(() => {
        jest.clearAllMocks();
        documentText = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root', children: [] }
        }, null, 2);
        receiveMessageHandler = undefined;
        changeTextDocHandler = undefined;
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
});
