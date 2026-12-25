import React from "react";
import { useSync } from "../../contexts/SyncContext";
import { WifiOff, RefreshCw, CheckCircle2, CloudUpload } from "lucide-react";

const SyncStatusWidget: React.FC = () => {
    const { isOnline, isSimulatedOffline, pendingCount, isSyncing, forceSync, toggleOfflineMode } = useSync();

    if (isOnline && pendingCount === 0 && !isSyncing) {
        return null;
    }

    return (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
            {!isOnline && (
                <div className="bg-card border-2 border-amber-300 text-foreground px-4 py-3 rounded-xl elevation-2 flex items-center gap-3 max-w-sm">
                    <div className="h-9 w-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                        <WifiOff className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs sm:text-sm text-foreground">
                            Working Offline {pendingCount > 0 ? `· ${pendingCount} saved on device` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            Pages load from saved device copies and new changes send automatically once reconnected.
                        </p>
                    </div>
                    {isSimulatedOffline && (
                        <button
                            type="button"
                            onClick={() => toggleOfflineMode(false)}
                            className="h-8 px-3 btn-vermillion text-xs shrink-0 whitespace-nowrap"
                        >
                            Reconnect
                        </button>
                    )}
                </div>
            )}

            {isOnline && (isSyncing || pendingCount > 0) && (
                <button
                    type="button"
                    onClick={forceSync}
                    disabled={isSyncing}
                    className="h-10 px-4 rounded-full btn-vermillion text-xs font-bold inline-flex items-center gap-2 elevation-2"
                >
                    {isSyncing ? (
                        <>
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            <span>Sending saved offline updates...</span>
                        </>
                    ) : pendingCount > 0 ? (
                        <>
                            <CloudUpload className="h-4 w-4" />
                            <span>Send {pendingCount} saved offline update(s)</span>
                        </>
                    ) : (
                        <>
                            <CheckCircle2 className="h-4 w-4" />
                            <span>All changes synced</span>
                        </>
                    )}
                </button>
            )}
        </div>
    );
};

export default SyncStatusWidget;
