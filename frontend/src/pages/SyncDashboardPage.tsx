import React, { useEffect, useState } from "react";
import { apiClient } from "../services/apiClient";
import { format } from "date-fns";
import {
    ShieldAlert,
    History,
    CheckCircle2,
    Wifi,
    WifiOff,
    RefreshCw,
    Database,
    CloudUpload,
} from "lucide-react";
import toast from "react-hot-toast";
import { useSync } from "../contexts/SyncContext";
import { PageHeader } from "../components/ui/PageHeader";
import { StatCard } from "../components/dashboard/StatCard";

interface SyncLog {
    id: number;
    userId: string;
    role: string;
    itemsPushed: number;
    itemsPulled: number;
    conflictsResolved: number;
    errorsEncountered: number;
    syncTime: string;
}

interface SyncConflict {
    id: number;
    entityType: string;
    serverId: number;
    localMobileId: string;
    serverPayloadJson: string;
    clientPayloadJson: string;
    resolutionStrategy: string;
    conflictTime: string;
}

export const SyncDashboardPage: React.FC = () => {
    const {
        isOnline,
        pendingCount,
        outboxItems,
        cachedPagesCount,
        isSyncing,
        forceSync,
        toggleOfflineMode,
    } = useSync();
    const [logs, setLogs] = useState<SyncLog[]>([]);
    const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchData = async () => {
        setLoading(true);
        try {
            const [logsRes, confRes] = await Promise.all([
                apiClient.get("/Sync/logs").catch(() => ({ data: [] })),
                apiClient.get("/Sync/conflicts").catch(() => ({ data: [] })),
            ]);
            setLogs(Array.isArray(logsRes.data) ? logsRes.data : []);
            setConflicts(Array.isArray(confRes.data) ? confRes.data : []);
        } catch {
            toast.error("Failed to load sync history");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="HR, Governance & Settings"
                title="Offline Working & Sync Center"
                subtitle="Keep viewing records and saving work when internet drops. Saved actions send automatically once connection returns."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => toggleOfflineMode()}
                            className={`h-10 px-4 rounded-lg border text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
                                !isOnline
                                    ? "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
                                    : "bg-card border-border text-foreground hover:bg-secondary"
                            }`}
                        >
                            {!isOnline ? <Wifi className="h-4 w-4 text-emerald-600" /> : <WifiOff className="h-4 w-4 text-amber-600" />}
                            <span>{!isOnline ? "Reconnect to Online Mode" : "Test Work Offline Mode"}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                forceSync();
                                fetchData();
                            }}
                            disabled={!isOnline || isSyncing}
                            className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 disabled:opacity-50"
                        >
                            <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`} />
                            <span>{isSyncing ? "Syncing..." : "Sync Saved Updates"}</span>
                        </button>
                    </div>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Connection Status"
                    value={isOnline ? "Online" : "Offline Mode"}
                    subtitle={isOnline ? "Connected to live cloud server" : "Saving work locally on this device"}
                    icon={isOnline ? Wifi : WifiOff}
                    accentColor={isOnline ? "emerald" : "amber"}
                />
                <StatCard
                    title="Waiting to Send"
                    value={pendingCount}
                    subtitle="Offline actions saved on device"
                    icon={CloudUpload}
                    accentColor="blue"
                />
                <StatCard
                    title="Offline Pages Ready"
                    value={cachedPagesCount}
                    subtitle="Modules saved for 0-internet viewing"
                    icon={Database}
                    accentColor="indigo"
                />
                <StatCard
                    title="Double-Save Protections"
                    value={conflicts.length}
                    subtitle="Resolved overlapping edits"
                    icon={ShieldAlert}
                    accentColor={conflicts.length > 0 ? "amber" : "emerald"}
                />
            </div>

            {outboxItems.length > 0 && (
                <div className="orderful-card overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-border bg-amber-50/70 flex items-center justify-between">
                        <span className="text-sm font-bold text-amber-900">
                            Updates Saved on This Device Waiting to Send ({outboxItems.length})
                        </span>
                        {isOnline && (
                            <button
                                type="button"
                                onClick={forceSync}
                                className="h-8 px-3 btn-vermillion text-xs"
                            >
                                Send All Now
                            </button>
                        )}
                    </div>
                    <div className="divide-y divide-border">
                        {outboxItems.map((item) => (
                            <div key={item.id} className="px-5 py-3 flex items-center justify-between text-sm">
                                <div>
                                    <div className="font-semibold text-foreground">{item.label}</div>
                                    <div className="text-xs text-muted-foreground font-mono">{item.method} {item.url}</div>
                                </div>
                                <span className="text-xs text-muted-foreground whitespace-nowrap">
                                    {format(new Date(item.createdAt), "dd MMM, HH:mm:ss")}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="orderful-card overflow-hidden flex flex-col">
                    <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <History className="text-primary h-4 w-4" />
                            <h2 className="text-sm font-bold text-foreground">Recent Device Sync History</h2>
                        </div>
                        <span className="text-xs text-muted-foreground font-semibold">{logs.length} records</span>
                    </div>
                    <div className="overflow-x-auto flex-1">
                        {loading ? (
                            <div className="p-10 text-center text-sm text-muted-foreground">Loading sync history...</div>
                        ) : logs.length === 0 ? (
                            <div className="p-10 text-center text-sm text-muted-foreground">
                                No field sync batches recorded yet.
                            </div>
                        ) : (
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs text-muted-foreground uppercase bg-secondary/50 border-b border-border">
                                    <tr>
                                        <th className="px-5 py-3 font-bold">Role</th>
                                        <th className="px-5 py-3 font-bold">Result</th>
                                        <th className="px-5 py-3 font-bold">Sent / Received</th>
                                        <th className="px-5 py-3 font-bold text-right">Time</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {logs.map((log) => (
                                        <tr key={log.id} className="hover:bg-muted/20">
                                            <td className="px-5 py-3 font-semibold text-foreground">{log.role}</td>
                                            <td className="px-5 py-3">
                                                {log.errorsEncountered > 0 ? (
                                                    <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-xs font-semibold">
                                                        {log.errorsEncountered} Issue(s)
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-xs font-semibold">
                                                        <CheckCircle2 size={12} /> Complete
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3 text-xs font-semibold space-x-2">
                                                <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1E3A8A]">
                                                    Sent {log.itemsPushed}
                                                </span>
                                                <span className="px-2 py-0.5 rounded bg-secondary text-foreground">
                                                    Loaded {log.itemsPulled}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3 text-right text-xs text-muted-foreground whitespace-nowrap">
                                                {format(new Date(log.syncTime), "dd MMM, HH:mm")}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>

                <div className="orderful-card overflow-hidden flex flex-col">
                    <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <ShieldAlert className="text-amber-600 h-4 w-4" />
                            <h2 className="text-sm font-bold text-foreground">Overlapping Update Alerts</h2>
                        </div>
                        <span className="text-xs text-muted-foreground font-semibold">{conflicts.length} alerts</span>
                    </div>
                    <div className="overflow-x-auto flex-1">
                        {conflicts.length === 0 ? (
                            <div className="p-10 text-center text-sm text-muted-foreground">
                                Zero overlapping offline edits — every record is cleanly in sync.
                            </div>
                        ) : (
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs text-muted-foreground uppercase bg-secondary/50 border-b border-border">
                                    <tr>
                                        <th className="px-5 py-3 font-bold">Record Type</th>
                                        <th className="px-5 py-3 font-bold">Resolution</th>
                                        <th className="px-5 py-3 font-bold text-right">Time</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {conflicts.map((c) => (
                                        <tr key={c.id} className="hover:bg-muted/20">
                                            <td className="px-5 py-3">
                                                <div className="font-semibold text-foreground">{c.entityType}</div>
                                                <div className="text-xs text-muted-foreground font-mono">#{c.serverId}</div>
                                            </td>
                                            <td className="px-5 py-3">
                                                <span className="px-2.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded text-xs font-semibold">
                                                    {c.resolutionStrategy}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3 text-right text-xs text-muted-foreground whitespace-nowrap">
                                                {format(new Date(c.conflictTime), "dd MMM, HH:mm")}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
