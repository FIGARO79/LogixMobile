import AsyncStorage from '@react-native-async-storage/async-storage';
import client from '../api/client';

const W2W_ITEM_CACHE_KEY = '@w2w_items_cache';
const W2W_MASTER_MTIME_KEY = '@w2w_master_mtime';
const MAX_CACHED_ITEMS = 50000;

interface SyncStatusResponse {
    master_items?: number;
}

interface SyncMasterRow {
    Item_Code?: string;
    Item_Description?: string;
    Bin_1?: string;
}

interface SyncMasterDataResponse {
    master_items?: SyncMasterRow[];
}

export interface W2WCachedItem {
    item_code: string;
    description?: string;
    bin_location?: string;
    system_qty?: number;
    in_master?: boolean;
    updated_at?: number;
}

type CacheMap = Record<string, W2WCachedItem>;

let memoryCache: CacheMap | null = null;
let loadPromise: Promise<CacheMap> | null = null;

function normalizeCode(code?: string): string {
    return (code || '').trim().toUpperCase();
}

async function loadCache(): Promise<CacheMap> {
    if (memoryCache) {
        return memoryCache;
    }
    if (loadPromise) {
        return loadPromise;
    }

    loadPromise = AsyncStorage.getItem(W2W_ITEM_CACHE_KEY)
        .then((raw) => {
            if (!raw) {
                memoryCache = {};
                return memoryCache;
            }
            const parsed = JSON.parse(raw) as unknown;
            memoryCache =
                parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                    ? (parsed as CacheMap)
                    : {};
            return memoryCache;
        })
        .catch((err) => {
            console.warn('[W2W Cache] Error leyendo caché local:', err);
            memoryCache = {};
            return memoryCache;
        })
        .finally(() => {
            loadPromise = null;
        });

    return loadPromise;
}

function pruneCacheIfNeeded(cache: CacheMap): void {
    const keys = Object.keys(cache);
    if (keys.length <= MAX_CACHED_ITEMS) {
        return;
    }
    keys.sort(
        (a, b) => (cache[a]?.updated_at || 0) - (cache[b]?.updated_at || 0)
    );
    const excess = keys.length - MAX_CACHED_ITEMS;
    for (let i = 0; i < excess; i += 1) {
        delete cache[keys[i]];
    }
}

async function persistCache(cache: CacheMap): Promise<void> {
    try {
        pruneCacheIfNeeded(cache);
        await AsyncStorage.setItem(W2W_ITEM_CACHE_KEY, JSON.stringify(cache));
    } catch (err) {
        console.warn('[W2W Cache] Error guardando caché local:', err);
    }
}

/**
 * Busca un ítem en la caché local de W2W por SKU o código alterno consultado.
 */
export async function getW2WItemFromCache(
    code: string
): Promise<W2WCachedItem | null> {
    const key = normalizeCode(code);
    if (!key) {
        return null;
    }
    const cache = await loadCache();
    return cache[key] || null;
}

/**
 * Guarda un ítem consultado en caché local (indexado por su item_code y alias buscado).
 */
export async function saveW2WItemToCache(
    item: W2WCachedItem,
    searchedCode?: string
): Promise<void> {
    const primaryKey = normalizeCode(item.item_code);
    const aliasKey = normalizeCode(searchedCode);
    if (!primaryKey && !aliasKey) {
        return;
    }

    const cache = await loadCache();
    const entry: W2WCachedItem = {
        item_code: item.item_code,
        description: item.description,
        bin_location: item.bin_location,
        system_qty: item.system_qty,
        in_master: item.in_master,
        updated_at: Date.now(),
    };

    if (primaryKey) {
        cache[primaryKey] = entry;
    }
    if (aliasKey && aliasKey !== primaryKey) {
        cache[aliasKey] = entry;
    }

    await persistCache(cache);
}

/**
 * Guarda múltiples ítems (por ejemplo desde la lista de reconteos) en la caché local.
 */
export async function saveW2WItemsToCache(
    items: W2WCachedItem[]
): Promise<void> {
    if (!items || items.length === 0) {
        return;
    }
    const cache = await loadCache();
    const now = Date.now();
    let changed = false;

    for (const item of items) {
        const key = normalizeCode(item.item_code);
        if (!key) {
            continue;
        }
        cache[key] = {
            item_code: item.item_code,
            description: item.description,
            bin_location: item.bin_location,
            system_qty: item.system_qty,
            in_master: item.in_master,
            updated_at: now,
        };
        changed = true;
    }

    if (changed) {
        await persistCache(cache);
    }
}

let masterSyncPromise: Promise<number> | null = null;

/**
 * Sincroniza el catálogo maestro desde /api/sync/master_data si cambió en el servidor.
 * Retorna la cantidad de ítems sincronizados (0 si ya estaba actualizado o falló).
 */
export async function syncW2WMasterCatalog(): Promise<number> {
    if (masterSyncPromise) {
        return masterSyncPromise;
    }

    masterSyncPromise = (async () => {
        try {
            const statusRes = await client.get<SyncStatusResponse>(
                '/api/sync/status'
            );
            const serverMtime = Number(statusRes.data?.master_items || 0);
            const savedMtimeStr = await AsyncStorage.getItem(
                W2W_MASTER_MTIME_KEY
            );
            const savedMtime = savedMtimeStr ? Number(savedMtimeStr) : -1;

            const currentCache = await loadCache();
            if (
                serverMtime > 0 &&
                serverMtime === savedMtime &&
                Object.keys(currentCache).length > 0
            ) {
                return 0;
            }

            const masterRes = await client.get<SyncMasterDataResponse>(
                '/api/sync/master_data',
                { timeout: 30000 }
            );
            const rows = masterRes.data?.master_items || [];
            if (rows.length === 0) {
                return 0;
            }

            const now = Date.now();
            const nextCache: CacheMap = { ...currentCache };
            let count = 0;

            for (const row of rows) {
                const code = normalizeCode(row.Item_Code);
                if (!code) {
                    continue;
                }
                nextCache[code] = {
                    item_code: code,
                    description: row.Item_Description || 'N/A',
                    bin_location: row.Bin_1 || 'N/A',
                    in_master: true,
                    updated_at: now,
                };
                count += 1;
            }

            memoryCache = nextCache;
            await persistCache(nextCache);
            if (serverMtime > 0) {
                await AsyncStorage.setItem(
                    W2W_MASTER_MTIME_KEY,
                    String(serverMtime)
                );
            }
            console.log(
                `[W2W Cache] Catálogo maestro sincronizado: ${count} ítems.`
            );
            return count;
        } catch (err) {
            console.warn(
                '[W2W Cache] No se pudo sincronizar catálogo maestro:',
                err
            );
            return 0;
        } finally {
            masterSyncPromise = null;
        }
    })();

    return masterSyncPromise;
}
