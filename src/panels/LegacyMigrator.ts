import * as path from 'path';
import * as vscode from 'vscode';
import { ImageStorageService } from './ImageStorageService';

interface LegacyNode extends Record<string, unknown> {
    image?: unknown;
    imageRef?: string;
    thumbnail?: unknown;
    children?: unknown[];
}

/**
 * Detects legacy mindmap formats and migrates them to a sidecar-image copy file.
 */
export class LegacyMigrator {
    constructor(private readonly imageStorage: ImageStorageService) { }

    /**
     * Checks whether the document uses a legacy format or embedded base64 images and migrates it if needed.
     */
    public async checkAndMigrateLegacyFormat(document: vscode.TextDocument): Promise<boolean> {
        const text = document.getText();
        if (!text.trim()) {
            return false;
        }

        try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            let needsMigration = false;
            let dataToMigrate: { nodeData: LegacyNode; [key: string]: unknown };

            // 1. Check for missing nodeData wrapper (Primary indicator of legacy format)
            if (!parsed.nodeData || typeof parsed.nodeData !== 'object') {
                needsMigration = true;
                dataToMigrate = { nodeData: parsed as LegacyNode };
            } else {
                dataToMigrate = parsed as { nodeData: LegacyNode; [key: string]: unknown };
            }

            // 2. Check for legacy 'image' property (embedded high-res images)
            if (this.hasLegacyImageProperty(dataToMigrate.nodeData)) {
                needsMigration = true;
            }

            if (needsMigration) {
                const fileName = path.basename(document.uri.fsPath);
                const baseName = path.basename(document.uri.fsPath, path.extname(document.uri.fsPath));
                const dir = path.dirname(document.uri.fsPath);
                const newUri = await this.resolveUniqueCopyUri(dir, baseName);
                const targetFileName = path.basename(newUri.fsPath);

                const isJapanese = vscode.env.language?.toLowerCase().startsWith('ja');
                const message = isJapanese
                    ? `「${fileName}」は旧バージョンの形式、または埋め込み画像を含んでいます。データの安全な移行のため、新しい形式のコピー「${targetFileName}」を作成して開きます。`
                    : `"${fileName}" uses a legacy format or contains embedded images. Creating and opening a migrated copy "${targetFileName}" to preserve your original file.`;
                vscode.window.showInformationMessage(message);

                const extractedImages: Record<string, string> = {};
                const extractCounter = { val: 1 };
                this.extractImagesFromJson(dataToMigrate.nodeData, extractedImages, extractCounter);

                if (Object.keys(extractedImages).length > 0) {
                    await this.imageStorage.saveImages(newUri, extractedImages);
                }

                const encoder = new TextEncoder();
                const uint8Array = encoder.encode(JSON.stringify(dataToMigrate, null, 2));
                await vscode.workspace.fs.writeFile(newUri, uint8Array);

                await vscode.commands.executeCommand('vscode.open', newUri);

                return true;
            }
        } catch {
            // Not valid JSON, ignore
        }

        return false;
    }

    private async fileExists(uri: vscode.Uri): Promise<boolean> {
        if (typeof vscode.workspace.fs.stat !== 'function') {
            return false;
        }
        try {
            await vscode.workspace.fs.stat(uri);
            return true;
        } catch {
            return false;
        }
    }

    private async resolveUniqueCopyUri(dir: string, baseName: string): Promise<vscode.Uri> {
        const firstCandidate = vscode.Uri.file(path.join(dir, `${baseName}_copy.mindmap`));
        if (!(await this.fileExists(firstCandidate))) {
            return firstCandidate;
        }

        for (let index = 2; index <= 1000; index += 1) {
            const candidate = vscode.Uri.file(path.join(dir, `${baseName}_copy_${index}.mindmap`));
            if (!(await this.fileExists(candidate))) {
                return candidate;
            }
        }

        return vscode.Uri.file(path.join(dir, `${baseName}_copy_${Date.now()}.mindmap`));
    }

    private hasLegacyImageProperty(node: unknown): boolean {
        if (!node || typeof node !== 'object') {
            return false;
        }
        const record = node as LegacyNode;

        if (typeof record.image === 'string' && record.image.startsWith('data:')) {
            return true;
        }

        if (Array.isArray(record.children)) {
            return record.children.some((child) => this.hasLegacyImageProperty(child));
        }

        return false;
    }

    private extractImagesFromJson(
        node: unknown,
        images: Record<string, string>,
        counter: { val: number }
    ): boolean {
        if (!node || typeof node !== 'object') {
            return false;
        }
        const record = node as LegacyNode;
        let found = false;

        if (typeof record.image === 'string' && record.image.startsWith('data:')) {
            const match = record.image.match(/^data:image\/(\w+);base64,/);
            const ext = match ? match[1] : 'png';
            const ref = `img_${counter.val++}.${ext}`;

            images[ref] = record.image;
            record.imageRef = ref;

            if (!record.thumbnail) {
                record.thumbnail = record.image;
                record['_needsThumbnailFix'] = true;
            }

            delete record.image;
            found = true;
        }

        if (typeof record.thumbnail === 'string' && record.thumbnail.startsWith('data:')) {
            found = true;
        }

        if (Array.isArray(record.children)) {
            for (const child of record.children) {
                if (this.extractImagesFromJson(child, images, counter)) {
                    found = true;
                }
            }
        }

        return found;
    }
}
