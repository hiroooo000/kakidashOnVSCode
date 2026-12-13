import { MindMapApp } from './MindMapApp';
import { Kakidash } from 'kakidash';

// Mock everything from kakidash
jest.mock('kakidash', () => {
    let eventListeners: { [key: string]: Function } = {};

    return {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Kakidash: jest.fn().mockImplementation(() => {
            eventListeners = {};
            return {
                loadData: jest.fn().mockImplementation(() => {
                    // Simulate change event during load if a listener exists
                    if (eventListeners['model:change']) {
                        eventListeners['model:change']();
                    }
                }),
                on: jest.fn().mockImplementation((event, callback) => {
                    eventListeners[event] = callback;
                }),
                getData: jest.fn().mockReturnValue({ id: 'root', topic: 'Mock Data' }),
                getImages: jest.fn().mockReturnValue({ 'img1': 'data:image/png;base64,...' }),
                gcImages: jest.fn(),
                setMaxNodeWidth: jest.fn(),
                updateGlobalStyles: jest.fn(),
                getRoot: jest.fn().mockReturnValue(null),
                getSelectedNodeId: jest.fn().mockReturnValue(null),
                destroy: jest.fn()
            };
        })
    };
});

describe('MindMapApp', () => {
    let container: HTMLElement;
    let app: MindMapApp;

    beforeEach(() => {
        // Reset DOM
        document.body.innerHTML = '<div id="mindmap-container"></div>';
        container = document.getElementById('mindmap-container') as HTMLElement;
        jest.clearAllMocks();
    });

    afterEach(() => {
        if (app) {
            app.dispose();
            app = undefined as unknown as MindMapApp;
        }
        document.body.innerHTML = '';
    });

    test('should throw error if container is null', () => {
        expect(() => {
            new MindMapApp(null as any);
        }).toThrow('Container element not found');
    });

    test('should not overwrite window.confirm on module load', () => {
        const originalConfirm = window.confirm;
        const customConfirm = jest.fn(() => false);
        window.confirm = customConfirm;

        try {
            jest.isolateModules(() => {
                require('./MindMapApp');
            });
            expect(window.confirm).toBe(customConfirm);
        } finally {
            window.confirm = originalConfirm;
        }
    });

    test('should initialize Kakidash with container', () => {
        app = new MindMapApp(container);
        expect(Kakidash).toHaveBeenCalledWith(container, expect.objectContaining({
            getImage: expect.any(Function)
        }));
    });

    test('should load valid data wrapped in nodeData', () => {
        app = new MindMapApp(container);
        const board = app.getBoard();

        const validJson = JSON.stringify({
            id: 'root',
            topic: 'Test Topic',
            children: []
        });

        app.loadData(validJson);

        // Expect loadData to be called with Object containing nodeData
        expect(board?.loadData).toHaveBeenCalledWith({
            nodeData: {
                id: 'root',
                topic: 'Test Topic',
                children: []
            }
        });
    });

    test('should handle empty text by loading default root', () => {
        app = new MindMapApp(container);
        const board = app.getBoard();

        app.loadData('');

        expect(board?.loadData).toHaveBeenCalledWith(expect.objectContaining({
            nodeData: expect.objectContaining({
                id: 'root',
                topic: 'Root Topic'
            })
        }));
    });

    test('should handle invalid JSON by loading default root', () => {
        app = new MindMapApp(container);
        const board = app.getBoard();

        app.loadData('{ invalid json');

        expect(board?.loadData).toHaveBeenCalledWith(expect.objectContaining({
            nodeData: expect.objectContaining({
                id: 'root',
                topic: 'Root Topic'
            })
        }));
    });

    test('should call onChange when model:change event fires', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard();

        expect(board?.on).toHaveBeenCalledWith('model:change', expect.any(Function));

        // Initial load to set isSyncing to false
        await app.loadData('{}');

        // Manually trigger the event listener
        const callback = (board?.on as jest.Mock).mock.calls.find(
            (call: any[]) => call[0] === 'model:change'
        )[1];
        callback();
        await Promise.resolve();

        expect(board?.getImages).toHaveBeenCalled();
        expect(onChange).toHaveBeenCalledWith(expect.stringContaining('Mock Data'), expect.any(Object));
    });

    // This test relies on the mock implementation of loadData triggering the event
    test('should NOT call onChange during loadData due to isSyncing', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);

        // Verify loadData trigger event inside mock
        await app.loadData('{}');
        await Promise.resolve();

        // Since loadData triggers the event inside the mock, valid onChange would be called if isSyncing wasn't working.
        // We expect it NOT to be called because isSyncing should be true.
        expect(onChange).not.toHaveBeenCalled();
    });

    test('should skip loadData when text only differs by CRLF vs LF from lastSentText', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard()!;

        (board.getData as jest.Mock).mockReturnValue({
            nodeData: { id: 'root', topic: 'Root', children: [] },
            selectedId: 'root',
            selectedIds: ['root']
        });

        await app.loadData('{}');
        (board.loadData as jest.Mock).mockClear();

        // Trigger model:change to populate lastSentText (LF)
        const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
            (call: any[]) => call[0] === 'model:change'
        )[1];
        modelChangeCallback();
        await Promise.resolve();

        const sentText = onChange.mock.calls[0][0] as string;
        const crlfText = sentText.replace(/\n/g, '\r\n');

        await app.loadData(crlfText);
        expect(board.loadData).not.toHaveBeenCalled();
    });

    test('should skip loadData when text only differs by trailing newline or JSON formatting', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard()!;

        (board.getData as jest.Mock).mockReturnValue({
            nodeData: { id: 'root', topic: 'Root', children: [] },
            selectedId: 'root',
            selectedIds: ['root']
        });

        await app.loadData('{}');
        (board.loadData as jest.Mock).mockClear();

        const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
            (call: any[]) => call[0] === 'model:change'
        )[1];
        modelChangeCallback();
        await Promise.resolve();

        const sentText = onChange.mock.calls[0][0] as string;
        const compactJsonWithNewline = JSON.stringify(JSON.parse(sentText)) + '\n';

        await app.loadData(compactJsonWithNewline);
        expect(board.loadData).not.toHaveBeenCalled();
    });

    test('should sanitize deleted node IDs from selectedId/selectedIds on model:change', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard()!;

        await app.loadData('{}');

        (board.getData as jest.Mock).mockReturnValue({
            nodeData: { id: 'root', topic: 'Root', children: [] },
            selectedId: 'deleted-node',
            selectedIds: ['deleted-node', 'root']
        });

        const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
            (call: any[]) => call[0] === 'model:change'
        )[1];
        modelChangeCallback();
        await Promise.resolve();

        const sentData = JSON.parse(onChange.mock.calls[0][0]);
        expect(sentData.selectedId).toBeUndefined();
        expect(sentData.selectedIds).toEqual(['root']);
    });

    test('should capture parent selection after synchronous selectNode following model:change on delete', async () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard()!;

        await app.loadData('{}');

        // Simulate removeNode: deleteNode emits model:change while deleted node is still selected,
        // then synchronously calls selectNode(parentId) before yielding.
        let currentSelection = 'deleted-child';
        (board.getData as jest.Mock).mockImplementation(() => ({
            nodeData: { id: 'root', topic: 'Root', children: [{ id: 'parent', topic: 'Parent', children: [] }] },
            selectedId: currentSelection,
            selectedIds: [currentSelection]
        }));

        const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
            (call: any[]) => call[0] === 'model:change'
        )[1];
        modelChangeCallback();
        currentSelection = 'parent';

        await Promise.resolve();

        const sentData = JSON.parse(onChange.mock.calls[0][0]);
        expect(sentData.selectedId).toBe('parent');
        expect(sentData.selectedIds).toEqual(['parent']);
    });

    test('should sanitize non-existent selectedId/selectedIds in loadData', async () => {
        app = new MindMapApp(container);
        const board = app.getBoard()!;

        const json = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root', children: [{ id: 'child-1', topic: 'Child', children: [] }] },
            selectedId: 'deleted-node',
            selectedIds: ['deleted-node', 'child-1']
        });

        await app.loadData(json);

        expect(board.loadData).toHaveBeenCalledWith({
            nodeData: { id: 'root', topic: 'Root', children: [{ id: 'child-1', topic: 'Child', children: [] }] },
            selectedIds: ['child-1']
        });
    });

    describe('Selection reconciliation on subsequent loadData (Undo/Redo)', () => {
        test('should focus parent node when currently selected node is removed (undo add)', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                children: [
                    {
                        id: 'parent-1',
                        children: [{ id: 'child-1', children: [] }]
                    }
                ]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue('child-1');

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'parent-1', topic: 'Parent', children: [] }]
                },
                selectedId: 'unrelated-old-node',
                selectedIds: ['unrelated-old-node']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'parent-1',
                selectedIds: ['parent-1']
            }));
        });

        test('should focus restored node when a node is added back (undo delete)', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                children: [{ id: 'parent-1', children: [] }]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue('parent-1');

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [
                        {
                            id: 'parent-1',
                            topic: 'Parent',
                            children: [
                                {
                                    id: 'restored-node',
                                    topic: 'Restored',
                                    children: [{ id: 'restored-grandchild', topic: 'Grandchild', children: [] }]
                                }
                            ]
                        }
                    ]
                },
                selectedId: 'root',
                selectedIds: ['root']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'restored-node',
                selectedIds: ['restored-node']
            }));
        });

        test('should keep current selection when no nodes are added, removed, or modified', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                topic: 'Root',
                children: [{ id: 'node-1', topic: 'Same Topic', children: [] }]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue('node-1');

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'node-1', topic: 'Same Topic', children: [] }]
                },
                selectedId: 'root',
                selectedIds: ['root']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'node-1',
                selectedIds: ['node-1']
            }));
        });

        test('should focus parent node when an image node is removed on undo even if another node was selected', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                topic: 'Root',
                children: [
                    {
                        id: 'p1',
                        topic: 'Parent 1',
                        children: [{ id: 'img-1', topic: '', imageRef: 'img1.png', children: [] }]
                    },
                    { id: 'p2', topic: 'Parent 2', children: [] }
                ]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue('p2');

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [
                        { id: 'p1', topic: 'Parent 1', children: [] },
                        { id: 'p2', topic: 'Parent 2', children: [] }
                    ]
                },
                selectedId: 'root',
                selectedIds: ['root']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'p1',
                selectedIds: ['p1']
            }));
        });

        test('should focus parent node when an image node is removed on undo even if selection was null', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                topic: 'Root',
                children: [
                    {
                        id: 'p1',
                        topic: 'Parent 1',
                        children: [{ id: 'img-1', topic: '', imageRef: 'img1.png', children: [] }]
                    }
                ]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue(null);

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'p1', topic: 'Parent 1', children: [] }]
                },
                selectedId: 'root',
                selectedIds: ['root']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'p1',
                selectedIds: ['p1']
            }));
        });

        test('should focus modified node when node topic is reverted on undo', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }));

            (board.getRoot as jest.Mock).mockReturnValue({
                id: 'root',
                topic: 'Root',
                children: [{ id: 'node-1', topic: 'Edited Topic', children: [] }]
            });
            (board.getSelectedNodeId as jest.Mock).mockReturnValue('root');

            await app.loadData(JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'node-1', topic: 'Original Topic', children: [] }]
                },
                selectedId: 'root',
                selectedIds: ['root']
            }));

            expect(board.loadData).toHaveBeenLastCalledWith(expect.objectContaining({
                selectedId: 'node-1',
                selectedIds: ['node-1']
            }));
        });

        test('should allow redo loadData after undo loadData updates lastSentText', async () => {
            app = new MindMapApp(container);
            const board = app.getBoard()!;

            const t0 = JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [{ id: 'p1', topic: 'P1', children: [] }] }
            });
            const t1 = JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'p1', topic: 'P1', children: [{ id: 'img-1', topic: '', imageRef: 'img1.png', children: [] }] }]
                }
            });

            await app.loadData(t1);
            await app.loadData(t0);
            (board.loadData as jest.Mock).mockClear();

            // Redo back to t1 should NOT be skipped as duplicate of earlier t1
            await app.loadData(t1);
            expect(board.loadData).toHaveBeenCalledTimes(1);
        });
    });

    describe('VS Code Undo/Redo unification', () => {
        test('should pass maxHistorySize: 0 when vscode API is provided', () => {
            const mockVscode = { postMessage: jest.fn() };
            app = new MindMapApp(container, {}, undefined, mockVscode);

            expect(Kakidash).toHaveBeenCalledWith(
                container,
                expect.objectContaining({
                    maxHistorySize: 0
                })
            );
        });

        test('should flush pending change and forward Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y to VS Code', async () => {
            const mockVscode = { postMessage: jest.fn() };
            const onChange = jest.fn();
            app = new MindMapApp(container, {}, onChange, mockVscode);
            const board = app.getBoard()!;

            // Put app out of syncing state
            await app.loadData('{}');
            const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
                (call: any[]) => call[0] === 'model:change'
            )[1];
            modelChangeCallback();

            const undoEvent = new KeyboardEvent('keydown', {
                key: 'z',
                ctrlKey: true,
                bubbles: true,
                cancelable: true
            });
            window.dispatchEvent(undoEvent);

            expect(undoEvent.defaultPrevented).toBe(true);
            expect(onChange).toHaveBeenCalledTimes(1);
            expect(mockVscode.postMessage).toHaveBeenCalledWith({ type: 'request-undo' });

            const redoShiftZ = new KeyboardEvent('keydown', {
                key: 'Z',
                ctrlKey: true,
                shiftKey: true,
                bubbles: true,
                cancelable: true
            });
            window.dispatchEvent(redoShiftZ);
            expect(mockVscode.postMessage).toHaveBeenCalledWith({ type: 'request-redo' });

            const redoY = new KeyboardEvent('keydown', {
                key: 'y',
                ctrlKey: true,
                bubbles: true,
                cancelable: true
            });
            window.dispatchEvent(redoY);
            expect(mockVscode.postMessage).toHaveBeenCalledWith({ type: 'request-redo' });
        });

        test('should not forward Ctrl+Z when editing textarea or modal dialog is open', () => {
            const mockVscode = { postMessage: jest.fn() };
            app = new MindMapApp(container, {}, undefined, mockVscode);

            const textarea = document.createElement('textarea');
            container.appendChild(textarea);
            textarea.focus();

            const undoInTextarea = new KeyboardEvent('keydown', {
                key: 'z',
                ctrlKey: true,
                bubbles: true,
                cancelable: true
            });
            textarea.dispatchEvent(undoInTextarea);
            expect(undoInTextarea.defaultPrevented).toBe(false);
            expect(mockVscode.postMessage).not.toHaveBeenCalledWith({ type: 'request-undo' });

            textarea.blur();
            const dialog = document.createElement('div');
            dialog.setAttribute('data-kakidash-dialog', 'confirm');
            document.body.appendChild(dialog);

            window.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'z',
                ctrlKey: true,
                bubbles: true,
                cancelable: true
            }));
            expect(mockVscode.postMessage).not.toHaveBeenCalledWith({ type: 'request-undo' });
        });
    });

    describe('Focus, lifecycle, images, theme, and clipboard behaviors', () => {
        test('should subscribe to node:select and node:remove even without onChange and not attach window keydown', () => {
            const addEventListenerSpy = jest.spyOn(window, 'addEventListener');
            try {
                app = new MindMapApp(container);
                const board = app.getBoard()!;

                expect(board.on).toHaveBeenCalledWith('node:select', expect.any(Function));
                expect(board.on).toHaveBeenCalledWith('node:remove', expect.any(Function));
                expect(addEventListenerSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));
            } finally {
                addEventListenerSpy.mockRestore();
            }
        });

        test('should not steal focus on window focus when editing textarea or dialog is open', () => {
            app = new MindMapApp(container);
            const focusSpy = jest.spyOn(container, 'focus');

            const textarea = document.createElement('textarea');
            container.appendChild(textarea);
            textarea.focus();

            window.dispatchEvent(new Event('focus'));
            expect(focusSpy).not.toHaveBeenCalled();

            textarea.blur();
            const dialog = document.createElement('div');
            dialog.setAttribute('data-kakidash-dialog', 'confirm');
            document.body.appendChild(dialog);

            window.dispatchEvent(new Event('focus'));
            expect(focusSpy).not.toHaveBeenCalled();

            dialog.remove();
            window.dispatchEvent(new Event('focus'));
            expect(focusSpy).toHaveBeenCalledTimes(1);
        });

        test('should not call gcImages on model:change and should filter images to referenced imageRefs', async () => {
            const onChange = jest.fn();
            app = new MindMapApp(container, {}, onChange);
            const board = app.getBoard()!;

            await app.loadData('{}');

            (board.getData as jest.Mock).mockReturnValue({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [{ id: 'img-node', topic: '', imageRef: 'kept.png', children: [] }]
                }
            });
            const allImages: Record<string, string> = {};
            allImages['kept.png'] = 'data:image/png;base64,KEPT';
            allImages['deleted.png'] = 'data:image/png;base64,DELETED';
            (board.getImages as jest.Mock).mockReturnValue(allImages);

            const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
                (call: any[]) => call[0] === 'model:change'
            )[1];
            modelChangeCallback();
            await Promise.resolve();

            const expectedImages: Record<string, string> = {};
            expectedImages['kept.png'] = 'data:image/png;base64,KEPT';

            expect(board.gcImages).not.toHaveBeenCalled();
            expect(onChange).toHaveBeenCalledWith(expect.any(String), expectedImages);
        });

        test('should suppress model:change emission when updateOptions updates global styles', async () => {
            const onChange = jest.fn();
            app = new MindMapApp(container, {}, onChange);
            const board = app.getBoard()!;

            await app.loadData('{}');

            (board.updateGlobalStyles as jest.Mock).mockImplementation(() => {
                const modelChangeCallback = (board.on as jest.Mock).mock.calls.find(
                    (call: any[]) => call[0] === 'model:change'
                )[1];
                modelChangeCallback();
            });

            app.updateOptions({
                maxNodeWidth: 400,
                customStyles: { canvas: { background: '#111111' } } as any
            });
            await Promise.resolve();

            expect(board.setMaxNodeWidth).toHaveBeenCalledWith(400);
            expect(board.updateGlobalStyles).toHaveBeenCalled();
            expect(onChange).not.toHaveBeenCalled();
        });

        test('should sync textarea text color with selected node computed color on focusin', () => {
            app = new MindMapApp(container);

            const selectedNode = document.createElement('div');
            selectedNode.className = 'mindmap-node';
            selectedNode.dataset.selected = 'true';
            selectedNode.style.color = 'rgb(238, 238, 238)';
            container.appendChild(selectedNode);

            const textarea = document.createElement('textarea');
            container.appendChild(textarea);

            textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            expect(textarea.style.color).toBe('rgb(238, 238, 238)');
        });

        test('should fallback to vscode clipboard-write when navigator.clipboard.writeText rejects', async () => {
            const mockVscode = { postMessage: jest.fn() };
            const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
            const failingWriteText = jest.fn().mockRejectedValue(new Error('Clipboard blocked'));

            Object.defineProperty(navigator, 'clipboard', {
                value: { writeText: failingWriteText },
                configurable: true
            });

            try {
                app = new MindMapApp(container, {}, undefined, mockVscode);
                await navigator.clipboard.writeText('copied topic');

                expect(failingWriteText).toHaveBeenCalledWith('copied topic');
                expect(mockVscode.postMessage).toHaveBeenCalledWith({
                    type: 'clipboard-write',
                    text: 'copied topic'
                });
            } finally {
                if (originalDescriptor) {
                    Object.defineProperty(navigator, 'clipboard', originalDescriptor);
                } else {
                    delete (navigator as any).clipboard;
                }
            }
        });
    });

    describe('FileHandler', () => {
        let mockVscode: any;

        beforeEach(() => {
            // Mock VSCode API
            mockVscode = {
                postMessage: jest.fn()
            };
        });

        test('should pass fileHandler to Kakidash options', () => {
            app = new MindMapApp(container, {}, undefined, mockVscode);

            expect(Kakidash).toHaveBeenCalledWith(
                container,
                expect.objectContaining({
                    fileHandler: expect.objectContaining({
                        onImportFile: expect.any(Function),
                        onExportFile: expect.any(Function)
                    })
                })
            );
        });

        test('onImportFile should send request-import message and return ArrayBuffer', async () => {
            app = new MindMapApp(container, {}, undefined, mockVscode);

            // Get the fileHandler from Kakidash constructor call
            const kakidashCall = (Kakidash as jest.Mock).mock.calls[0];
            const options = kakidashCall[1];
            const fileHandler = options.fileHandler;

            // Simulate response from extension
            const testData = new ArrayBuffer(8);

            // Call onImportFile
            const resultPromise = fileHandler.onImportFile('xmind');

            // Get the actual requestId from the postMessage call
            expect(mockVscode.postMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'request-import',
                    format: 'xmind'
                })
            );
            const requestId = mockVscode.postMessage.mock.calls[mockVscode.postMessage.mock.calls.length - 1][0].requestId;

            // Send response with the actual requestId
            setTimeout(() => {
                window.dispatchEvent(new MessageEvent('message', {
                    data: {
                        type: 'import-response',
                        requestId,
                        data: testData
                    }
                }));
            }, 10);

            const result = await resultPromise;
            expect(result).toBe(testData);
        });

        test('onImportFile should return null when cancelled', async () => {
            app = new MindMapApp(container, {}, undefined, mockVscode);

            const kakidashCall = (Kakidash as jest.Mock).mock.calls[0];
            const options = kakidashCall[1];
            const fileHandler = options.fileHandler;

            // Call onImportFile
            const resultPromise = fileHandler.onImportFile('xmind');

            // Get the actual requestId from the postMessage call
            const requestId = mockVscode.postMessage.mock.calls[mockVscode.postMessage.mock.calls.length - 1][0].requestId;

            // Simulate cancellation from extension
            setTimeout(() => {
                window.dispatchEvent(new MessageEvent('message', {
                    data: {
                        type: 'import-response',
                        requestId,
                        data: null
                    }
                }));
            }, 10);

            const result = await resultPromise;
            expect(result).toBeNull();
        });

        test('onExportFile should send request-export message with string data', async () => {
            app = new MindMapApp(container, {}, undefined, mockVscode);

            const kakidashCall = (Kakidash as jest.Mock).mock.calls[0];
            const options = kakidashCall[1];
            const fileHandler = options.fileHandler;

            const testData = '# Test Markdown';
            await fileHandler.onExportFile(testData, 'test.md', 'markdown');

            expect(mockVscode.postMessage).toHaveBeenCalledWith({
                type: 'request-export',
                data: testData,
                filename: 'test.md',
                format: 'markdown'
            });
        });

        test('onExportFile should convert Blob to ArrayBuffer before sending', async () => {
            app = new MindMapApp(container, {}, undefined, mockVscode);

            const kakidashCall = (Kakidash as jest.Mock).mock.calls[0];
            const options = kakidashCall[1];
            const fileHandler = options.fileHandler;

            const mockArrayBuffer = new ArrayBuffer(9);
            const testBlob = new Blob(['test data'], { type: 'image/png' });

            // Mock Blob.prototype.arrayBuffer
            const originalArrayBuffer = Blob.prototype.arrayBuffer;
            Blob.prototype.arrayBuffer = jest.fn().mockResolvedValue(mockArrayBuffer);

            await fileHandler.onExportFile(testBlob, 'test.png', 'png');

            expect(Blob.prototype.arrayBuffer).toHaveBeenCalled();
            expect(mockVscode.postMessage).toHaveBeenCalledWith({
                type: 'request-export',
                data: mockArrayBuffer,
                filename: 'test.png',
                format: 'png'
            });

            // Restore original method
            Blob.prototype.arrayBuffer = originalArrayBuffer;
        });
    });

    describe('Incremental image map caching', () => {
        test('should preserve existing myMemoryImageMap entries when loadData receives empty incremental images map', async () => {
            app = new MindMapApp(container);
            const getImageFn = (Kakidash as jest.Mock).mock.calls[0][1].getImage as (ref: string) => string | undefined;

            const initialImages: Record<string, string> = {};
            initialImages['img1.png'] = 'data:image/png;base64,FIRST';

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Root', children: [] }
            }), initialImages);

            expect(getImageFn('img1.png')).toBe('data:image/png;base64,FIRST');

            await app.loadData(JSON.stringify({
                nodeData: { id: 'root', topic: 'Updated', children: [] }
            }), {});

            expect(getImageFn('img1.png')).toBe('data:image/png;base64,FIRST');
        });
    });

    describe('dispose()', () => {
        test('should remove listeners, cancel pending timers, resolve pending requests, and destroy board idempotently', async () => {
            const mockVscode = { postMessage: jest.fn() };
            app = new MindMapApp(container, {}, undefined, mockVscode);
            const board = app.getBoard()!;
            const kakidashOptions = (Kakidash as jest.Mock).mock.calls[0][1];

            // Start an unresolved import request
            const importPromise = kakidashOptions.fileHandler.onImportFile('xmind');

            // Trigger a pending refocus timer via loadData
            jest.useFakeTimers();
            try {
                await app.loadData(JSON.stringify({
                    nodeData: { id: 'root', topic: 'Root', children: [] }
                }));

                const focusSpy = jest.spyOn(container, 'focus');
                focusSpy.mockClear();

                app.dispose();

                // Pending import request must resolve to null
                await expect(importPromise).resolves.toBeNull();

                // Pending timer must not fire focus after dispose
                jest.runAllTimers();
                expect(focusSpy).not.toHaveBeenCalled();

                // Window listeners removed: focus and keydown after dispose should do nothing
                window.dispatchEvent(new Event('focus'));
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
                expect(focusSpy).not.toHaveBeenCalled();
                expect(mockVscode.postMessage).not.toHaveBeenCalledWith({ type: 'request-undo' });

                // Board destroyed once and getBoard cleared; second dispose is a no-op
                expect(board.destroy).toHaveBeenCalledTimes(1);
                expect(app.getBoard()).toBeUndefined();
                app.dispose();
                expect(board.destroy).toHaveBeenCalledTimes(1);
            } finally {
                jest.useRealTimers();
            }
        });
    });

    describe('NotificationHandler integration', () => {
        test('should forward notify calls and resolve confirm requests via VS Code messaging', async () => {
            const mockVscode = { postMessage: jest.fn() };
            app = new MindMapApp(container, {}, undefined, mockVscode);

            const kakidashOptions = (Kakidash as jest.Mock).mock.calls[0][1];
            expect(kakidashOptions.notificationHandler).toBeDefined();

            kakidashOptions.notificationHandler.notify('Export failed', 'error');
            expect(mockVscode.postMessage).toHaveBeenCalledWith({
                type: 'notify',
                message: 'Export failed',
                level: 'error'
            });

            kakidashOptions.notificationHandler.notify('Saved');
            expect(mockVscode.postMessage).toHaveBeenCalledWith({
                type: 'notify',
                message: 'Saved',
                level: 'info'
            });

            const confirmPromise = kakidashOptions.notificationHandler.confirm('Replace existing mindmap?');
            const confirmCall = mockVscode.postMessage.mock.calls.find(
                (call: Array<{ type: string }>) => call[0].type === 'request-confirm'
            );
            expect(confirmCall).toBeDefined();
            const requestId = confirmCall[0].requestId;
            expect(confirmCall[0].message).toBe('Replace existing mindmap?');

            window.dispatchEvent(new MessageEvent('message', {
                data: {
                    type: 'confirm-response',
                    requestId,
                    confirmed: true
                }
            }));

            await expect(confirmPromise).resolves.toBe(true);
        });

        test('should resolve pending confirm requests with false on dispose()', async () => {
            const mockVscode = { postMessage: jest.fn() };
            app = new MindMapApp(container, {}, undefined, mockVscode);
            const kakidashOptions = (Kakidash as jest.Mock).mock.calls[0][1];

            const confirmPromise = kakidashOptions.notificationHandler.confirm('Replace?');
            app.dispose();

            await expect(confirmPromise).resolves.toBe(false);
        });
    });
});
