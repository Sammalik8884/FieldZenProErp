import { openDB, DBSchema, IDBPDatabase } from "idb";

export interface SyncQueueItem {
    id: string;
    entityType: string;
    operation: "Create" | "Update" | "Delete";
    serverId?: number | null;
    mobileUpdatedAt: string;
    payload: any;
}

export interface OfflineHttpOutboxItem {
    id: string;
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    url: string;
    data?: any;
    label: string;
    createdAt: string;
}

export interface ApiCacheEntry {
    cacheKey: string;
    url: string;
    data: any;
    updatedAt: string;
}

interface FieldZenDB extends DBSchema {
    syncQueue: {
        key: string;
        value: SyncQueueItem;
    };
    httpOutbox: {
        key: string;
        value: OfflineHttpOutboxItem;
    };
    apiCache: {
        key: string;
        value: ApiCacheEntry;
    };
}

const SIM_OFFLINE_KEY = "fzp_erp_simulated_offline";

export const getSimulatedOffline = (): boolean => {
    if (typeof window === "undefined") return false;
    try {
        return sessionStorage.getItem(SIM_OFFLINE_KEY) === "1";
    } catch {
        return false;
    }
};

export const setSimulatedOffline = (offline: boolean): void => {
    if (typeof window === "undefined") return;
    try {
        if (offline) sessionStorage.setItem(SIM_OFFLINE_KEY, "1");
        else sessionStorage.removeItem(SIM_OFFLINE_KEY);
        window.dispatchEvent(new CustomEvent("fzp:offline-mode-changed", { detail: { simulatedOffline: offline } }));
    } catch {
        // Ignore storage errors
    }
};

export const isEffectivelyOnline = (): boolean => {
    if (typeof navigator === "undefined") return true;
    return navigator.onLine && !getSimulatedOffline();
};

let dbPromise: Promise<IDBPDatabase<FieldZenDB>> | null = null;

export const initDB = () => {
    if (typeof window === "undefined") return null;

    if (!dbPromise) {
        dbPromise = (async () => {
            const db = await openDB<FieldZenDB>("fieldzenpro-sync", 2, {
                upgrade(upgradeDb) {
                    if (!upgradeDb.objectStoreNames.contains("syncQueue")) {
                        upgradeDb.createObjectStore("syncQueue", { keyPath: "id" });
                    }
                    if (!upgradeDb.objectStoreNames.contains("httpOutbox")) {
                        upgradeDb.createObjectStore("httpOutbox", { keyPath: "id" });
                    }
                    if (!upgradeDb.objectStoreNames.contains("apiCache")) {
                        upgradeDb.createObjectStore("apiCache", { keyPath: "cacheKey" });
                    }
                },
            });

            try {
                if (window.indexedDB?.databases) {
                    const dbs = await window.indexedDB.databases();
                    if (dbs.some((d) => d.name === "mytech-sync")) {
                        const oldDb = await openDB<any>("mytech-sync", 1);
                        if (oldDb.objectStoreNames.contains("syncQueue")) {
                            const oldItems = await oldDb.getAll("syncQueue");
                            for (const item of oldItems) {
                                await db.put("syncQueue", item);
                            }
                            oldDb.close();
                            window.indexedDB.deleteDatabase("mytech-sync");
                        }
                    }
                }
            } catch {
                // Ignore legacy DB check failure
            }

            return db;
        })();
    }
    return dbPromise;
};

// ── Entity Sync Queue ────────────────────────────────────────────────────────
export const addToSyncQueue = async (item: SyncQueueItem) => {
    const db = await initDB();
    if (db) await db.put("syncQueue", item);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

export const getSyncQueue = async (): Promise<SyncQueueItem[]> => {
    const db = await initDB();
    if (!db) return [];
    return await db.getAll("syncQueue");
};

export const removeFromSyncQueue = async (id: string) => {
    const db = await initDB();
    if (db) await db.delete("syncQueue", id);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

export const clearSyncQueue = async () => {
    const db = await initDB();
    if (db) await db.clear("syncQueue");
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

// ── HTTP Write Outbox (Automatic Offline Mutations) ──────────────────────────
export const addToHttpOutbox = async (item: OfflineHttpOutboxItem) => {
    const db = await initDB();
    if (db) await db.put("httpOutbox", item);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

export const getHttpOutbox = async (): Promise<OfflineHttpOutboxItem[]> => {
    const db = await initDB();
    if (!db) return [];
    const all = await db.getAll("httpOutbox");
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
};

export const removeFromHttpOutbox = async (id: string) => {
    const db = await initDB();
    if (db) await db.delete("httpOutbox", id);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

export const clearHttpOutbox = async () => {
    const db = await initDB();
    if (db) await db.clear("httpOutbox");
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fzp:outbox-updated"));
};

// ── Local API Read Cache (Offline Page Viewing) ──────────────────────────────
export const setCachedApiResponse = async (cacheKey: string, url: string, data: any) => {
    try {
        const db = await initDB();
        if (!db) return;
        await db.put("apiCache", {
            cacheKey,
            url,
            data,
            updatedAt: new Date().toISOString(),
        });
    } catch {
        // Non-blocking cache write
    }
};

export const getCachedApiResponse = async (cacheKey: string): Promise<ApiCacheEntry | undefined> => {
    try {
        const db = await initDB();
        if (!db) return undefined;
        return await db.get("apiCache", cacheKey);
    } catch {
        return undefined;
    }
};

export const getAllCachedApiEntries = async (): Promise<ApiCacheEntry[]> => {
    try {
        const db = await initDB();
        if (!db) return [];
        const all = await db.getAll("apiCache");
        return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
        return [];
    }
};
