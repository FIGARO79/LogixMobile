import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { isAxiosError, AxiosRequestConfig } from 'axios';
import client from '../api/client';
import eventEmitter, { EVENTS } from './events';

const QUEUE_KEY = 'offline_sync_queue';
let isProcessingQueue = false;

export interface QueuedRequest {
    id: string;
    url: string;
    method: string;
    data: unknown;
    timestamp: string;
}

interface SyncRequestConfig extends AxiosRequestConfig {
    _skipOfflineQueue?: boolean;
}

interface W2WQueuedPayload {
    session_id?: number | string | null;
    item_code?: string;
    counted_location?: string;
    counted_qty?: number;
    [key: string]: unknown;
}

const parseW2WPayload = (data: unknown): W2WQueuedPayload | null => {
    if (!data) return null;
    if (typeof data === 'string') {
        try {
            const parsed = JSON.parse(data);
            return parsed && typeof parsed === 'object'
                ? (parsed as W2WQueuedPayload)
                : null;
        } catch {
            return null;
        }
    }
    if (typeof data === 'object') {
        return data as W2WQueuedPayload;
    }
    return null;
};

/**
 * Añade una petición a la cola de sincronización offline.
 * Para conteos W2W (/api/w2w/save_count), si ya existe un conteo pendiente
 * para la misma llave (session_id, counted_location, item_code),
 * sobrescribe su cantidad y timestamp en lugar de duplicar la petición.
 */
export const queueRequest = async (
    url: string,
    method: string,
    data: unknown
): Promise<void> => {
    try {
        const queueStr = await AsyncStorage.getItem(QUEUE_KEY);
        const queue: QueuedRequest[] = queueStr ? JSON.parse(queueStr) : [];

        if (
            url.includes('/api/w2w/save_count') &&
            method.toLowerCase() === 'post'
        ) {
            const incoming = parseW2WPayload(data);
            if (incoming) {
                const inLoc = String(incoming.counted_location || '')
                    .trim()
                    .toUpperCase();
                const inCode = String(incoming.item_code || '')
                    .trim()
                    .toUpperCase();
                const inSession = String(incoming.session_id ?? '');

                const existingIdx = queue.findIndex((req) => {
                    if (
                        !req.url.includes('/api/w2w/save_count') ||
                        req.method.toLowerCase() !== 'post'
                    ) {
                        return false;
                    }
                    const prev = parseW2WPayload(req.data);
                    if (!prev) return false;
                    return (
                        String(prev.session_id ?? '') === inSession &&
                        String(prev.counted_location || '')
                            .trim()
                            .toUpperCase() === inLoc &&
                        String(prev.item_code || '')
                            .trim()
                            .toUpperCase() === inCode
                    );
                });

                if (existingIdx !== -1) {
                    const updatedQueue = [...queue];
                    updatedQueue[existingIdx] = {
                        ...updatedQueue[existingIdx],
                        data: incoming,
                        timestamp: new Date().toISOString(),
                    };
                    await AsyncStorage.setItem(
                        QUEUE_KEY,
                        JSON.stringify(updatedQueue)
                    );
                    console.log(
                        `[Offline Queue] Conteo W2W actualizado en cola: ${inLoc} / ${inCode} -> ${incoming.counted_qty}`
                    );
                    return;
                }
            }
        }

        const newRequest: QueuedRequest = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            url,
            method,
            data,
            timestamp: new Date().toISOString(),
        };

        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([...queue, newRequest]));
        console.log(`[Offline Queue] Petición añadida: ${method.toUpperCase()} ${url}`);
    } catch (e) {
        console.error('Error al encolar petición offline:', e);
    }
};

/**
 * Obtiene el número de peticiones pendientes en la cola.
 */
export const getQueueSize = async (): Promise<number> => {
    try {
        const queueStr = await AsyncStorage.getItem(QUEUE_KEY);
        if (!queueStr) return 0;
        const queue: QueuedRequest[] = JSON.parse(queueStr);
        return queue.length;
    } catch {
        return 0;
    }
};

/**
 * Devuelve el conjunto de llaves "BIN::SKU" de conteos W2W que siguen pendientes en cola.
 */
export const getPendingW2WKeys = async (): Promise<Set<string>> => {
    const keys = new Set<string>();
    try {
        const queueStr = await AsyncStorage.getItem(QUEUE_KEY);
        if (!queueStr) return keys;
        const queue: QueuedRequest[] = JSON.parse(queueStr);
        for (const req of queue) {
            if (req.url.includes('/api/w2w/save_count')) {
                const payload = parseW2WPayload(req.data);
                if (!payload) continue;
                const loc = String(payload.counted_location || '')
                    .trim()
                    .toUpperCase();
                const code = String(payload.item_code || '')
                    .trim()
                    .toUpperCase();
                if (loc && code) {
                    keys.add(`${loc}::${code}`);
                }
            }
        }
    } catch {
        // Ignorar error de lectura
    }
    return keys;
};

/**
 * Procesa todas las peticiones en la cola.
 */
export const processQueue = async (): Promise<void> => {
    if (isProcessingQueue) return;
    isProcessingQueue = true;

    try {
        const state = await NetInfo.fetch();
        if (!state.isConnected) return;

        const queueStr = await AsyncStorage.getItem(QUEUE_KEY);
        if (!queueStr) return;

        const queue: QueuedRequest[] = JSON.parse(queueStr);
        if (queue.length === 0) return;

        console.log(`[Offline Sync] Sincronizando ${queue.length} peticiones...`);

        const completedOrDroppedIds = new Set<string>();

        for (const request of queue) {
            try {
                const reqConfig: SyncRequestConfig = {
                    url: request.url,
                    method: request.method,
                    data: request.data,
                    _skipOfflineQueue: true,
                    headers:
                        request.data instanceof FormData
                            ? { 'Content-Type': 'multipart/form-data' }
                            : {},
                };
                await client(reqConfig);
                completedOrDroppedIds.add(request.id);
                console.log(
                    `[Offline Sync] Éxito: ${request.method.toUpperCase()} ${request.url}`
                );
            } catch (error) {
                // Conservar peticiones si la sesión expiró (401), fallo CSRF (403) o rate limit (429)
                // para no perder conteos offline; descartar solo errores de validación 4xx definitivos.
                if (
                    isAxiosError(error) &&
                    error.response &&
                    error.response.status >= 400 &&
                    error.response.status < 500 &&
                    error.response.status !== 401 &&
                    error.response.status !== 403 &&
                    error.response.status !== 429
                ) {
                    console.error(
                        `[Offline Sync] Error crítico (${error.response.status}) en ${request.url}. Descartando petición.`
                    );
                    completedOrDroppedIds.add(request.id);
                    continue;
                }

                if (isAxiosError(error) && error.response && error.response.status >= 500) {
                    console.error(
                        `[Offline Sync] Error del servidor (500) en ${request.url}:`,
                        error.response.data
                    );
                }
                console.error(
                    `[Offline Sync] Error temporal en ${request.url}, manteniendo en cola.`
                );
            }
        }

        // Releer la cola por si se encolaron nuevas peticiones durante el envío
        const latestStr = await AsyncStorage.getItem(QUEUE_KEY);
        const latestQueue: QueuedRequest[] = latestStr
            ? JSON.parse(latestStr)
            : [];
        const remainingQueue = latestQueue.filter(
            (item) => !completedOrDroppedIds.has(item.id)
        );
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remainingQueue));
        eventEmitter.emit(EVENTS.SYNC_COMPLETED);
        eventEmitter.emit(EVENTS.SYNC_NEEDED);
    } catch (e) {
        console.error('Error procesando la cola de sincronización:', e);
    } finally {
        isProcessingQueue = false;
    }
};

/**
 * Hook de ejemplo para inicializar el escucha de red (debe llamarse en App.tsx o un provider global).
 */
export const startSyncListener = (): (() => void) => {
    return NetInfo.addEventListener((state) => {
        if (state.isConnected) {
            processQueue();
        }
    });
};
