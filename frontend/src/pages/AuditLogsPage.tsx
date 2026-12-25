import { useState, useEffect, useMemo, useCallback } from "react";
import {
    Activity,
    Users,
    FilePlus2,
    Edit3,
    Eye,
    X,
    RefreshCw,
    Calendar,
    UserCheck,
    Layers,
} from "lucide-react";
import { format, subDays, subMonths } from "date-fns";
import { toast } from "react-hot-toast";
import { auditService, AuditLogItemDto } from "../services/auditService";
import { PageHeader } from "../components/ui/PageHeader";
import { StatCard } from "../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";

function parseDiffEntries(oldJson?: string | null, newJson?: string | null) {
    let oldObj: Record<string, any> = {};
    let newObj: Record<string, any> = {};
    try {
        if (oldJson) oldObj = JSON.parse(oldJson);
    } catch {
        oldObj = oldJson ? { Value: oldJson } : {};
    }
    try {
        if (newJson) newObj = JSON.parse(newJson);
    } catch {
        newObj = newJson ? { Value: newJson } : {};
    }
    const keys = Array.from(new Set([...Object.keys(oldObj || {}), ...Object.keys(newObj || {})])).filter(
        (k) =>
            ![
                "PasswordHash",
                "SecurityStamp",
                "ConcurrencyStamp",
                "TenantId",
                "RowVersion",
                "UpdatedAt",
            ].includes(k)
    );
    return keys.map((key) => ({
        field: key.replace(/([a-z])([A-Z])/g, "$1 $2"),
        before: oldObj?.[key] !== undefined && oldObj?.[key] !== null ? String(oldObj[key]) : "—",
        after: newObj?.[key] !== undefined && newObj?.[key] !== null ? String(newObj[key]) : "—",
    }));
}

export const AuditLogsPage = () => {
    const [items, setItems] = useState<AuditLogItemDto[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [hasNextPage, setHasNextPage] = useState(false);
    const [stats, setStats] = useState({ total: 0, created: 0, updated: 0, deleted: 0, activeUsers: 0 });
    const [userOptions, setUserOptions] = useState<{ id: string; fullName: string; email: string; designation?: string }[]>([]);
    const [entityOptions, setEntityOptions] = useState<{ key: string; label: string }[]>([]);
    const [loading, setLoading] = useState(true);

    // Query & Pagination State
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [selectedUserId, setSelectedUserId] = useState("");
    const [selectedEntity, setSelectedEntity] = useState("");
    const [actionTab, setActionTab] = useState("all");
    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [datePreset, setDatePreset] = useState<"7d" | "30d" | "6m" | "all" | "custom">("30d");
    const [customStart, setCustomStart] = useState(format(subDays(new Date(), 30), "yyyy-MM-dd"));
    const [customEnd, setCustomEnd] = useState(format(new Date(), "yyyy-MM-dd"));
    const [selectedLog, setSelectedLog] = useState<AuditLogItemDto | null>(null);

    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(searchInput);
            setPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [searchInput]);

    const dateBounds = useMemo(() => {
        const today = new Date();
        if (datePreset === "7d") {
            return { start: format(subDays(today, 7), "yyyy-MM-dd"), end: format(today, "yyyy-MM-dd") };
        }
        if (datePreset === "30d") {
            return { start: format(subDays(today, 30), "yyyy-MM-dd"), end: format(today, "yyyy-MM-dd") };
        }
        if (datePreset === "6m") {
            return { start: format(subMonths(today, 6), "yyyy-MM-dd"), end: format(today, "yyyy-MM-dd") };
        }
        if (datePreset === "custom") {
            return { start: customStart, end: customEnd };
        }
        return { start: undefined, end: undefined };
    }, [datePreset, customStart, customEnd]);

    const loadLogs = useCallback(async () => {
        try {
            setLoading(true);
            const res = await auditService.getPaginatedLogs({
                page,
                pageSize,
                userId: selectedUserId || undefined,
                entityName: selectedEntity || undefined,
                action: actionTab,
                search: debouncedSearch || undefined,
                startDate: dateBounds.start,
                endDate: dateBounds.end,
                onlyUserActions: true,
            });
            setItems(Array.isArray(res.items) ? res.items : []);
            setTotalCount(res.totalCount || 0);
            setHasNextPage(Boolean(res.hasNextPage));
            if (res.stats) setStats(res.stats);
            if (Array.isArray(res.users)) setUserOptions(res.users);
            if (Array.isArray(res.entities)) setEntityOptions(res.entities);
        } catch (error: any) {
            console.error("Failed to fetch audit logs", error);
            toast.error(error?.response?.data?.error || "Failed to load user audit trail.");
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [page, pageSize, selectedUserId, selectedEntity, actionTab, debouncedSearch, dateBounds]);

    useEffect(() => {
        loadLogs();
    }, [loadLogs]);

    const statusTabs = useMemo(
        () => [
            { key: "all", label: "All User Activity" },
            { key: "created", label: "Created" },
            { key: "updated", label: "Updated & Approved" },
            { key: "deleted", label: "Deleted" },
            { key: "auth", label: "Sign-Ins & Users" },
        ],
        []
    );

    const getActionBadge = (action: string) => {
        const lower = (action || "").toLowerCase();
        if (lower.includes("delete") || lower.includes("remove")) {
            return "bg-rose-50 text-rose-700 border-rose-200";
        }
        if (lower.includes("create") || lower.includes("add") || lower.includes("invite")) {
            return "bg-emerald-50 text-emerald-700 border-emerald-200";
        }
        if (lower.includes("sign")) {
            return "bg-indigo-50 text-indigo-800 border-indigo-200";
        }
        return "bg-amber-50 text-amber-800 border-amber-200";
    };

    const columns = useMemo<DataTableColumnDef<AuditLogItemDto>[]>(
        () => [
            {
                id: "user",
                header: "Performed By",
                accessorFn: (row) => `${row.changedByName || ""} ${row.changedByEmail || ""}`,
                meta: {
                    label: "Performed By",
                    csvHeader: "User",
                    csvValue: (r) => `${r.changedByName || "User"} (${r.changedByEmail || r.changedBy || ""})`,
                },
                cell: ({ row }) => {
                    const l = row.original;
                    const name = l.changedByName || "Team Member";
                    return (
                        <div className="flex items-center gap-2.5 min-w-[180px]">
                            <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center text-xs font-extrabold shrink-0">
                                {name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                                <div className="font-semibold text-foreground truncate">{name}</div>
                                <div className="text-xs text-muted-foreground truncate">
                                    {l.changedByDesignation || l.changedByEmail || "Authenticated User"}
                                </div>
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "action",
                header: "Action",
                accessorFn: (row) => row.action || "",
                meta: { label: "Action", csvHeader: "Action" },
                cell: ({ row }) => (
                    <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold border whitespace-nowrap ${getActionBadge(
                            row.original.action
                        )}`}
                    >
                        {row.original.action}
                    </span>
                ),
            },
            {
                id: "entity",
                header: "Module & Record",
                accessorFn: (row) => row.friendlyEntityName || row.entityName || "",
                meta: {
                    label: "Module & Record",
                    csvHeader: "Module",
                    csvValue: (r) =>
                        `${r.friendlyEntityName || r.entityName || ""}${r.entityId ? ` #${r.entityId}` : ""}`,
                },
                cell: ({ row }) => {
                    const l = row.original;
                    return (
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-semibold text-foreground">
                                {l.friendlyEntityName || l.entityName || "System"}
                            </span>
                            {l.entityId ? (
                                <span className="text-xs font-mono text-primary bg-[#EFF6FF] px-1.5 py-0.5 rounded border border-[#BFDBFE]">
                                    #{l.entityId}
                                </span>
                            ) : null}
                        </div>
                    );
                },
            },
            {
                id: "details",
                header: "Activity Summary",
                accessorFn: (row) => row.details || "",
                meta: { label: "Activity Summary", csvHeader: "Details" },
                cell: ({ row }) => (
                    <div className="min-w-[240px] max-w-[420px] text-sm text-foreground">
                        {row.original.details || "Record modified"}
                    </div>
                ),
            },
            {
                id: "date",
                header: "Timestamp",
                accessorFn: (row) => row.date || "",
                meta: {
                    label: "Timestamp",
                    csvHeader: "Timestamp",
                    csvValue: (r) => (r.date ? new Date(r.date).toLocaleString() : ""),
                },
                cell: ({ row }) => (
                    <span className="text-xs text-muted-foreground font-mono tabular-nums whitespace-nowrap">
                        {row.original.date ? format(new Date(row.original.date), "dd MMM yyyy · HH:mm:ss") : "—"}
                    </span>
                ),
            },
            {
                id: "inspect",
                header: "Changes",
                enableSorting: false,
                meta: { align: "right", label: "Changes", hideFromCsv: true },
                cell: ({ row }) => {
                    const l = row.original;
                    const hasDiff = Boolean(l.oldValue || l.newValue);
                    return (
                        <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => setSelectedLog(l)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                                <Eye className="h-3.5 w-3.5 text-primary" />
                                <span>{hasDiff ? "Inspect Diff" : "View"}</span>
                            </button>
                        </div>
                    );
                },
            },
        ],
        []
    );

    const diffRows = useMemo(
        () => (selectedLog ? parseDiffEntries(selectedLog.oldValue, selectedLog.newValue) : []),
        [selectedLog]
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="HR, Governance & Settings"
                title="Audit Trail & User Activity Logs"
                count={totalCount}
                subtitle="Inspect precise user-by-user actions, record creations, approvals, field changes, and sign-in history."
                actions={
                    <button
                        type="button"
                        onClick={loadLogs}
                        className="h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                    >
                        <RefreshCw className={`h-4 w-4 text-primary ${loading ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                    </button>
                }
            />

            {/* Filter Bar Focused on User & Timeframe */}
            <div className="orderful-card p-4 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 min-w-[220px] flex-1 sm:flex-initial">
                    <UserCheck className="h-4 w-4 text-primary shrink-0" />
                    <select
                        value={selectedUserId}
                        onChange={(e) => {
                            setSelectedUserId(e.target.value);
                            setPage(1);
                        }}
                        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs sm:text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                        aria-label="Filter by user"
                    >
                        <option value="">All Team Members ({userOptions.length})</option>
                        {userOptions.map((u) => (
                            <option key={u.id} value={u.id}>
                                {u.fullName} {u.email ? `(${u.email})` : ""}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-2 min-w-[190px] flex-1 sm:flex-initial">
                    <Layers className="h-4 w-4 text-primary shrink-0" />
                    <select
                        value={selectedEntity}
                        onChange={(e) => {
                            setSelectedEntity(e.target.value);
                            setPage(1);
                        }}
                        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs sm:text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                        aria-label="Filter by module"
                    >
                        <option value="">All ERP Modules</option>
                        {entityOptions.map((ent) => (
                            <option key={ent.key} value={ent.key}>
                                {ent.label}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-2 min-w-[165px]">
                    <Calendar className="h-4 w-4 text-primary shrink-0" />
                    <select
                        value={datePreset}
                        onChange={(e) => {
                            setDatePreset(e.target.value as any);
                            setPage(1);
                        }}
                        className="h-9 rounded-lg border border-input bg-background px-3 text-xs sm:text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                        aria-label="Date range"
                    >
                        <option value="7d">Last 7 Days</option>
                        <option value="30d">Last 30 Days</option>
                        <option value="6m">Last 6 Months</option>
                        <option value="all">All Time</option>
                        <option value="custom">Custom Dates</option>
                    </select>
                </div>

                {datePreset === "custom" && (
                    <div className="flex items-center gap-2 flex-wrap">
                        <input
                            type="date"
                            value={customStart}
                            onChange={(e) => {
                                setCustomStart(e.target.value);
                                setPage(1);
                            }}
                            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
                        />
                        <span className="text-xs text-muted-foreground">to</span>
                        <input
                            type="date"
                            value={customEnd}
                            onChange={(e) => {
                                setCustomEnd(e.target.value);
                                setPage(1);
                            }}
                            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
                        />
                    </div>
                )}

                {(selectedUserId || selectedEntity || actionTab !== "all" || searchInput) && (
                    <button
                        type="button"
                        onClick={() => {
                            setSelectedUserId("");
                            setSelectedEntity("");
                            setActionTab("all");
                            setSearchInput("");
                            setPage(1);
                        }}
                        className="h-9 px-3 rounded-lg text-xs font-semibold text-primary hover:bg-[#EFF6FF] ml-auto"
                    >
                        Reset Filters
                    </button>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Matching User Events"
                    value={stats.total}
                    subtitle="Filtered user actions"
                    icon={Activity}
                    accentColor="blue"
                />
                <StatCard
                    title="Active Users Logged"
                    value={stats.activeUsers}
                    subtitle="Distinct team members"
                    icon={Users}
                    accentColor="indigo"
                />
                <StatCard
                    title="Records Created"
                    value={stats.created}
                    subtitle="New entries & invitations"
                    icon={FilePlus2}
                    accentColor="emerald"
                />
                <StatCard
                    title="Updates & Removals"
                    value={stats.updated + stats.deleted}
                    subtitle={`${stats.updated} updated · ${stats.deleted} deleted`}
                    icon={Edit3}
                    accentColor="amber"
                />
            </div>

            <DataTable
                data={items}
                columns={columns}
                loading={loading}
                searchValue={searchInput}
                onSearchChange={setSearchInput}
                searchPlaceholder="Search user, quote/invoice #, module, or details... (Press /)"
                statusTabs={statusTabs}
                activeStatusTab={actionTab}
                onStatusTabChange={(k) => {
                    setActionTab(k);
                    setPage(1);
                }}
                exportFilename="user-audit-trail"
                densityStorageKey="fzp_audit_density"
                serverPagination={{
                    page,
                    pageSize,
                    hasNextPage,
                    totalCount,
                    onPageChange: (next) => setPage(next),
                    onPageSizeChange: (nextSize) => {
                        setPageSize(nextSize);
                        setPage(1);
                    },
                }}
                onRowClick={(row) => setSelectedLog(row)}
                emptyTitle="No user activity matches these filters"
                emptyDescription="Try expanding the date range to All Time or selecting All Team Members."
            />

            {/* Inspect Field-by-Field Changes Modal */}
            {selectedLog && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) setSelectedLog(null);
                    }}
                >
                    <div className="bg-card border border-border rounded-xl w-full max-w-2xl max-h-[88vh] flex flex-col elevation-2 overflow-hidden">
                        <div className="px-6 py-4 border-b border-border bg-muted/30 flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Audit Event #{selectedLog.id}
                                </div>
                                <h2 className="text-base font-bold text-foreground">
                                    {selectedLog.details || `${selectedLog.action} ${selectedLog.friendlyEntityName || selectedLog.entityName}`}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedLog(null)}
                                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-secondary/40 border border-border rounded-xl p-4 text-xs">
                                <div>
                                    <span className="font-bold uppercase text-muted-foreground block">Performed By</span>
                                    <span className="text-sm font-bold text-foreground mt-0.5 block">
                                        {selectedLog.changedByName || "Team Member"}
                                    </span>
                                    {selectedLog.changedByEmail && (
                                        <span className="text-muted-foreground">{selectedLog.changedByEmail}</span>
                                    )}
                                </div>
                                <div>
                                    <span className="font-bold uppercase text-muted-foreground block">Module &amp; Action</span>
                                    <span className="text-sm font-bold text-foreground mt-0.5 block">
                                        {selectedLog.friendlyEntityName || selectedLog.entityName}{" "}
                                        {selectedLog.entityId ? `#${selectedLog.entityId}` : ""}
                                    </span>
                                    <span className="text-primary font-semibold">{selectedLog.action}</span>
                                </div>
                                <div>
                                    <span className="font-bold uppercase text-muted-foreground block">Timestamp</span>
                                    <span className="text-sm font-mono font-semibold text-foreground mt-0.5 block">
                                        {selectedLog.date
                                            ? format(new Date(selectedLog.date), "dd MMM yyyy, HH:mm:ss")
                                            : "—"}
                                    </span>
                                </div>
                            </div>

                            {diffRows.length > 0 ? (
                                <div className="border border-border rounded-xl overflow-hidden">
                                    <table className="w-full text-xs sm:text-sm">
                                        <thead className="bg-secondary/60 border-b border-border text-xs font-bold uppercase text-muted-foreground">
                                            <tr>
                                                <th className="px-4 py-2.5 text-left w-1/3">Field</th>
                                                <th className="px-4 py-2.5 text-left w-1/3">Previous Value</th>
                                                <th className="px-4 py-2.5 text-left w-1/3">New Value</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                            {diffRows.map((d) => (
                                                <tr key={d.field} className="hover:bg-muted/20">
                                                    <td className="px-4 py-2.5 font-semibold text-foreground">{d.field}</td>
                                                    <td className="px-4 py-2.5 font-mono text-xs text-rose-700 break-all">
                                                        {d.before}
                                                    </td>
                                                    <td className="px-4 py-2.5 font-mono text-xs text-emerald-700 break-all">
                                                        {d.after}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <div className="text-center text-sm text-muted-foreground py-8 border border-dashed border-border rounded-xl">
                                    No field-level before/after snapshot was needed for this event.
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
