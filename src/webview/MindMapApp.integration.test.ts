import { MindMapApp } from './MindMapApp';
import { WebviewApi, WebviewToHostMessage } from '../shared/messages';

const BASE_MINDMAP = {
    nodeData: {
        id: 'root',
        topic: 'Root Topic',
        root: true,
        children: [
            {
                id: 'child-1',
                topic: 'Child 1',
                direction: 'right',
                children: [
                    {
                        id: 'grandchild-1',
                        topic: 'Grandchild 1',
                        children: []
                    }
                ]
            }
        ]
    }
};

async function flushAsync(delayMs = 20): Promise<void> {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, delayMs));
}

function dispatchKey(
    target: EventTarget,
    key: string,
    options: Partial<KeyboardEventInit> = {}
): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...options
    });
    target.dispatchEvent(event);
    return event;
}

function findButtonByTitlePart(titlePart: string): HTMLButtonElement {
    const buttons = Array.from(document.querySelectorAll('button'));
    const found = buttons.find((btn) => btn.title.toLowerCase().includes(titlePart.toLowerCase()));
    if (!found) {
        throw new Error(`Button matching "${titlePart}" not found. Existing titles: ${buttons.map(b => b.title).join(', ')}`);
    }
    return found;
}

describe('MindMapApp + real Kakidash integration', () => {
    let container: HTMLElement;
    let app: MindMapApp;
    let onChange: jest.Mock<void, [string, Record<string, string>?]>;
    let postedMessages: WebviewToHostMessage[];
    let mockVscode: WebviewApi;

    beforeEach(() => {
        document.body.innerHTML = '<div id="mindmap-container" tabindex="-1"></div>';
        container = document.getElementById('mindmap-container') as HTMLElement;
        onChange = jest.fn();
        postedMessages = [];
        mockVscode = {
            postMessage: jest.fn((msg: WebviewToHostMessage) => {
                postedMessages.push(msg);
            })
        };
    });

    afterEach(() => {
        if (app) {
            app.dispose();
            app = undefined as unknown as MindMapApp;
        }
        document.body.innerHTML = '';
        jest.restoreAllMocks();
    });

    describe('Keyboard shortcuts', () => {
        test('Tab adds a child node and Delete removes it moving focus to parent without stale selectedId', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('root');
            container.focus();

            // Tab adds a child node under root and enters inline edit mode; confirm edit with Enter
            dispatchKey(container, 'Tab');
            await flushAsync();

            const addedId = board.getSelectedNodeId();
            expect(addedId).not.toBeNull();
            expect(addedId).not.toBe('root');

            const editor = container.querySelector('textarea') as HTMLTextAreaElement | null;
            expect(editor).not.toBeNull();
            editor!.value = 'Added Child';
            dispatchKey(editor!, 'Enter');
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const afterAdd = JSON.parse(onChange.mock.calls[0][0]);
            const childrenAfterAdd = afterAdd.nodeData.children as Array<{ id: string; topic: string }>;
            expect(childrenAfterAdd).toHaveLength(2);
            expect(childrenAfterAdd[1].id).toBe(addedId);
            expect(childrenAfterAdd[1].topic).toBe('Added Child');

            onChange.mockClear();
            container.focus();
            dispatchKey(container, 'Delete');
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const afterDelete = JSON.parse(onChange.mock.calls[0][0]);
            expect(afterDelete.nodeData.children).toHaveLength(1);
            expect(afterDelete.selectedId).not.toBe(addedId);
            expect(afterDelete.selectedIds ?? []).not.toContain(addedId);
            expect(board.getSelectedNodeId()).toBe('root');
        });

        test('Enter adds a sibling node and Backspace deletes a selected child node', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('child-1');
            container.focus();

            dispatchKey(container, 'Enter');
            await flushAsync();

            const siblingId = board.getSelectedNodeId();
            expect(siblingId).not.toBeNull();
            expect(siblingId).not.toBe('child-1');

            const editor = container.querySelector('textarea') as HTMLTextAreaElement | null;
            expect(editor).not.toBeNull();
            editor!.value = 'Sibling Topic';
            dispatchKey(editor!, 'Enter');
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const afterSibling = JSON.parse(onChange.mock.calls[0][0]);
            expect(afterSibling.nodeData.children).toHaveLength(2);

            onChange.mockClear();
            container.focus();
            dispatchKey(container, 'Backspace');
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const afterDelete = JSON.parse(onChange.mock.calls[0][0]);
            expect(afterDelete.nodeData.children).toHaveLength(1);
            expect(board.getSelectedNodeId()).toBe('root');
        });

        test('f toggles fold state and Shift+B / Shift+I / Shift+X apply formatting styles', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('child-1');
            container.focus();

            // Fold child-1 via 'f'
            dispatchKey(container, 'f');
            await flushAsync();

            expect(onChange).toHaveBeenCalled();
            let latest = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            expect(latest.nodeData.children[0].isFolded).toBe(true);

            // Bold (Shift+B), Italic (Shift+I), Strikethrough (Shift+X)
            onChange.mockClear();
            dispatchKey(container, 'B', { shiftKey: true });
            dispatchKey(container, 'I', { shiftKey: true });
            dispatchKey(container, 'X', { shiftKey: true });
            await flushAsync();

            expect(onChange).toHaveBeenCalled();
            latest = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            const childStyle = latest.nodeData.children[0].style ?? {};
            expect(childStyle.fontWeight).toBe('bold');
            expect(childStyle.fontStyle).toBe('italic');
            expect(childStyle.textDecoration).toBe('line-through');
        });

        test('m opens command palette and Ctrl+Z inside command palette input does not forward request-undo', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            postedMessages.length = 0;

            container.focus();
            dispatchKey(container, 'm');
            await flushAsync();

            const paletteInput = container.querySelector('input') as HTMLInputElement | null;
            expect(paletteInput).not.toBeNull();

            // Focus inside INPUT should suppress VS Code Ctrl+Z forwarding
            paletteInput!.focus();
            dispatchKey(paletteInput!, 'z', { ctrlKey: true });
            await flushAsync();

            expect(postedMessages.some((m) => m.type === 'request-undo')).toBe(false);

            // Close palette with Escape
            dispatchKey(paletteInput!, 'Escape');
            await flushAsync();
        });
    });

    describe('Icon and UI button clicks', () => {
        test('clicking node element updates selection and clicking fold toggle icon toggles isFolded', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            const childNodeEl = Array.from(container.querySelectorAll('.mindmap-node'))
                .find((el) => el.textContent?.includes('Child 1')) as HTMLElement | undefined;
            expect(childNodeEl).toBeDefined();

            childNodeEl!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await flushAsync();
            expect(board.getSelectedNodeId()).toBe('child-1');

            // Locate fold toggle buttons (.mindmap-toggle-btn): index 0 = root, index 1 = child-1
            const foldToggles = Array.from(container.querySelectorAll('.mindmap-toggle-btn')) as HTMLElement[];
            expect(foldToggles.length).toBeGreaterThanOrEqual(2);
            const childFoldToggle = foldToggles[1];
            expect(childFoldToggle.textContent?.trim()).toBe('-');

            childFoldToggle.click();
            await flushAsync();

            expect(onChange).toHaveBeenCalled();
            const afterFold = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            expect(afterFold.nodeData.children[0].isFolded).toBe(true);
            expect(childFoldToggle.textContent?.trim()).toBe('+');

            // Click again to unfold
            onChange.mockClear();
            childFoldToggle.click();
            await flushAsync();
            const afterUnfold = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            expect(afterUnfold.nodeData.children[0].isFolded).toBe(false);
            expect(childFoldToggle.textContent?.trim()).toBe('-');
        });

        test('clicking layout switcher icon buttons changes layout mode', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();

            const board = app.getBoard()!;
            const leftBtn = findButtonByTitlePart('Layout: Left');
            const rightBtn = findButtonByTitlePart('Layout: Right');

            leftBtn.click();
            await flushAsync();
            expect(board.getLayoutMode()).toBe('Left');

            rightBtn.click();
            await flushAsync();
            expect(board.getLayoutMode()).toBe('Right');
        });

        test('selecting an icon via the command palette assigns the icon to the selected node', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('child-1');
            container.focus();

            // Open command palette -> Enter selects first menu item ("> Icon") -> filter "Check" -> Enter
            dispatchKey(container, 'm');
            await flushAsync();

            const paletteInput = container.querySelector('.command-palette input') as HTMLInputElement | null;
            expect(paletteInput).not.toBeNull();

            dispatchKey(paletteInput!, 'Enter');
            await flushAsync();

            paletteInput!.value = 'Check';
            paletteInput!.dispatchEvent(new Event('input', { bubbles: true }));
            await flushAsync();

            dispatchKey(paletteInput!, 'Enter');
            await flushAsync();

            expect(onChange).toHaveBeenCalled();
            const updated = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            expect(updated.nodeData.children[0].icon).toBe('check');
        });

        test('clicking an icon item in the command palette with mouse preserves selection and assigns icon (kakidash 0.4.5+)', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify(BASE_MINDMAP));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('child-1');
            container.focus();

            // Open command palette -> mouse-click "> Icon" -> mouse-click "Check"
            dispatchKey(container, 'm');
            await flushAsync();

            const iconMenuItem = Array.from(container.querySelectorAll('.command-palette li'))
                .find((el) => /icon/i.test(el.textContent || '')) as HTMLElement | undefined;
            expect(iconMenuItem).toBeDefined();
            iconMenuItem!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await flushAsync();

            const checkIconItem = Array.from(container.querySelectorAll('.command-palette li'))
                .find((el) => el.textContent?.includes('Check')) as HTMLElement | undefined;
            expect(checkIconItem).toBeDefined();
            checkIconItem!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await flushAsync();

            expect(board.getSelectedNodeId()).toBe('child-1');
            expect(onChange).toHaveBeenCalled();
            const updated = JSON.parse(onChange.mock.calls[onChange.mock.calls.length - 1][0]);
            expect(updated.nodeData.children[0].icon).toBe('check');
        });

        test('clicking Zoom Image icon opens full-resolution overlay from image store and clicking overlay closes it', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            const imagesMap: Record<string, string> = {};
            imagesMap['sample.png'] = 'data:image/png;base64,FULLRES_BYTES';

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root Topic',
                    root: true,
                    children: [
                        {
                            id: 'img-1',
                            topic: '',
                            imageRef: 'sample.png',
                            thumbnail: 'data:image/webp;base64,THUMB_BYTES',
                            imageSize: { width: 120, height: 80 },
                            children: []
                        }
                    ]
                }
            }), imagesMap);
            await flushAsync();

            const zoomIcon = container.querySelector('[title="Zoom Image"]') as HTMLElement | null;
            expect(zoomIcon).not.toBeNull();

            zoomIcon!.click();
            await flushAsync();

            const overlayImg = Array.from(document.body.querySelectorAll('img'))
                .find((img) => !container.contains(img)) as HTMLImageElement | undefined;
            expect(overlayImg).toBeDefined();
            expect(overlayImg!.src).toContain('FULLRES_BYTES');

            // Clicking the overlay closes it and removes modal image from document.body
            const overlay = overlayImg!.parentElement as HTMLElement;
            overlay.click();
            await flushAsync();
            const remainingOverlayImg = Array.from(document.body.querySelectorAll('img'))
                .find((img) => !container.contains(img));
            expect(remainingOverlayImg).toBeUndefined();
        });
    });

    describe('Clipboard paste (images & text) and VS Code Undo/Redo sync', () => {
        const originalImage = globalThis.Image;
        const originalGetContext = HTMLCanvasElement.prototype.getContext;
        const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;

        beforeEach(() => {
            class MockImage {
                public width = 160;
                public height = 100;
                public onload: (() => void) | null = null;
                public onerror: (() => void) | null = null;
                private _src = '';

                set src(value: string) {
                    this._src = value;
                    queueMicrotask(() => {
                        this.onload?.();
                    });
                }

                get src(): string {
                    return this._src;
                }
            }
            Object.defineProperty(globalThis, 'Image', {
                value: MockImage,
                configurable: true,
                writable: true
            });
            HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
                drawImage: jest.fn()
            })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.toDataURL = jest.fn(() => 'data:image/webp;base64,THUMBNAIL');
        });

        afterEach(() => {
            Object.defineProperty(globalThis, 'Image', {
                value: originalImage,
                configurable: true,
                writable: true
            });
            HTMLCanvasElement.prototype.getContext = originalGetContext;
            HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
        });

        test('pasting an image from clipboard emits imageRef/images and VS Code undo restores focus to parent node', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            const initialJson = JSON.stringify({
                nodeData: { id: 'root', topic: 'Root Topic', root: true, children: [] }
            }, null, 2);
            await app.loadData(initialJson);
            await flushAsync();
            onChange.mockClear();
            postedMessages.length = 0;

            const board = app.getBoard()!;
            board.selectNode('root');
            container.focus();

            const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
            const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
            Object.defineProperty(pasteEvent, 'clipboardData', {
                value: {
                    items: [
                        {
                            type: 'image/png',
                            getAsFile: () => pngBlob
                        }
                    ],
                    getData: () => ''
                }
            });

            container.dispatchEvent(pasteEvent);
            await flushAsync(50);

            expect(onChange).toHaveBeenCalledTimes(1);
            const [emittedJson, emittedImages] = onChange.mock.calls[0];
            const parsedAfterPaste = JSON.parse(emittedJson);
            expect(parsedAfterPaste.nodeData.children).toHaveLength(1);

            const pastedNode = parsedAfterPaste.nodeData.children[0];
            expect(pastedNode.imageRef).toMatch(/^img_.*\.png$/);
            expect(pastedNode.thumbnail).toBe('data:image/webp;base64,THUMBNAIL');
            expect(emittedImages).toBeDefined();
            expect(emittedImages![pastedNode.imageRef]).toContain('data:image/png;base64,');

            // User presses Ctrl+Z -> MindMapApp forwards request-undo to VS Code without internal history corruption
            dispatchKey(container, 'z', { ctrlKey: true });
            await flushAsync();
            expect(postedMessages.some((m) => m.type === 'request-undo')).toBe(true);

            // Extension applies previous TextDocument state back via loadData -> focus returns to parent (root)
            onChange.mockClear();
            await app.loadData(initialJson);
            await flushAsync();

            expect(board.getSelectedNodeId()).toBe('root');
            expect(onChange).not.toHaveBeenCalled();

            // Redo restores the pasted image node and moves focus to it
            await app.loadData(emittedJson, emittedImages);
            await flushAsync();
            expect(board.getSelectedNodeId()).toBe(pastedNode.id);
        });

        test('pasting plain text from clipboard creates a child node and suppresses identical JSON echo on loadData', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root Topic', root: true, children: [] }
            }));
            await flushAsync();
            onChange.mockClear();

            const board = app.getBoard()!;
            board.selectNode('root');
            container.focus();

            const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
            Object.defineProperty(pasteEvent, 'clipboardData', {
                value: {
                    items: [],
                    getData: (mime: string) => (mime === 'text/plain' ? 'Pasted Note' : '')
                }
            });

            container.dispatchEvent(pasteEvent);
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const [emittedJson] = onChange.mock.calls[0];
            const parsed = JSON.parse(emittedJson);
            expect(parsed.nodeData.children).toHaveLength(1);
            expect(parsed.nodeData.children[0].topic).toBe('Pasted Note');

            // Echo with CRLF line endings must NOT trigger another onChange
            onChange.mockClear();
            await app.loadData(emittedJson.replace(/\n/g, '\r\n'));
            await flushAsync();
            expect(onChange).not.toHaveBeenCalled();
        });

        test('Tab node addition + VS Code Undo/Redo round-trip restores parent then child selection without internal history conflict', async () => {
            app = new MindMapApp(container, {}, onChange, mockVscode);
            const initialJson = JSON.stringify(BASE_MINDMAP, null, 2);
            await app.loadData(initialJson);
            await flushAsync();
            onChange.mockClear();
            postedMessages.length = 0;

            const board = app.getBoard()!;
            board.selectNode('root');
            container.focus();

            dispatchKey(container, 'Tab');
            await flushAsync();
            const addedId = board.getSelectedNodeId();
            const editor = container.querySelector('textarea') as HTMLTextAreaElement;
            editor.value = 'Roundtrip Node';
            dispatchKey(editor, 'Enter');
            await flushAsync();

            expect(onChange).toHaveBeenCalledTimes(1);
            const afterAddJson = onChange.mock.calls[0][0];

            // Ctrl+Z -> request-undo sent to VS Code; undo snapshot applied -> parent selected
            container.focus();
            dispatchKey(container, 'z', { ctrlKey: true });
            await flushAsync();
            expect(postedMessages.map((m) => m.type)).toContain('request-undo');

            await app.loadData(initialJson);
            await flushAsync();
            expect(board.getSelectedNodeId()).toBe('root');

            // Ctrl+Shift+Z and Ctrl+Y -> request-redo sent to VS Code; redo snapshot applied -> child re-selected
            postedMessages.length = 0;
            dispatchKey(container, 'Z', { ctrlKey: true, shiftKey: true });
            dispatchKey(container, 'y', { ctrlKey: true });
            await flushAsync();
            expect(postedMessages.filter((m) => m.type === 'request-redo')).toHaveLength(2);

            await app.loadData(afterAddJson);
            await flushAsync();
            expect(board.getSelectedNodeId()).toBe(addedId);
        });
    });
});
