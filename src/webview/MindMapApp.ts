import { Kakidash, MindMapData, KakidashOptions, FileHandler } from 'kakidash';

// VSCode API type
interface VSCodeAPI {
    postMessage(message: any): void;
}

export class MindMapApp {
    private static wrappedClipboards = new WeakSet<object>();
    private board: Kakidash | undefined;
    private isSyncing = true;
    private pendingChangeEmit = false;
    private hasLoadedOnce = false;
    private selectedNodeId: string | null = null;
    private lastSentText: string | null = null;
    private vscode: VSCodeAPI | undefined;
    private pendingRequests: Map<string, (value: any) => void> = new Map();
    private myMemoryImageMap: Record<string, string> = {};

    constructor(
        private container: HTMLElement,
        options: KakidashOptions = {},
        private onChange?: (text: string, images?: Record<string, string>) => void,
        vscode?: VSCodeAPI
    ) {
        if (!container) {
            throw new Error('Container element not found');
        }

        this.vscode = vscode;

        // Create FileHandler if vscode API is available
        const fileHandler: FileHandler | undefined = vscode ? {
            onImportFile: this.handleImportFile.bind(this),
            onExportFile: this.handleExportFile.bind(this)
        } : undefined;

        // Initialize Kakidash with fileHandler option
        this.board = new Kakidash(container, {
            ...options,
            fileHandler,
            // @ts-ignore: getImage might be missing in older type definitions
            getImage: (ref: string) => this.myMemoryImageMap[ref]
        });

        // Set up message listener and clipboard fallback for VSCode Webview
        if (vscode) {
            window.addEventListener('message', this.handleMessage.bind(this));
            this.installClipboardFallback(vscode);
        }

        if (this.onChange) {
            this.board.on('model:change', () => {
                if (this.isSyncing || this.pendingChangeEmit) {
                    return;
                }
                this.pendingChangeEmit = true;
                // Defer reading state by a microtask so synchronous follow-up calls
                // (e.g., removeNode calling selectNode(parentId) after deleteNode) settle first.
                queueMicrotask(() => {
                    if (!this.pendingChangeEmit) {
                        return;
                    }
                    this.pendingChangeEmit = false;
                    if (this.isSyncing || !this.board || !this.onChange) {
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
                });
            });
        }

        // Track selection regardless of whether onChange is provided
        this.board.on('node:select', (id: string | null) => {
            this.selectedNodeId = id;
        });

        // Re-focus container when a node is deleted to maintain keyboard navigation
        this.board.on('node:remove', () => {
            setTimeout(() => {
                if (
                    !this.isEditingOrDialogOpen() &&
                    (document.activeElement === document.body || !this.container.contains(document.activeElement))
                ) {
                    this.container.focus();
                }
            }, 10);
        });

        // Ensure textarea text color matches the selected node when editing starts
        this.container.addEventListener('focusin', (e: FocusEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && target.tagName === 'TEXTAREA') {
                const selectedNode = this.container.querySelector('.mindmap-node[data-selected="true"]') as HTMLElement | null;
                const computedColor = selectedNode ? window.getComputedStyle(selectedNode).color : '';
                (target as HTMLTextAreaElement).style.color = computedColor || 'var(--vscode-input-foreground, inherit)';
            }
        });

        // Ensure container can be focused
        this.container.focus();

        // Re-focus when window gets focus (e.g. switching tabs back) unless editing/dialog is active
        window.addEventListener('focus', () => {
            if (!this.isEditingOrDialogOpen()) {
                this.container.focus();
            }
        });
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
        this.isSyncing = true;
        if (!this.board) {
            return;
        }
        if (this.lastSentText !== null && this.isSemanticallyEqualJson(text, this.lastSentText)) {
            this.isSyncing = false;
            return;
        }
        this.pendingChangeEmit = false;
        if (images) {
            this.myMemoryImageMap = images;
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

            if (images) {
                this.myMemoryImageMap = images;
                
                // Explicitly sync images to the internal image store.
                // In kakidash 0.3.2, the constructor's getImage callback may not be correctly used
                // for zoomed views if the store is empty.
                const anyBoard = this.board as any;
                const store = anyBoard?.controller?.imageStore;
                if (store && typeof store.addImage === 'function') {
                    for (const [ref, data] of Object.entries(images)) {
                        store.addImage(ref, data);
                    }
                }
            }
            
            // Fix legacy thumbnails if needed
            if (images) {
                const changed = await this.ensureThumbnails(data.nodeData, images);
                if (changed) {
                    // Trigger a change after loadData finishes to save the new thumbnails
                    setTimeout(() => {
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

            let prevIds: Set<string> | null = null;
            let prevParentMap: Map<string, string | null> | null = null;
            let prevSelectedId: string | null = null;
            if (this.hasLoadedOnce) {
                const prevRoot = typeof this.board.getRoot === 'function' ? this.board.getRoot() : null;
                if (prevRoot && typeof prevRoot === 'object') {
                    const collectedIds = new Set<string>();
                    const collectedParents = new Map<string, string | null>();
                    this.collectTreeStructure(prevRoot, null, collectedIds, collectedParents);
                    if (collectedIds.size > 0) {
                        prevIds = collectedIds;
                        prevParentMap = collectedParents;
                    }
                }
                prevSelectedId =
                    (typeof this.board.getSelectedNodeId === 'function' ? this.board.getSelectedNodeId() : null) ??
                    this.selectedNodeId;
            }

            this.board.loadData(this.reconcileSelection(data, prevIds, prevParentMap, prevSelectedId));
            this.hasLoadedOnce = true;
        } finally {
            this.isSyncing = false;
        }

        // Ensure focus after loading new data unless editing or a modal dialog is open
        setTimeout(() => {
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

    /**
     * Handle messages from extension
     */
    private handleMessage(event: MessageEvent): void {
        const message = event.data;

        if (message.type === 'import-response' && message.requestId) {
            const resolve = this.pendingRequests.get(message.requestId);
            if (resolve) {
                resolve(message.data);
                this.pendingRequests.delete(message.requestId);
            }
        }
    }

    /**
     * Generate unique request ID
     */
    private generateRequestId(): string {
        return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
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

    private normalizeLineEndings(text: string): string {
        return text.replace(/\r\n/g, '\n');
    }

    private isSemanticallyEqualJson(a: string, b: string): boolean {
        const normA = this.normalizeLineEndings(a);
        const normB = this.normalizeLineEndings(b);
        if (normA === normB || normA.trim() === normB.trim()) {
            return true;
        }
        try {
            return JSON.stringify(JSON.parse(normA)) === JSON.stringify(JSON.parse(normB));
        } catch {
            return false;
        }
    }

    private isEditingOrDialogOpen(): boolean {
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
            return true;
        }
        return document.querySelector('[data-kakidash-dialog]') !== null;
    }

    private installClipboardFallback(vscode: VSCodeAPI): void {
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

    private collectTreeStructure(
        node: any,
        parentId: string | null,
        ids: Set<string>,
        parentMap: Map<string, string | null>
    ): void {
        if (!node || typeof node !== 'object') {
            return;
        }
        const id = typeof node.id === 'string' ? node.id : null;
        if (id) {
            ids.add(id);
            parentMap.set(id, parentId);
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                this.collectTreeStructure(child, id ?? parentId, ids, parentMap);
            }
        }
    }

    private collectBfsOrder(rootNode: any): { ids: Set<string>; order: string[] } {
        const ids = new Set<string>();
        const order: string[] = [];
        if (!rootNode || typeof rootNode !== 'object') {
            return { ids, order };
        }
        const queue: any[] = [rootNode];
        while (queue.length > 0) {
            const current = queue.shift();
            if (!current || typeof current !== 'object') {
                continue;
            }
            if (typeof current.id === 'string') {
                ids.add(current.id);
                order.push(current.id);
            }
            if (Array.isArray(current.children)) {
                for (const child of current.children) {
                    queue.push(child);
                }
            }
        }
        return { ids, order };
    }

    private reconcileSelection<T extends { nodeData?: any; selectedId?: string; selectedIds?: string[] }>(
        data: T,
        prevIds: Set<string> | null,
        prevParentMap: Map<string, string | null> | null,
        prevSelectedId: string | null
    ): T {
        const sanitized = this.sanitizeSelection(data);
        if (!prevIds || !prevParentMap || !sanitized.nodeData) {
            return sanitized;
        }

        const { ids: nextIds, order: nextOrder } = this.collectBfsOrder(sanitized.nodeData);
        const addedId = nextOrder.find(id => !prevIds.has(id));
        if (addedId) {
            return {
                ...sanitized,
                selectedId: addedId,
                selectedIds: [addedId]
            };
        }

        if (prevSelectedId) {
            if (nextIds.has(prevSelectedId)) {
                return {
                    ...sanitized,
                    selectedId: prevSelectedId,
                    selectedIds: [prevSelectedId]
                };
            }
            let ancestor = prevParentMap.get(prevSelectedId) ?? null;
            while (ancestor) {
                if (nextIds.has(ancestor)) {
                    return {
                        ...sanitized,
                        selectedId: ancestor,
                        selectedIds: [ancestor]
                    };
                }
                ancestor = prevParentMap.get(ancestor) ?? null;
            }
            if (typeof sanitized.nodeData.id === 'string') {
                return {
                    ...sanitized,
                    selectedId: sanitized.nodeData.id,
                    selectedIds: [sanitized.nodeData.id]
                };
            }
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
