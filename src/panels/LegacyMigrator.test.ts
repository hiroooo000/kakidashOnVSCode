import * as vscode from 'vscode';
import { TextEncoder } from 'util';
import { LegacyMigrator } from './LegacyMigrator';
import { ImageStorageService } from './ImageStorageService';

if (typeof globalThis.TextEncoder === 'undefined') {
    Object.defineProperty(globalThis, 'TextEncoder', {
        value: TextEncoder,
        configurable: true,
        writable: true
    });
}

jest.mock('vscode', () => {
    const createUri = (fsPath: string) => ({
        fsPath,
        toString: () => `file://${fsPath}`
    });

    return {
        window: {
            showInformationMessage: jest.fn()
        },
        workspace: {
            fs: {
                stat: jest.fn().mockRejectedValue(new Error('ENOENT')),
                writeFile: jest.fn().mockResolvedValue(undefined),
                createDirectory: jest.fn().mockResolvedValue(undefined)
            }
        },
        env: {
            language: 'en'
        },
        commands: {
            executeCommand: jest.fn().mockResolvedValue(undefined)
        },
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Uri: {
            joinPath: jest.fn((base: { fsPath: string }, ...segments: string[]) =>
                createUri([base.fsPath, ...segments].join('/'))
            ),
            file: jest.fn((fsPath: string) => createUri(fsPath))
        }
    };
}, { virtual: true });

describe('LegacyMigrator', () => {
    let imageStorage: ImageStorageService;
    let migrator: LegacyMigrator;

    const createDocument = (text: string, fsPath = '/workspace/legacy.mindmap'): vscode.TextDocument => ({
        uri: vscode.Uri.file(fsPath),
        getText: jest.fn(() => text)
    } as unknown as vscode.TextDocument);

    beforeEach(() => {
        jest.clearAllMocks();
        (vscode.env as unknown as { language: string }).language = 'en';
        (vscode.workspace.fs.stat as jest.Mock).mockRejectedValue(new Error('ENOENT'));
        imageStorage = new ImageStorageService();
        migrator = new LegacyMigrator(imageStorage);
    });

    test('should return false for empty, invalid, or already-modern JSON', async () => {
        expect(await migrator.checkAndMigrateLegacyFormat(createDocument('   '))).toBe(false);
        expect(await migrator.checkAndMigrateLegacyFormat(createDocument('{invalid'))).toBe(false);

        const modern = JSON.stringify({
            nodeData: { id: 'root', topic: 'Root', children: [{ id: '1', topic: 'Img', imageRef: 'img_1.png' }] }
        });
        expect(await migrator.checkAndMigrateLegacyFormat(createDocument(modern))).toBe(false);
        expect(vscode.workspace.fs.writeFile).not.toHaveBeenCalled();
    });

    test('should migrate raw node JSON without nodeData wrapper to *_copy.mindmap', async () => {
        const legacy = JSON.stringify({ id: 'root', topic: 'Legacy Root', children: [] });
        const result = await migrator.checkAndMigrateLegacyFormat(createDocument(legacy));

        expect(result).toBe(true);
        expect(vscode.window.showInformationMessage).toHaveBeenCalledTimes(1);
        expect(vscode.workspace.fs.writeFile).toHaveBeenCalledTimes(1);

        const [writtenUri, writtenBytes] = (vscode.workspace.fs.writeFile as jest.Mock).mock.calls[0];
        expect(writtenUri.fsPath).toBe('/workspace/legacy_copy.mindmap');
        const writtenJson = JSON.parse(Buffer.from(writtenBytes as Uint8Array).toString('utf8'));
        expect(writtenJson).toEqual({
            nodeData: { id: 'root', topic: 'Legacy Root', children: [] }
        });
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode.open',
            expect.objectContaining({ fsPath: '/workspace/legacy_copy.mindmap' })
        );
    });

    test('should extract embedded base64 images via ImageStorageService and mark _needsThumbnailFix', async () => {
        const saveSpy = jest.spyOn(imageStorage, 'saveImages').mockResolvedValue(undefined);
        const legacyWithImage = JSON.stringify({
            nodeData: {
                id: 'root',
                topic: 'Root',
                children: [
                    { id: 'c1', topic: '', image: 'data:image/png;base64,AQID' }
                ]
            }
        });

        const result = await migrator.checkAndMigrateLegacyFormat(createDocument(legacyWithImage));

        expect(result).toBe(true);
        const expectedImages: Record<string, string> = {};
        expectedImages['img_1.png'] = 'data:image/png;base64,AQID';
        expect(saveSpy).toHaveBeenCalledWith(
            expect.objectContaining({ fsPath: '/workspace/legacy_copy.mindmap' }),
            expectedImages
        );

        const [, writtenBytes] = (vscode.workspace.fs.writeFile as jest.Mock).mock.calls[0];
        const writtenJson = JSON.parse(Buffer.from(writtenBytes as Uint8Array).toString('utf8'));
        const child = writtenJson.nodeData.children[0];
        expect(child.image).toBeUndefined();
        expect(child.imageRef).toBe('img_1.png');
        expect(child.thumbnail).toBe('data:image/png;base64,AQID');
        expect(child['_needsThumbnailFix']).toBe(true);
    });

    test('should display English message by default and Japanese message when vscode language starts with ja', async () => {
        const legacy = JSON.stringify({ id: 'root', topic: 'Legacy Root', children: [] });

        await migrator.checkAndMigrateLegacyFormat(createDocument(legacy));
        expect(vscode.window.showInformationMessage).toHaveBeenLastCalledWith(
            '"legacy.mindmap" uses a legacy format or contains embedded images. Creating and opening a migrated copy "legacy_copy.mindmap" to preserve your original file.'
        );

        (vscode.env as unknown as { language: string }).language = 'ja';
        await migrator.checkAndMigrateLegacyFormat(createDocument(legacy));
        expect(vscode.window.showInformationMessage).toHaveBeenLastCalledWith(
            '「legacy.mindmap」は旧バージョンの形式、または埋め込み画像を含んでいます。データの安全な移行のため、新しい形式のコピー「legacy_copy.mindmap」を作成して開きます。'
        );
    });

    test('should increment copy suffix when *_copy.mindmap already exists to avoid overwriting', async () => {
        (vscode.workspace.fs.stat as jest.Mock).mockImplementation((uri: { fsPath: string }) => {
            if (
                uri.fsPath === '/workspace/legacy_copy.mindmap' ||
                uri.fsPath === '/workspace/legacy_copy_2.mindmap'
            ) {
                return Promise.resolve({ type: 1 });
            }
            return Promise.reject(new Error('ENOENT'));
        });

        const saveSpy = jest.spyOn(imageStorage, 'saveImages').mockResolvedValue(undefined);
        const legacyWithImage = JSON.stringify({
            nodeData: {
                id: 'root',
                topic: 'Root',
                children: [{ id: 'c1', topic: '', image: 'data:image/png;base64,AQID' }]
            }
        });

        const result = await migrator.checkAndMigrateLegacyFormat(createDocument(legacyWithImage));

        expect(result).toBe(true);
        expect(saveSpy).toHaveBeenCalledWith(
            expect.objectContaining({ fsPath: '/workspace/legacy_copy_3.mindmap' }),
            expect.anything()
        );
        expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(
            expect.objectContaining({ fsPath: '/workspace/legacy_copy_3.mindmap' }),
            expect.anything()
        );
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode.open',
            expect.objectContaining({ fsPath: '/workspace/legacy_copy_3.mindmap' })
        );
        expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
            expect.stringContaining('legacy_copy_3.mindmap')
        );
    });
});
