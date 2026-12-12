import * as path from 'path';
import * as vscode from 'vscode';
import { getNonce } from './getNonce';
import { getKakidashStyles } from '../Configuration';
import { isSemanticallyEqualJson } from '../shared/jsonUtils';
import { HostToWebviewMessage, NotificationType, isWebviewToHostMessage } from '../shared/messages';
import { ImageStorageService } from './ImageStorageService';
import { LegacyMigrator } from './LegacyMigrator';

export class MindMapPanel implements vscode.CustomTextEditorProvider {

    public static register(context: vscode.ExtensionContext): vscode.Disposable {
        const provider = new MindMapPanel(context);
        const providerRegistration = vscode.window.registerCustomEditorProvider(
            MindMapPanel.viewType,
            provider,
            { webviewOptions: { retainContextWhenHidden: true } }
        );
        return providerRegistration;
    }

    private static readonly viewType = 'kakidash.mindmap';

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly imageStorage: ImageStorageService = new ImageStorageService(),
        private readonly legacyMigrator: LegacyMigrator = new LegacyMigrator(imageStorage)
    ) { }

    public async resolveCustomTextEditor(
        document: vscode.TextDocument,
        webviewPanel: vscode.WebviewPanel,
        _token: vscode.CancellationToken
    ): Promise<void> {

        // Check for legacy format and migrate if necessary
        const migrated = await this.legacyMigrator.checkAndMigrateLegacyFormat(document);
        if (migrated) {
            // Migration happened and new file is opened, we can still load the current one
            // but the user will likely switch to the new one.
        }

        webviewPanel.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'dist') // For bundled webview assets
            ]
        };

        webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview, document);

        let lastKnownText = document.getText();
        let queuedTargetText = lastKnownText;
        let activeEditCount = 0;
        const pendingEditTexts: string[] = [];
        const knownWebviewImageRefs = new Set<string>();
        const savedDiskImageRefs = new Set<string>();
        let editQueue: Promise<void> = Promise.resolve();

        // Listen for changes to the document (though we are focused on read-only for now or initial load)
        const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument(e => {
            if (e.document.uri.toString() === document.uri.toString()) {
                if (e.contentChanges.length === 0) {
                    return;
                }
                const currentText = document.getText();
                if (isSemanticallyEqualJson(currentText, lastKnownText)) {
                    lastKnownText = currentText;
                    return;
                }
                if (activeEditCount > 0) {
                    const pendingIndex = pendingEditTexts.findIndex(t => isSemanticallyEqualJson(currentText, t));
                    if (pendingIndex !== -1) {
                        pendingEditTexts.splice(0, pendingIndex + 1);
                        return;
                    }
                }
                lastKnownText = currentText;
                queuedTargetText = currentText;
                this.updateWebview(webviewPanel.webview, document, knownWebviewImageRefs, savedDiskImageRefs);
            }
        });

        // Listen for configuration changes
        const changeConfigurationSubscription = vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('kakidash.nodeWidth') || e.affectsConfiguration('kakidash.style')) {
                this.updateSettings(webviewPanel.webview);
            }
        });

        webviewPanel.onDidDispose(() => {
            changeDocumentSubscription.dispose();
            changeConfigurationSubscription.dispose();
        });

        // Add save listener for cleanup
        const saveListener = vscode.workspace.onDidSaveTextDocument(doc => {
            if (doc.uri.toString() === document.uri.toString()) {
                this.cleanupUnusedImages(doc, savedDiskImageRefs);
            }
        });

        webviewPanel.onDidDispose(() => {
            saveListener.dispose();
        });

        webviewPanel.webview.onDidReceiveMessage(async (rawMessage: unknown) => {
            if (!isWebviewToHostMessage(rawMessage)) {
                return;
            }
            const e = rawMessage;
            switch (e.type) {
                case 'client:ready':
                    this.updateSettings(webviewPanel.webview);
                    knownWebviewImageRefs.clear();
                    await this.updateWebview(webviewPanel.webview, document, knownWebviewImageRefs, savedDiskImageRefs);
                    return;
                case 'change': {
                    if (e.images && typeof e.images === 'object') {
                        for (const ref of Object.keys(e.images)) {
                            knownWebviewImageRefs.add(ref);
                        }
                    }
                    const shouldApplyText = !isSemanticallyEqualJson(queuedTargetText, e.text);
                    if (shouldApplyText) {
                        queuedTargetText = e.text;
                        pendingEditTexts.push(e.text);
                        activeEditCount += 1;
                    }
                    editQueue = editQueue
                        .then(async () => {
                            if (shouldApplyText) {
                                try {
                                    lastKnownText = e.text;
                                    await this.updateTextDocument(document, e.text);
                                } finally {
                                    activeEditCount -= 1;
                                    if (activeEditCount === 0) {
                                        pendingEditTexts.length = 0;
                                    }
                                }
                            }
                            if (e.images && Object.keys(e.images).length > 0) {
                                await this.imageStorage.saveImages(document.uri, e.images, savedDiskImageRefs);
                            }
                        })
                        .catch(err => {
                            console.error('Failed to apply text document edit:', err);
                        });
                    return;
                }
                case 'request-undo':
                    editQueue = editQueue
                        .then(async () => {
                            await vscode.commands.executeCommand('undo');
                        })
                        .catch(err => {
                            console.error('Failed to execute undo:', err);
                        });
                    return;
                case 'request-redo':
                    editQueue = editQueue
                        .then(async () => {
                            await vscode.commands.executeCommand('redo');
                        })
                        .catch(err => {
                            console.error('Failed to execute redo:', err);
                        });
                    return;
                case 'clipboard-write':
                    if (typeof e.text === 'string') {
                        await vscode.env.clipboard.writeText(e.text);
                    }
                    return;
                case 'request-import':
                    await this.handleImportRequest(webviewPanel.webview, e.requestId, e.format);
                    return;
                case 'request-export':
                    await this.handleExportRequest(e.data, document, e.format);
                    return;
                case 'notify':
                    this.handleNotify(e.message, e.level);
                    return;
                case 'request-confirm':
                    await this.handleConfirmRequest(webviewPanel.webview, e.requestId, e.message);
                    return;
            }
        });
    }

    private handleNotify(message: string, level: NotificationType): void {
        switch (level) {
            case 'error':
                vscode.window.showErrorMessage(message);
                return;
            case 'warning':
                vscode.window.showWarningMessage(message);
                return;
            case 'info':
            default:
                vscode.window.showInformationMessage(message);
                return;
        }
    }

    private async handleConfirmRequest(
        webview: vscode.Webview,
        requestId: string,
        message: string
    ): Promise<void> {
        try {
            const okLabel = vscode.env.language?.toLowerCase().startsWith('ja') ? 'はい' : 'OK';
            const selection = await vscode.window.showWarningMessage(message, { modal: true }, okLabel);
            this.postMessage(webview, {
                type: 'confirm-response',
                requestId,
                confirmed: selection === okLabel
            });
        } catch (error) {
            console.error('Error handling confirm request:', error);
            this.postMessage(webview, {
                type: 'confirm-response',
                requestId,
                confirmed: false
            });
        }
    }

    private postMessage(webview: vscode.Webview, message: HostToWebviewMessage): Thenable<boolean> {
        return webview.postMessage(message);
    }

    private updateTextDocument(document: vscode.TextDocument, text: string) {
        const edit = new vscode.WorkspaceEdit();

        // Calculate full range
        const firstLine = document.lineAt(0);
        const lastLine = document.lineAt(document.lineCount - 1);
        const range = new vscode.Range(firstLine.range.start, lastLine.range.end);

        edit.replace(document.uri, range, text);
        return vscode.workspace.applyEdit(edit);
    }

    /**
     * Serializes a value to JSON with HTML/script-breaking characters escaped for inline <script> blocks.
     */
    private serializeForInlineScript(value: unknown): string {
        return JSON.stringify(value)
            .replace(/</g, '\\u003c')
            .replace(/>/g, '\\u003e')
            .replace(/&/g, '\\u0026')
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029');
    }

    private getHtmlForWebview(webview: vscode.Webview, _document: vscode.TextDocument): string {
        // Local path to main script run in the webview
        const scriptPathOnDisk = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview.js');
        const scriptUri = webview.asWebviewUri(scriptPathOnDisk);

        // Get initial settings
        const config = vscode.workspace.getConfiguration('kakidash');
        const rawNodeWidth = config.get<number>('nodeWidth', 300);
        const safeNodeWidth = typeof rawNodeWidth === 'number' && Number.isFinite(rawNodeWidth) ? rawNodeWidth : 300;
        const customStyles = getKakidashStyles(config);
        const locale = vscode.env.language?.toLowerCase().startsWith('ja') ? 'ja' : 'en';

        // Use a nonce to whitelist which scripts can be run
        const nonce = getNonce();

        return `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Kakidash Mindmap</title>
                <style>
                    body { margin: 0; padding: 0; width: 100vw; height: 100vh; overflow: hidden; background-color: var(--vscode-editor-background, white); }
                    #mindmap-container { width: 100%; height: 100%; outline: none; }
                    .mindmap-node { width: max-content; }
                </style>
            </head>
            <body>
                <div id="mindmap-container" tabindex="-1"></div>
                <script nonce="${nonce}">
                    window.KAKIDASH_OPTIONS = {
                        maxNodeWidth: ${safeNodeWidth},
                        customStyles: ${this.serializeForInlineScript(customStyles)},
                        locale: ${this.serializeForInlineScript(locale)}
                    };
                </script>
                <script nonce="${nonce}" src="${scriptUri}"></script>
            </body>
            </html>
        `;
    }

    private updateSettings(webview: vscode.Webview) {
        const config = vscode.workspace.getConfiguration('kakidash');
        const nodeWidth = config.get<number>('nodeWidth', 300);
        const customStyles = getKakidashStyles(config);

        this.postMessage(webview, {
            type: 'settings',
            nodeWidth: nodeWidth,
            customStyles: customStyles
        });
    }

    private async updateWebview(
        webview: vscode.Webview,
        document: vscode.TextDocument,
        knownWebviewImageRefs?: Set<string>,
        savedDiskImageRefs?: Set<string>
    ) {
        const images = await this.imageStorage.readImages(document.uri, knownWebviewImageRefs, savedDiskImageRefs);
        this.postMessage(webview, {
            type: 'update',
            text: document.getText(),
            images: images
        });
    }

    public async cleanupUnusedImages(document: vscode.TextDocument, savedDiskImageRefs?: Set<string>) {
        await this.imageStorage.cleanupUnusedImages(document, savedDiskImageRefs);
    }

    /**
     * Handle import request from webview
     */
    private async handleImportRequest(
        webview: vscode.Webview,
        requestId: string,
        format: string
    ): Promise<void> {
        try {
            // Determine file filter based on format
            const filters: { [name: string]: string[] } = {};
            if (format === 'xmind') {
                filters['XMind Files'] = ['xmind'];
            }

            // Show file picker
            const fileUris = await vscode.window.showOpenDialog({
                canSelectMany: false,
                filters
            });

            if (!fileUris || fileUris.length === 0) {
                // User cancelled
                this.postMessage(webview, {
                    type: 'import-response',
                    requestId,
                    data: null
                });
                return;
            }

            // Read file content
            const fileData = await vscode.workspace.fs.readFile(fileUris[0]);
            const arrayBuffer = new ArrayBuffer(fileData.byteLength);
            new Uint8Array(arrayBuffer).set(fileData);

            // Send response to webview
            this.postMessage(webview, {
                type: 'import-response',
                requestId,
                data: arrayBuffer
            });
        } catch (error) {
            console.error('Error handling import request:', error);
            this.postMessage(webview, {
                type: 'import-response',
                requestId,
                data: null
            });
        }
    }

    /**
     * Handle export request from webview
     */
    private async handleExportRequest(
        data: ArrayBuffer | string,
        document: vscode.TextDocument,
        format: string
    ): Promise<void> {
        try {
            // Determine file filter and extension based on format
            const filters: { [name: string]: string[] } = {};
            let extension = format;

            if (format === 'png') {
                filters['PNG Files'] = ['png'];
            } else if (format === 'svg') {
                filters['SVG Files'] = ['svg'];
            } else if (format === 'markdown' || format === 'md') {
                filters['Markdown Files'] = ['md'];
                extension = 'md';
            }

            // Create default URI with correct extension
            const dir = path.dirname(document.fileName);
            const name = path.basename(document.fileName, path.extname(document.fileName));
            const defaultUri = vscode.Uri.file(path.join(dir, `${name}.${extension}`));

            // Show save dialog
            const saveUri = await vscode.window.showSaveDialog({
                defaultUri,
                filters
            });

            if (!saveUri) {
                // User cancelled
                return;
            }

            // Convert data to Uint8Array
            let uint8Array: Uint8Array;
            if (typeof data === 'string') {
                // Convert string to Uint8Array
                const encoder = new TextEncoder();
                uint8Array = encoder.encode(data);
            } else {
                // Convert ArrayBuffer to Uint8Array
                uint8Array = new Uint8Array(data);
            }

            // Write file
            await vscode.workspace.fs.writeFile(saveUri, uint8Array);
        } catch (error) {
            console.error('Error handling export request:', error);
            vscode.window.showErrorMessage(`Failed to export file: ${error}`);
        }
    }
}
