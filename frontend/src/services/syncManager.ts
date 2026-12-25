import {
    getSyncQueue,
    clearSyncQueue,
    getHttpOutbox,
    removeFromHttpOutbox,
    isEffectivelyOnline,
} from "./db";
import { apiClient, OfflineCapableConfig } from "./apiClient";

export interface SyncRunResult {
    success: boolean;
    syncedCount: number;
    failedCount: number;
}

export const processSyncQueue = async (): Promise<SyncRunResult> => {
    if (!isEffectivelyOnline()) {
        return { success: false, syncedCount: 0, failedCount: 0 };
    }

    let syncedCount = 0;
    let failedCount = 0;

    // 1. Replay queued HTTP write mutations in chronological order
    try {
        const outboxItems = await getHttpOutbox();
        for (const item of outboxItems) {
            try {
                await apiClient.request({
                    method: item.method,
                    url: item.url,
                    data: item.data,
                    _bypassOffline: true,
                } as OfflineCapableConfig);
                await removeFromHttpOutbox(item.id);
                syncedCount += 1;
            } catch (err: any) {
                const status = err?.response?.status;
                // Drop permanent validation errors (4xx except 401/408/429) so one bad payload never blocks the queue forever
                if (status && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) {
                    await removeFromHttpOutbox(item.id);
                }
                failedCount += 1;
            }
        }
    } catch (error) {
        console.error("HTTP Outbox Sync Failed:", error);
    }

    // 2. Replay legacy entity syncQueue via /Sync/push
    try {
        const queueItems = await getSyncQueue();
        if (queueItems.length > 0) {
            const requestPayload = {
                changes: queueItems.map((item) => ({
                    entityType: item.entityType,
                    localMobileId: item.id,
                    serverId: item.serverId || null,
                    operation: item.operation,
                    mobileUpdatedAt: item.mobileUpdatedAt,
                    payload: item.payload,
                })),
            };

            const response = await apiClient.post("/Sync/push", requestPayload, {
                _bypassOffline: true,
            } as OfflineCapableConfig);

            if (response.data) {
                await clearSyncQueue();
                syncedCount += queueItems.length;
            }
        }
    } catch (error) {
        console.error("Entity Sync Manager Failed:", error);
        failedCount += 1;
    }

    return {
        success: failedCount === 0,
        syncedCount,
        failedCount,
    };
};
