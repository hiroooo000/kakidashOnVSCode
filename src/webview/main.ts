import { MindMapApp } from './MindMapApp';
import { KakidashOptions } from 'kakidash';
import { WebviewApi, isHostToWebviewMessage } from '../shared/messages';

// VSCode API definition
declare function acquireVsCodeApi(): WebviewApi & {
    getState(): unknown;
    setState(state: unknown): void;
};

declare global {
    interface Window {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        KAKIDASH_OPTIONS: KakidashOptions;
    }
}

function showErrorBanner(message: string): void {
    let banner = document.getElementById('kakidash-error-banner');
    let messageEl: HTMLElement;

    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'kakidash-error-banner';
        banner.style.position = 'fixed';
        banner.style.top = '0';
        banner.style.left = '0';
        banner.style.right = '0';
        banner.style.zIndex = '9999';
        banner.style.background = '#b91c1c';
        banner.style.color = '#ffffff';
        banner.style.padding = '12px 40px 12px 16px';
        banner.style.maxHeight = '40vh';
        banner.style.overflow = 'auto';
        banner.style.whiteSpace = 'pre-wrap';
        banner.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.3)';

        messageEl = document.createElement('div');
        messageEl.className = 'kakidash-error-message';
        banner.appendChild(messageEl);

        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.textContent = '×';
        closeButton.setAttribute('aria-label', 'Close error message');
        closeButton.style.position = 'absolute';
        closeButton.style.top = '8px';
        closeButton.style.right = '10px';
        closeButton.style.background = 'transparent';
        closeButton.style.border = 'none';
        closeButton.style.color = '#ffffff';
        closeButton.style.fontSize = '18px';
        closeButton.style.cursor = 'pointer';
        closeButton.addEventListener('click', () => {
            banner?.remove();
        });
        banner.appendChild(closeButton);

        document.body.appendChild(banner);
    } else {
        messageEl = banner.querySelector('.kakidash-error-message') as HTMLElement;
    }

    if (messageEl) {
        messageEl.innerText = message;
    }
}

window.addEventListener('error', (event) => {
    showErrorBanner('Error: ' + event.message + '\n' + (event.error?.stack || ''));
});

window.addEventListener('unhandledrejection', (event) => {
    showErrorBanner('Unhandled Rejection: ' + event.reason?.message + '\n' + (event.reason?.stack || ''));
});

const vscode = acquireVsCodeApi();
const container = document.getElementById('mindmap-container');

if (container) {
    const options = window.KAKIDASH_OPTIONS || {};
    const app = new MindMapApp(container, options, (text: string, images?: Record<string, string>) => {
        vscode.postMessage({
            type: 'change',
            text: text,
            images: images
        });
    }, vscode);

    // Handle messages from the extension
    const handleWindowMessage = async (event: MessageEvent): Promise<void> => {
        if (!isHostToWebviewMessage(event.data)) {
            return;
        }
        const message = event.data;
        switch (message.type) {
            case 'update':
                await app.loadData(message.text, message.images);
                return;
            case 'settings':
                app.updateOptions({
                    maxNodeWidth: message.nodeWidth,
                    customStyles: message.customStyles
                });
                return;
        }
    };
    window.addEventListener('message', handleWindowMessage);

    window.addEventListener('unload', () => {
        window.removeEventListener('message', handleWindowMessage);
        app.dispose();
    });

    // Notify the extension that we are ready to receive data
    vscode.postMessage({ type: 'client:ready' });
} else {
    console.error('MindMap container not found');
}
