import { MindMapApp } from './MindMapApp';
import { Kakidash } from 'kakidash';

// Mock everything from kakidash
jest.mock('kakidash', () => {
    let eventListeners: { [key: string]: Function } = {};

    return {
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
                gcImages: jest.fn()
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

    test('should call onChange when model:change event fires', () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);
        const board = app.getBoard();

        expect(board?.on).toHaveBeenCalledWith('model:change', expect.any(Function));

        // Initial load to set isSyncing to false
        app.loadData('{}');

        // Manually trigger the event listener
        const callback = (board?.on as jest.Mock).mock.calls[0][1];
        callback();

        expect(board?.getImages).toHaveBeenCalled();
        expect(onChange).toHaveBeenCalledWith(expect.stringContaining('Mock Data'), expect.any(Object));
    });

    // This test relies on the mock implementation of loadData triggering the event
    test('should NOT call onChange during loadData due to isSyncing', () => {
        const onChange = jest.fn();
        app = new MindMapApp(container, {}, onChange);

        // Verify loadData trigger event inside mock
        app.loadData('{}');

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

        const sentText = onChange.mock.calls[0][0] as string;
        const crlfText = sentText.replace(/\n/g, '\r\n');

        await app.loadData(crlfText);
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

        const sentData = JSON.parse(onChange.mock.calls[0][0]);
        expect(sentData.selectedId).toBeUndefined();
        expect(sentData.selectedIds).toEqual(['root']);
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
});
