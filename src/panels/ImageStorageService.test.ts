import * as vscode from 'vscode';
import { ImageStorageService } from './ImageStorageService';

jest.mock('vscode', () => {
    const fileTypeMap: Record<string, number> = {};
    fileTypeMap['File'] = 1;

    const createUri = (fsPath: string) => ({
        fsPath,
        toString: () => `file://${fsPath}`
    });

    return {
        workspace: {
            fs: {
                readDirectory: jest.fn().mockResolvedValue([]),
                readFile: jest.fn(),
                writeFile: jest.fn().mockResolvedValue(undefined),
                createDirectory: jest.fn().mockResolvedValue(undefined),
                delete: jest.fn().mockResolvedValue(undefined)
            }
        },
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Uri: {
            joinPath: jest.fn((base: { fsPath: string }, ...segments: string[]) =>
                createUri([base.fsPath, ...segments].join('/'))
            ),
            file: jest.fn((fsPath: string) => createUri(fsPath))
        },
        // eslint-disable-next-line @typescript-eslint/naming-convention
        FileType: fileTypeMap
    };
}, { virtual: true });

describe('ImageStorageService', () => {
    let service: ImageStorageService;
    let docUri: vscode.Uri;

    beforeEach(() => {
        jest.clearAllMocks();
        service = new ImageStorageService();
        docUri = vscode.Uri.file('/workspace/sample.mindmap');
    });

    test('getImagesDir should append _images suffix without extension', () => {
        expect(service.getImagesDir(docUri).fsPath).toBe('/workspace/sample_images');
    });

    test('isSafeImageFileName should allow valid names and reject traversal/path separators', () => {
        expect(service.isSafeImageFileName('img_1.png', '/workspace/sample_images')).toBe(true);
        expect(service.isSafeImageFileName('../evil.png', '/workspace/sample_images')).toBe(false);
        expect(service.isSafeImageFileName('sub/evil.png', '/workspace/sample_images')).toBe(false);
        expect(service.isSafeImageFileName('sub\\evil.png', '/workspace/sample_images')).toBe(false);
        expect(service.isSafeImageFileName('.', '/workspace/sample_images')).toBe(false);
        expect(service.isSafeImageFileName('..', '/workspace/sample_images')).toBe(false);
        expect(service.isSafeImageFileName('bad\0.png', '/workspace/sample_images')).toBe(false);
    });

    test('saveImages should save valid images, skip cached/empty/unsafe refs, and update cache', async () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const cache = new Set<string>(['cached.png']);
            const images: Record<string, string> = {};
            images['cached.png'] = 'data:image/png;base64,AQID';
            images['../evil.png'] = 'data:image/png;base64,AQID';
            images['empty.png'] = 'data:image/png;base64,   ';
            images['valid.png'] = 'data:image/png;base64,AQID';
            images['raw.jpg'] = 'BAUG';

            await service.saveImages(docUri, images, cache);

            expect(vscode.workspace.fs.createDirectory).toHaveBeenCalledWith(
                expect.objectContaining({ fsPath: '/workspace/sample_images' })
            );
            expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(2);
            expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(
                expect.objectContaining({ fsPath: '/workspace/sample_images/valid.png' }),
                expect.any(Buffer)
            );
            expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(
                expect.objectContaining({ fsPath: '/workspace/sample_images/raw.jpg' }),
                expect.any(Buffer)
            );
            expect(cache.has('valid.png')).toBe(true);
            expect(cache.has('raw.jpg')).toBe(true);
            expect(cache.has('../evil.png')).toBe(false);
        } finally {
            warnSpy.mockRestore();
        }
    });

    test('readImages should map MIME types and respect excludeRefs and diskCache', async () => {
        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['a.jpg', vscode.FileType.File],
            ['b.svg', vscode.FileType.File],
            ['cached.png', vscode.FileType.File]
        ]);
        (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(Buffer.from('img'));

        const excludeRefs = new Set<string>(['cached.png']);
        const diskCache = new Set<string>();
        const result = await service.readImages(docUri, excludeRefs, diskCache);

        const expectedB64 = Buffer.from('img').toString('base64');
        expect(result['a.jpg']).toBe(`data:image/jpeg;base64,${expectedB64}`);
        expect(result['b.svg']).toBe(`data:image/svg+xml;base64,${expectedB64}`);
        expect(result['cached.png']).toBeUndefined();
        expect(Array.from(diskCache)).toEqual(['a.jpg', 'b.svg', 'cached.png']);
        expect(excludeRefs.has('a.jpg')).toBe(true);
        expect(excludeRefs.has('b.svg')).toBe(true);
    });

    test('cleanupUnusedImages should delete only unreferenced files and prune savedDiskImageRefs', async () => {
        const doc = {
            uri: docUri,
            getText: () => JSON.stringify({
                nodeData: {
                    id: 'root',
                    topic: 'Root',
                    children: [
                        { id: '1', topic: '', imageRef: 'keep.png' },
                        { id: '2', topic: '', thumbnailRef: 'keep_thumb.webp' }
                    ]
                }
            })
        } as unknown as vscode.TextDocument;

        (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValue([
            ['keep.png', vscode.FileType.File],
            ['keep_thumb.webp', vscode.FileType.File],
            ['unused.png', vscode.FileType.File]
        ]);

        const savedRefs = new Set<string>(['keep.png', 'unused.png']);
        await service.cleanupUnusedImages(doc, savedRefs);

        expect(vscode.workspace.fs.delete).toHaveBeenCalledTimes(1);
        expect(vscode.workspace.fs.delete).toHaveBeenCalledWith(
            expect.objectContaining({ fsPath: '/workspace/sample_images/unused.png' })
        );
        expect(savedRefs.has('keep.png')).toBe(true);
        expect(savedRefs.has('unused.png')).toBe(false);
    });
});
