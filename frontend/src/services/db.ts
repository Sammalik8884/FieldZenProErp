import { openDB, DBSchema, IDBPDatabase } from 'idb';

export interface SyncQueueItem {
  id: string; // The GUID (LocalMobileId)
  entityType: string;
  operation: 'Create' | 'Update' | 'Delete';
  serverId?: number | null;
  mobileUpdatedAt: string;
  payload: any;
}

interface FieldZenDB extends DBSchema {
  syncQueue: {
    key: string;
    value: SyncQueueItem;
  };
}

let dbPromise: Promise<IDBPDatabase<FieldZenDB>> | null = null;

export const initDB = () => {
    if (typeof window === 'undefined') return null; // Protect SSR
    
    if (!dbPromise) {
        dbPromise = (async () => {
            const db = await openDB<FieldZenDB>('fieldzenpro-sync', 1, {
                upgrade(upgradeDb) {
                    if (!upgradeDb.objectStoreNames.contains('syncQueue')) {
                        upgradeDb.createObjectStore('syncQueue', { keyPath: 'id' });
                    }
                },
            });

            // Seamless migration from legacy mytech-sync if present
            try {
                if (window.indexedDB?.databases) {
                    const dbs = await window.indexedDB.databases();
                    if (dbs.some(d => d.name === 'mytech-sync')) {
                        const oldDb = await openDB<FieldZenDB>('mytech-sync', 1);
                        if (oldDb.objectStoreNames.contains('syncQueue')) {
                            const oldItems = await oldDb.getAll('syncQueue');
                            for (const item of oldItems) {
                                await db.put('syncQueue', item);
                            }
                            oldDb.close();
                            window.indexedDB.deleteDatabase('mytech-sync');
                        }
                    }
                }
            } catch {
                // Graceful fallback if indexedDB.databases is unsupported
            }

            return db;
        })();
    }
    return dbPromise;
};

export const addToSyncQueue = async (item: SyncQueueItem) => {
    const db = await initDB();
    if (db) await db.put('syncQueue', item);
};

export const getSyncQueue = async (): Promise<SyncQueueItem[]> => {
    const db = await initDB();
    if (!db) return [];
    return await db.getAll('syncQueue');
};

export const removeFromSyncQueue = async (id: string) => {
    const db = await initDB();
    if (db) await db.delete('syncQueue', id);
};

export const clearSyncQueue = async () => {
    const db = await initDB();
    if (db) await db.clear('syncQueue');
};
