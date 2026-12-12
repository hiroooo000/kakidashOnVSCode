import type { MindMapStyles, NotificationType } from 'kakidash';

export type { NotificationType };

export type HostToWebviewMessage =
    | {
        type: 'update';
        text: string;
        images?: Record<string, string>;
    }
    | {
        type: 'settings';
        nodeWidth: number;
        customStyles: MindMapStyles;
    }
    | {
        type: 'import-response';
        requestId: string;
        data: ArrayBuffer | null;
    }
    | {
        type: 'confirm-response';
        requestId: string;
        confirmed: boolean;
    };

export type WebviewToHostMessage =
    | {
        type: 'client:ready';
    }
    | {
        type: 'change';
        text: string;
        images?: Record<string, string>;
    }
    | {
        type: 'request-undo';
    }
    | {
        type: 'request-redo';
    }
    | {
        type: 'clipboard-write';
        text: string;
    }
    | {
        type: 'request-import';
        requestId: string;
        format: string;
    }
    | {
        type: 'request-export';
        data: ArrayBuffer | string;
        filename?: string;
        format: string;
    }
    | {
        type: 'notify';
        message: string;
        level: NotificationType;
    }
    | {
        type: 'request-confirm';
        requestId: string;
        message: string;
    };

export interface WebviewApi {
    postMessage(message: WebviewToHostMessage): void;
}

const HOST_TO_WEBVIEW_TYPES = new Set<string>([
    'update',
    'settings',
    'import-response',
    'confirm-response'
]);

const WEBVIEW_TO_HOST_TYPES = new Set<string>([
    'client:ready',
    'change',
    'request-undo',
    'request-redo',
    'clipboard-write',
    'request-import',
    'request-export',
    'notify',
    'request-confirm'
]);

/**
 * Runtime type guard for messages sent from the Extension Host to the Webview.
 */
export function isHostToWebviewMessage(value: unknown): value is HostToWebviewMessage {
    if (!value || typeof value !== 'object') {
        return false;
    }
    const candidate = value as { type?: unknown };
    return typeof candidate.type === 'string' && HOST_TO_WEBVIEW_TYPES.has(candidate.type);
}

/**
 * Runtime type guard for messages sent from the Webview to the Extension Host.
 */
export function isWebviewToHostMessage(value: unknown): value is WebviewToHostMessage {
    if (!value || typeof value !== 'object') {
        return false;
    }
    const candidate = value as { type?: unknown };
    return typeof candidate.type === 'string' && WEBVIEW_TO_HOST_TYPES.has(candidate.type);
}
