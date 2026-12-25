import React, { createContext, useState, useEffect, useContext, ReactNode, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getSyncQueue,
    addToSyncQueue,
    SyncQueueItem,
    getHttpOutbox,
    OfflineHttpOutboxItem,
    getSimulatedOffline,
    setSimulatedOffline,
    isEffectivelyOnline,
    getAllCachedApiEntries,
} from "../services/db";
import { processSyncQueue } from "../services/syncManager";

interface SyncContextType {
    isOnline: boolean;
    isSimulatedOffline: boolean;
    pendingCount: number;
    outboxItems: OfflineHttpOutboxItem[];
    cachedPagesCount: number;
    isSyncing: boolean;
    lastSyncedAt: string | null;
    forceSync: () => Promise<void>;
    toggleOfflineMode: (forceOffline?: boolean) => void;
    enqueueSyncItem: (item: SyncQueueItem) => Promise<void>;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

export const SyncProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [browserOnline, setBrowserOnline] = useState<boolean>(
        typeof navigator !== "undefined" ? navigator.onLine : true
    );
    const [simulatedOffline, setSimOfflineState] = useState<boolean>(() => getSimulatedOffline());
    const [pendingCount, setPendingCount] = useState<number>(0);
    const [outboxItems, setOutboxItems] = useState<OfflineHttpOutboxItem[]>([]);
    const [cachedPagesCount, setCachedPagesCount] = useState<number>(0);
    const [isSyncing, setIsSyncing] = useState<boolean>(false);
    const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

    const isOnline = browserOnline && !simulatedOffline;

    const refreshCounts = useCallback(async () => {
        try {
            const [entityItems, httpItems, cachedEntries] = await Promise.all([
                getSyncQueue(),
                getHttpOutbox(),
                getAllCachedApiEntries(),
            ]);
            setOutboxItems(httpItems);
            setPendingCount(entityItems.length + httpItems.length);
            setCachedPagesCount(cachedEntries.length);
        } catch (e) {
            console.error("Error reading offline state:", e);
        }
    }, []);

    const forceSync = useCallback(async () => {
        if (!isEffectivelyOnline() || isSyncing) return;

        setIsSyncing(true);
        try {
            const res = await processSyncQueue();
            setLastSyncedAt(new Date().toISOString());
            if (res.syncedCount > 0) {
                toast.success(`Synced ${res.syncedCount} saved offline update(s) with the server.`);
                window.dispatchEvent(new CustomEvent("fzp:offline-synced"));
            }
        } finally {
            await refreshCounts();
            setIsSyncing(false);
        }
    }, [isSyncing, refreshCounts]);

    useEffect(() => {
        refreshCounts();
    }, [refreshCounts]);

    useEffect(() => {
        const handleOnline = () => {
            setBrowserOnline(true);
            if (!getSimulatedOffline()) {
                forceSync();
            }
        };
        const handleOffline = () => setBrowserOnline(false);
        const handleOutboxUpdated = () => {
            refreshCounts();
        };
        const handleModeChanged = () => {
            const sim = getSimulatedOffline();
            setSimOfflineState(sim);
            refreshCounts();
            if (!sim && navigator.onLine) {
                forceSync();
            }
        };

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);
        window.addEventListener("fzp:outbox-updated", handleOutboxUpdated);
        window.addEventListener("fzp:offline-mode-changed", handleModeChanged);

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
            window.removeEventListener("fzp:outbox-updated", handleOutboxUpdated);
            window.removeEventListener("fzp:offline-mode-changed", handleModeChanged);
        };
    }, [forceSync, refreshCounts]);

    const toggleOfflineMode = useCallback(
        (forceOffline?: boolean) => {
            const next = typeof forceOffline === "boolean" ? forceOffline : !getSimulatedOffline();
            setSimulatedOffline(next);
            setSimOfflineState(next);
            if (next) {
                toast("Offline Mode enabled — changes will save on this device until you reconnect.", {
                    id: "fzp-offline-toggle",
                });
            } else if (navigator.onLine) {
                toast.success("Back online — syncing any saved offline updates...", {
                    id: "fzp-offline-toggle",
                });
            }
        },
        []
    );

    const enqueueSyncItem = async (item: SyncQueueItem) => {
        await addToSyncQueue(item);
        await refreshCounts();

        if (isEffectivelyOnline()) {
            forceSync();
        }
    };

    return (
        <SyncContext.Provider
            value={{
                isOnline,
                isSimulatedOffline: simulatedOffline,
                pendingCount,
                outboxItems,
                cachedPagesCount,
                isSyncing,
                lastSyncedAt,
                forceSync,
                toggleOfflineMode,
                enqueueSyncItem,
            }}
        >
            {children}
        </SyncContext.Provider>
    );
};

export const useSync = () => {
    const context = useContext(SyncContext);
    if (context === undefined) {
        throw new Error("useSync must be used within a SyncProvider");
    }
    return context;
};
