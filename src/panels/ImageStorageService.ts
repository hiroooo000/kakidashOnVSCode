import * as path from 'path';
import * as vscode from 'vscode';

/**
 * Handles reading, writing, validation, and cleanup of sidecar image files for a mindmap document.
 */
export class ImageStorageService {
    /**
     * Resolves the sidecar `<name>_images` directory URI for a mindmap document.
     */
    public getImagesDir(documentUri: vscode.Uri): vscode.Uri {
        const dir = path.dirname(documentUri.fsPath);
        const name = path.basename(documentUri.fsPath, path.extname(documentUri.fsPath));
        return vscode.Uri.file(path.join(dir, `${name}_images`));
    }

    /**
     * Validates that an image filename is a plain single file name confined to the target images directory.
     */
    public isSafeImageFileName(ref: string, imagesDirPath: string): boolean {
        if (!ref || typeof ref !== 'string' || ref === '.' || ref === '..') {
            return false;
        }
        if (/[/\\\0]/.test(ref)) {
            return false;
        }
        if (path.basename(ref) !== ref || path.win32.basename(ref) !== ref) {
            return false;
        }
        const resolvedDir = path.resolve(imagesDirPath);
        const resolvedFile = path.resolve(resolvedDir, ref);
        const dirPrefix = resolvedDir.endsWith(path.sep) ? resolvedDir : resolvedDir + path.sep;
        return resolvedFile.startsWith(dirPrefix);
    }

    /**
     * Persists base64-encoded images into the document's sidecar images directory.
     */
    public async saveImages(
        uri: vscode.Uri,
        images: Record<string, string>,
        savedDiskImageRefs?: Set<string>
    ): Promise<void> {
        const imagesDir = this.getImagesDir(uri);
        await vscode.workspace.fs.createDirectory(imagesDir);

        for (const [ref, base64Data] of Object.entries(images)) {
            if (!this.isSafeImageFileName(ref, imagesDir.fsPath)) {
                console.warn(`Skipping unsafe image filename: ${ref}`);
                continue;
            }
            if (savedDiskImageRefs?.has(ref)) {
                continue;
            }

            const filePath = vscode.Uri.joinPath(imagesDir, ref);
            const commaIndex = base64Data.indexOf(',');
            const base64 = commaIndex !== -1 ? base64Data.substring(commaIndex + 1) : base64Data;

            if (!base64 || base64.trim() === '') {
                console.warn(`Skipping empty image data for ${ref}`);
                continue;
            }

            try {
                const buffer = Buffer.from(base64, 'base64');
                if (buffer.length > 0) {
                    await vscode.workspace.fs.writeFile(filePath, buffer);
                    savedDiskImageRefs?.add(ref);
                } else {
                    console.warn(`Generated buffer for ${ref} is empty, skipping.`);
                }
            } catch (e) {
                console.error(`Failed to save image ${ref}:`, e);
            }
        }
    }

    /**
     * Reads images from the sidecar directory as data URLs, skipping already-known refs.
     */
    public async readImages(
        uri: vscode.Uri,
        excludeRefs?: Set<string>,
        diskCache?: Set<string>
    ): Promise<Record<string, string>> {
        const imagesDir = this.getImagesDir(uri);
        const images: Record<string, string> = {};

        try {
            const files = await vscode.workspace.fs.readDirectory(imagesDir);
            for (const [fileName, fileType] of files) {
                if (fileType === vscode.FileType.File) {
                    diskCache?.add(fileName);
                    if (excludeRefs?.has(fileName)) {
                        continue;
                    }
                    const filePath = vscode.Uri.joinPath(imagesDir, fileName);
                    const content = await vscode.workspace.fs.readFile(filePath);
                    const base64 = Buffer.from(content).toString('base64');

                    const ext = path.extname(fileName).toLowerCase().slice(1);
                    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
                        ext === 'gif' ? 'image/gif' :
                            ext === 'svg' ? 'image/svg+xml' :
                                ext === 'webp' ? 'image/webp' : 'image/png';

                    images[fileName] = `data:${mime};base64,${base64}`;
                    excludeRefs?.add(fileName);
                }
            }
        } catch {
            // Directory not found is fine, return empty map
        }

        return images;
    }

    /**
     * Deletes image files in the sidecar directory that are no longer referenced by the document.
     */
    public async cleanupUnusedImages(
        document: vscode.TextDocument,
        savedDiskImageRefs?: Set<string>
    ): Promise<void> {
        const imagesDir = this.getImagesDir(document.uri);

        try {
            const text = document.getText();
            const usedRefs = new Set<string>();
            const refRegex = /"(?:image|thumbnail)Ref":\s*"([^"]+)"/g;
            let match;
            while ((match = refRegex.exec(text)) !== null) {
                usedRefs.add(match[1]);
            }

            const files = await vscode.workspace.fs.readDirectory(imagesDir);
            for (const [fileName, fileType] of files) {
                if (fileType === vscode.FileType.File && !usedRefs.has(fileName)) {
                    const filePath = vscode.Uri.joinPath(imagesDir, fileName);
                    await vscode.workspace.fs.delete(filePath);
                    savedDiskImageRefs?.delete(fileName);
                }
            }
        } catch {
            // Directory might not exist or other error, ignore
        }
    }
}
