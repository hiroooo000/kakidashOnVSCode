import { Kakidash, MindMapData, KakidashOptions, FileHandler, NotificationHandler, NotificationType } from 'kakidash';
import { isSemanticallyEqualJson } from '../shared/jsonUtils';
import { WebviewApi, isHostToWebviewMessage } from '../shared/messages';

export class MindMapApp {
    private static wrappedClipboards = new WeakSet<object>();
    private board: Kakidash | undefined;
    private isSyncing = true;
    private pendingChangeEmit = false;
    private hasLoadedOnce = false;
    private isDisposed = false;
    private selectedNodeId: string | null = null;
    private lastSentText: string | null = null;
    private vscode: WebviewApi | undefined;
    private pendingRequests: Map<string, (value: ArrayBuffer | string | null) => void> = new Map();
    private pendingConfirmRequests: Map<string, (confirmed: boolean) => void> = new Map();
    private myMemoryImageMap: Record<string, string> = {};
    private activeTimers: Set<ReturnType<typeof setTimeout>> = new Set();

    private readonly boundHandleMessage = (event: MessageEvent): void => {
        this.handleMessage(event);
    };

    private readonly boundHandleUndoRedoKeydown = (event: KeyboardEvent): void => {
        this.handleUndoRedoKeydown(event);
    };

    private readonly boundHandleWindowFocus = (): void => {
        if (!this.isDisposed && !this.isEditingOrDialogOpen()) {
            this.container.focus();
        }
    };

    private readonly boundHandleContainerFocusIn = (e: FocusEvent): void => {
        const target = e.target as HTMLElement | null;
        if (target && target.tagName === 'TEXTAREA') {
            const selectedNode = this.container.querySelector('.mindmap-node[data-selected="true"]') as HTMLElement | null;
            const computedColor = selectedNode ? window.getComputedStyle(selectedNode).color : '';
            (target as HTMLTextAreaElement).style.color = computedColor || 'var(--vscode-input-foreground, inherit)';
        }
    };

    constructor(
        private container: HTMLElement,
        options: KakidashOptions = {},
        private onChange?: (text: string, images?: Record<string, string>) => void,
        vscode?: WebviewApi
    ) {
        if (!container) {
            throw new Error('Container element not found');
        }

        this.vscode = vscode;

        // Create FileHandler and NotificationHandler if vscode API is available
        const fileHandler: FileHandler | undefined = vscode ? {
            onImportFile: this.handleImportFile.bind(this),
            onExportFile: this.handleExportFile.bind(this)
        } : undefined;
        const notificationHandler: Partial<NotificationHandler> | undefined = vscode
            ? {
                notify: (message: string, type: NotificationType = 'info') => this.handleNotify(message, type),
                confirm: (message: string) => this.handleConfirm(message),
                ...options.notificationHandler
            }
            : options.notificationHandler;

        // Initialize Kakidash with fileHandler option; delegate undo/redo history to VS Code when connected
        this.board = new Kakidash(container, {
            ...options,
            ...(vscode ? { maxHistorySize: options.maxHistorySize ?? 0 } : {}),
            fileHandler,
            notificationHandler,
            // @ts-ignore: getImage might be missing in older type definitions
            getImage: (ref: string) => this.myMemoryImageMap[ref]
        });

        // Set up message listener, undo/redo forwarding, and clipboard fallback for VSCode Webview
        if (vscode) {
            window.addEventListener('message', this.boundHandleMessage);
            window.addEventListener('keydown', this.boundHandleUndoRedoKeydown, true);
            this.installClipboardFallback(vscode);
        }

        if (this.onChange) {
            this.board.on('model:change', () => {
                if (this.isDisposed || this.isSyncing || this.pendingChangeEmit) {
                    return;
                }
                this.pendingChangeEmit = true;
                // Defer reading state by a microtask so synchronous follow-up calls
                // (e.g., removeNode calling selectNode(parentId) after deleteNode) settle first.
                queueMicrotask(() => {
                    this.flushPendingChange();
                });
            });
        }

        // Track selection regardless of whether onChange is provided
        this.board.on('node:select', (id: string | null) => {
            this.selectedNodeId = id;
        });

        // Re-focus container when a node is deleted to maintain keyboard navigation
        this.board.on('node:remove', () => {
            this.scheduleTimeout(() => {
                if (
                    !this.isEditingOrDialogOpen() &&
                    (document.activeElement === document.body || !this.container.contains(document.activeElement))
                ) {
                    this.container.focus();
                }
            }, 10);
        });

        // Ensure textarea text color matches the selected node when editing starts
        this.container.addEventListener('focusin', this.boundHandleContainerFocusIn);

        // Ensure container can be focused
        this.container.focus();

        // Re-focus when window gets focus (e.g. switching tabs back) unless editing/dialog is active
        window.addEventListener('focus', this.boundHandleWindowFocus);
    }

    /**
     * Releases event listeners, pending timers, unresolved requests, and the underlying Kakidash board.
     */
    public dispose(): void {
        if (this.isDisposed) {
            return;
        }
        this.isDisposed = true;
        this.pendingChangeEmit = false;

        if (this.vscode) {
            window.removeEventListener('message', this.boundHandleMessage);
            window.removeEventListener('keydown', this.boundHandleUndoRedoKeydown, true);
        }
        window.removeEventListener('focus', this.boundHandleWindowFocus);
        this.container.removeEventListener('focusin', this.boundHandleContainerFocusIn);

        for (const timer of this.activeTimers) {
            clearTimeout(timer);
        }
        this.activeTimers.clear();

        for (const resolve of this.pendingRequests.values()) {
            resolve(null);
        }
        this.pendingRequests.clear();

        for (const resolve of this.pendingConfirmRequests.values()) {
            resolve(false);
        }
        this.pendingConfirmRequests.clear();

        if (this.board && typeof this.board.destroy === 'function') {
            this.board.destroy();
        }
        this.board = undefined;
    }

    private scheduleTimeout(callback: () => void, delayMs: number): void {
        if (this.isDisposed) {
            return;
        }
        const timer = setTimeout(() => {
            this.activeTimers.delete(timer);
            if (!this.isDisposed) {
                callback();
            }
        }, delayMs);
        this.activeTimers.add(timer);
    }

    public updateOptions(options: KakidashOptions): void {
        if (!this.board) {
            return;
        }
        const prevSyncing = this.isSyncing;
        this.isSyncing = true;
        try {
            if (options.maxNodeWidth !== undefined) {
                this.board.setMaxNodeWidth(options.maxNodeWidth);
            }
            if (options.customStyles) {
                this.board.updateGlobalStyles(options.customStyles);
            }
        } finally {
            this.isSyncing = prevSyncing;
        }
    }

    /**
     * Parse and load data into the mindmap.
     * Handles empty or invalid JSON by loading a default root node.
     */
    public async loadData(text: string, images?: Record<string, string>): Promise<void> {
        if (this.isDisposed || !this.board) {
            return;
        }
        this.isSyncing = true;
        if (this.lastSentText !== null && isSemanticallyEqualJson(text, this.lastSentText)) {
            this.isSyncing = false;
            return;
        }
        this.pendingChangeEmit = false;
        if (images && Object.keys(images).length > 0) {
            this.myMemoryImageMap = { ...this.myMemoryImageMap, ...images };
        }
        try {
            let parsed: any;

            if (!text || !text.trim()) {
                // Normal case for new/empty file
                parsed = {
                    id: 'root',
                    topic: 'Root Topic',
                    root: true,
                    children: []
                };
            } else {
                try {
                    parsed = JSON.parse(text);
                } catch (e) {
                    console.warn('Failed to parse JSON, initializing with default root:', e);
                    parsed = {
                        id: 'root',
                        topic: 'Root Topic',
                        root: true,
                        children: []
                    };
                }
            }

            // Check if data is already in MindMapData format (has nodeData)
            // or if it is raw node data (legacy/simple)
            let data: MindMapData;
            if (parsed.nodeData) {
                data = parsed as MindMapData;
            } else {
                // Check if it looks like a node (has id and topic)
                if (!parsed.id || !parsed.topic) {
                    // Fallback if totally invalid structure
                    parsed = {
                        id: 'root',
                        topic: 'Root Topic',
                        root: true,
                        children: []
                    };
                }
                data = {
                    nodeData: parsed
                };
            }

            if (images && Object.keys(images).length > 0) {
                // Explicitly sync images to the internal image store.
                // In kakidash 0.3.2, the constructor's getImage callback may not be correctly used
                // for zoomed views if the store is empty.
                const anyBoard = this.board as any;
                const store = anyBoard?.controller?.imageStore;
                if (store && typeof store.addImage === 'function') {
                    for (const [ref, imgData] of Object.entries(images)) {
                        store.addImage(ref, imgData);
                    }
                }
            }

            // Fix legacy thumbnails only when _needsThumbnailFix flags exist
            if (this.hasThumbnailFixFlag(data.nodeData) && Object.keys(this.myMemoryImageMap).length > 0) {
                const changed = await this.ensureThumbnails(data.nodeData, this.myMemoryImageMap);
                if (changed) {
                    // Trigger a change after loadData finishes to save the new thumbnails
                    this.scheduleTimeout(() => {
                        const updatedData = this.board?.getData();
                        const allUpdatedImages = this.board?.getImages();
                        if (updatedData && this.onChange) {
                            const sanitizedUpdated = this.sanitizeSelection(updatedData);
                            const referencedImages = this.filterReferencedImages(
                                sanitizedUpdated.nodeData ?? sanitizedUpdated,
                                allUpdatedImages
                            );
                            const updatedText = JSON.stringify(sanitizedUpdated, null, 2);
                            this.lastSentText = updatedText;
                            this.onChange(updatedText, referencedImages);
                        }
                    }, 500);
                }
            }

            let prevInfo: {
                ids: Set<string>;
                order: string[];
                parentMap: Map<string, string | null>;
                signatures: Map<string, string>;
            } | null = null;
            let prevSelectedId: string | null = null;
            if (this.hasLoadedOnce) {
                const prevRoot =
                    (typeof this.board.getRoot === 'function' ? this.board.getRoot() : null) ??
                    (typeof this.board.getData === 'function' ? this.board.getData()?.nodeData : null);
                if (prevRoot && typeof prevRoot === 'object') {
                    const collected = this.collectBfsTreeInfo(prevRoot);
                    if (collected.ids.size > 0) {
                        prevInfo = collected;
                    }
                }
                prevSelectedId =
                    (typeof this.board.getSelectedNodeId === 'function' ? this.board.getSelectedNodeId() : null) ??
                    this.selectedNodeId;
            }

            this.board.loadData(this.reconcileSelection(data, prevInfo, prevSelectedId));
            this.lastSentText = text;
            this.hasLoadedOnce = true;
        } finally {
            this.isSyncing = false;
        }

        // Ensure focus after loading new data unless editing or a modal dialog is open
        this.scheduleTimeout(() => {
            if (!this.isEditingOrDialogOpen()) {
                this.container.focus();
            }
        }, 0);
    }

    public getBoard(): Kakidash | undefined {
        return this.board;
    }

    public setNodeWidth(width: number): void {
        try {
            if (this.board) {
                this.board.setMaxNodeWidth(width);
            }
        } catch (e) {
            console.error('Failed to set node width:', e);
        }
    }

    /**
     * Handle import file request from FileHandler
     */
    private async handleImportFile(format: string): Promise<ArrayBuffer | string | null> {
        if (!this.vscode) {
            return null;
        }

        const requestId = this.generateRequestId();

        // Send request to extension
        this.vscode.postMessage({
            type: 'request-import',
            requestId,
            format
        });

        // Wait for response
        return new Promise((resolve) => {
            this.pendingRequests.set(requestId, resolve);
        });
    }

    /**
     * Handle export file request from FileHandler
     */
    private async handleExportFile(
        data: Blob | string,
        filename: string,
        format: string
    ): Promise<void> {
        if (!this.vscode) {
            return;
        }

        // Convert Blob to ArrayBuffer if necessary
        const exportData = data instanceof Blob ? await data.arrayBuffer() : data;

        // Send export request to extension
        this.vscode.postMessage({
            type: 'request-export',
            data: exportData,
            filename,
            format
        });
    }

    private handleNotify(message: string, level: NotificationType = 'info'): void {
        if (this.isDisposed || !this.vscode) {
            return;
        }
        this.vscode.postMessage({
            type: 'notify',
            message,
            level
        });
    }

    private handleConfirm(message: string): Promise<boolean> {
        if (this.isDisposed || !this.vscode) {
            return Promise.resolve(false);
        }
        const requestId = this.generateRequestId();
        this.vscode.postMessage({
            type: 'request-confirm',
            requestId,
            message
        });
        return new Promise((resolve) => {
            this.pendingConfirmRequests.set(requestId, resolve);
        });
    }

    /**
     * Handle messages from extension
     */
    private handleMessage(event: MessageEvent): void {
        if (!isHostToWebviewMessage(event.data)) {
            return;
        }
        const message = event.data;
        if (message.type === 'import-response' && message.requestId) {
            const resolve = this.pendingRequests.get(message.requestId);
            if (resolve) {
                resolve(message.data);
                this.pendingRequests.delete(message.requestId);
            }
        } else if (message.type === 'confirm-response' && message.requestId) {
            const resolve = this.pendingConfirmRequests.get(message.requestId);
            if (resolve) {
                resolve(Boolean(message.confirmed));
                this.pendingConfirmRequests.delete(message.requestId);
            }
        }
    }

    /**
     * Generate unique request ID
     */
    private generateRequestId(): string {
        return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    private hasThumbnailFixFlag(node: any): boolean {
        if (!node || typeof node !== 'object') {
            return false;
        }
        if (node._needsThumbnailFix && node.imageRef) {
            return true;
        }
        if (Array.isArray(node.children)) {
            return node.children.some((child: any) => this.hasThumbnailFixFlag(child));
        }
        return false;
    }

    private async ensureThumbnails(node: any, images: Record<string, string>): Promise<boolean> {
        let changed = false;

        if (node._needsThumbnailFix && node.imageRef) {
            try {
                const original = images[node.imageRef];
                if (original) {
                    const thumbnail = await this.generateThumbnail(original);
                    if (thumbnail) {
                        node.thumbnail = thumbnail;
                        delete node._needsThumbnailFix;
                        changed = true;
                    }
                }
            } catch (e) {
                console.error('Failed to generate thumbnail:', e);
            }
        }

        if (node.children && Array.isArray(node.children)) {
            for (const child of node.children) {
                if (await this.ensureThumbnails(child, images)) {
                    changed = true;
                }
            }
        }

        return changed;
    }

    private flushPendingChange(): void {
        if (!this.pendingChangeEmit) {
            return;
        }
        this.pendingChangeEmit = false;
        if (this.isDisposed || this.isSyncing || !this.board || !this.onChange) {
            return;
        }
        const data = this.board.getData();
        const allImages = this.board.getImages();
        if (data) {
            const sanitizedData = this.sanitizeSelection(data);
            const referencedImages = this.filterReferencedImages(
                sanitizedData.nodeData ?? sanitizedData,
                allImages
            );
            const text = JSON.stringify(sanitizedData, null, 2);
            this.lastSentText = text;
            this.onChange(text, referencedImages);
        }
    }

    private handleUndoRedoKeydown(e: KeyboardEvent): void {
        if (!this.vscode || !this.board || !this.container.isConnected) {
            return;
        }
        const target = e.target as HTMLElement | null;
        if (
            (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) ||
            this.isEditingOrDialogOpen()
        ) {
            return;
        }
        if (!(e.ctrlKey || e.metaKey) || e.altKey) {
            return;
        }
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            this.flushPendingChange();
            this.vscode.postMessage({ type: 'request-undo' });
        } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
            e.preventDefault();
            e.stopPropagation();
            this.flushPendingChange();
            this.vscode.postMessage({ type: 'request-redo' });
        }
    }

    private isEditingOrDialogOpen(): boolean {
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
            return true;
        }
        return document.querySelector('[data-kakidash-dialog]') !== null;
    }

    private installClipboardFallback(vscode: WebviewApi): void {
        if (typeof navigator === 'undefined') {
            return;
        }
        const fallbackWrite = (text: string): Promise<void> => {
            vscode.postMessage({ type: 'clipboard-write', text });
            return Promise.resolve();
        };
        const clipboard = navigator.clipboard as (Clipboard & { writeText?: (text: string) => Promise<void> }) | undefined;
        if (clipboard) {
            if (MindMapApp.wrappedClipboards.has(clipboard)) {
                return;
            }
            const originalWriteText = typeof clipboard.writeText === 'function'
                ? clipboard.writeText.bind(clipboard)
                : null;
            const wrappedWriteText = async (text: string): Promise<void> => {
                if (originalWriteText) {
                    try {
                        await originalWriteText(text);
                        return;
                    } catch {
                        // Fall back to VS Code clipboard API
                    }
                }
                await fallbackWrite(text);
            };
            try {
                clipboard.writeText = wrappedWriteText;
                MindMapApp.wrappedClipboards.add(clipboard);
            } catch {
                try {
                    Object.defineProperty(clipboard, 'writeText', {
                        value: wrappedWriteText,
                        configurable: true,
                        writable: true
                    });
                    MindMapApp.wrappedClipboards.add(clipboard);
                } catch {
                    // Ignore if clipboard object cannot be modified
                }
            }
            return;
        }
        try {
            const polyfill = { writeText: fallbackWrite };
            Object.defineProperty(navigator, 'clipboard', {
                value: polyfill,
                configurable: true
            });
            MindMapApp.wrappedClipboards.add(polyfill);
        } catch {
            // Ignore if navigator.clipboard cannot be defined
        }
    }

    private filterReferencedImages(node: any, images?: Record<string, string>): Record<string, string> | undefined {
        if (!images) {
            return undefined;
        }
        const referenced = new Set<string>();
        this.collectImageRefs(node, referenced);
        const result: Record<string, string> = {};
        for (const ref of referenced) {
            if (Object.prototype.hasOwnProperty.call(images, ref)) {
                result[ref] = images[ref];
            }
        }
        return result;
    }

    private collectImageRefs(node: any, refs: Set<string>): void {
        if (!node || typeof node !== 'object') {
            return;
        }
        if (typeof node.imageRef === 'string') {
            refs.add(node.imageRef);
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                this.collectImageRefs(child, refs);
            }
        }
    }

    private normalizeNodeStyle(node: any): Record<string, unknown> | null {
        if (!node.style || typeof node.style !== 'object') {
            return null;
        }
        const normalized: Record<string, unknown> = {};
        const defaultFontSize = node.root || node.isRoot ? '24px' : '16px';
        for (const [k, v] of Object.entries(node.style)) {
            if (v === undefined || v === null || v === '') {
                continue;
            }
            if (k === 'fontSize' && v === defaultFontSize) {
                continue;
            }
            normalized[k] = v;
        }
        return Object.keys(normalized).length > 0 ? normalized : null;
    }

    private getNodeSignature(node: any): string {
        return JSON.stringify([
            node.topic ?? '',
            node.icon ?? null,
            Boolean(node.isFolded ?? node.presentation?.isFolded),
            node.customWidth ?? node.presentation?.customWidth ?? null,
            typeof node.thumbnail === 'string' ? node.thumbnail.length : null,
            node.imageRef ?? null,
            node.imageSize ?? null,
            this.normalizeNodeStyle(node)
        ]);
    }

    private collectBfsTreeInfo(rootNode: any): {
        ids: Set<string>;
        order: string[];
        parentMap: Map<string, string | null>;
        signatures: Map<string, string>;
    } {
        const ids = new Set<string>();
        const order: string[] = [];
        const parentMap = new Map<string, string | null>();
        const signatures = new Map<string, string>();
        if (!rootNode || typeof rootNode !== 'object') {
            return { ids, order, parentMap, signatures };
        }
        const queue: Array<{ node: any; parentId: string | null }> = [{ node: rootNode, parentId: null }];
        while (queue.length > 0) {
            const { node, parentId } = queue.shift()!;
            if (!node || typeof node !== 'object') {
                continue;
            }
            const id = typeof node.id === 'string' ? node.id : null;
            if (id) {
                ids.add(id);
                order.push(id);
                parentMap.set(id, parentId);
                signatures.set(id, this.getNodeSignature(node));
            }
            if (Array.isArray(node.children)) {
                for (const child of node.children) {
                    queue.push({ node: child, parentId: id ?? parentId });
                }
            }
        }
        return { ids, order, parentMap, signatures };
    }

    private reconcileSelection<T extends { nodeData?: any; selectedId?: string; selectedIds?: string[] }>(
        data: T,
        prevInfo: {
            ids: Set<string>;
            order: string[];
            parentMap: Map<string, string | null>;
            signatures: Map<string, string>;
        } | null,
        prevSelectedId: string | null
    ): T {
        const sanitized = this.sanitizeSelection(data);
        if (!prevInfo || !sanitized.nodeData) {
            return sanitized;
        }

        const nextInfo = this.collectBfsTreeInfo(sanitized.nodeData);

        const addedId = nextInfo.order.find(id => !prevInfo.ids.has(id));
        if (addedId) {
            return {
                ...sanitized,
                selectedId: addedId,
                selectedIds: [addedId]
            };
        }

        const removedId = prevInfo.order.find(id => !nextInfo.ids.has(id));
        if (removedId) {
            const startId = prevSelectedId && !nextInfo.ids.has(prevSelectedId) ? prevSelectedId : removedId;
            let ancestor = prevInfo.parentMap.get(startId) ?? null;
            while (ancestor) {
                if (nextInfo.ids.has(ancestor)) {
                    return {
                        ...sanitized,
                        selectedId: ancestor,
                        selectedIds: [ancestor]
                    };
                }
                ancestor = prevInfo.parentMap.get(ancestor) ?? null;
            }
            if (typeof sanitized.nodeData.id === 'string') {
                return {
                    ...sanitized,
                    selectedId: sanitized.nodeData.id,
                    selectedIds: [sanitized.nodeData.id]
                };
            }
        }

        const modifiedId = nextInfo.order.find(
            id => prevInfo.signatures.has(id) && prevInfo.signatures.get(id) !== nextInfo.signatures.get(id)
        );
        if (modifiedId) {
            return {
                ...sanitized,
                selectedId: modifiedId,
                selectedIds: [modifiedId]
            };
        }

        if (prevSelectedId && nextInfo.ids.has(prevSelectedId)) {
            return {
                ...sanitized,
                selectedId: prevSelectedId,
                selectedIds: [prevSelectedId]
            };
        }

        return sanitized;
    }

    /**
     * Remove stale selectedId / selectedIds that no longer exist in nodeData.
     * kakidash's removeNode emits model:change before selectNode(parentId),
     * which can leave the deleted node ID in exported selection state.
     */
    private sanitizeSelection<T extends { nodeData?: any; selectedId?: string; selectedIds?: string[] }>(data: T): T {
        if (!data || !data.nodeData) {
            return data;
        }
        const validIds = new Set<string>();
        this.collectNodeIds(data.nodeData, validIds);

        const sanitized = { ...data };
        if (sanitized.selectedId !== undefined && !validIds.has(sanitized.selectedId)) {
            delete sanitized.selectedId;
        }
        if (Array.isArray(sanitized.selectedIds)) {
            sanitized.selectedIds = sanitized.selectedIds.filter(id => validIds.has(id));
        }
        return sanitized;
    }

    private collectNodeIds(node: any, ids: Set<string>): void {
        if (!node || typeof node !== 'object') {
            return;
        }
        if (typeof node.id === 'string') {
            ids.add(node.id);
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                this.collectNodeIds(child, ids);
            }
        }
    }

    private generateThumbnail(dataUrl: string, maxWidth = 200): Promise<string> {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const ratio = Math.min(maxWidth / img.width, 1);
                canvas.width = img.width * ratio;
                canvas.height = img.height * ratio;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Failed to get 2D context'));
                    return;
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                // Use webp for better compression, fallback to jpeg if dataURL is png
                const result = canvas.toDataURL('image/webp', 0.7);
                resolve(result);
            };
            img.onerror = () => reject(new Error('Failed to load image for thumbnail'));
            img.src = dataUrl;
        });
    }
}
