import { useState, useEffect, useMemo } from "react";
import { User, Calendar, Eye, X } from "lucide-react";
import { activityService, ActivityDto, ActivityStatsDto } from "../services/activityService";
import { authService } from "../services/authService";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { format, startOfWeek, startOfMonth, startOfYear } from "date-fns";
import { toast } from "react-hot-toast";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";

interface UserOption {
    id: string;
    fullName: string;
}

const CHART_COLORS = ["#1E3A8A", "#15803D", "#F97316", "#2563EB", "#D97706", "#475569"];

export const ActivityMonitoringPage = () => {
    const [activities, setActivities] = useState<ActivityDto[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [stats, setStats] = useState<ActivityStatsDto | null>(null);
    const [users, setUsers] = useState<UserOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [inspectItem, setInspectItem] = useState<ActivityDto | null>(null);

    // Filters (default to This Month so rich real activity renders immediately)
    const [selectedUserId, setSelectedUserId] = useState<string>("");
    const [period, setPeriod] = useState<string>("month");
    const [startDate, setStartDate] = useState<string>(format(startOfMonth(new Date()), "yyyy-MM-dd"));
    const [endDate, setEndDate] = useState<string>(format(new Date(), "yyyy-MM-dd"));

    useEffect(() => {
        authService
            .getUsers()
            .then((d) => setUsers(Array.isArray(d) ? d : []))
            .catch(() => undefined);
    }, []);

    useEffect(() => {
        if (startDate && endDate) {
            loadData();
        }
    }, [selectedUserId, startDate, endDate, page, pageSize]);

    const loadData = async () => {
        setLoading(true);
        try {
            const [dataRes, statsRes] = await Promise.all([
                activityService.getActivities(selectedUserId, startDate, endDate, page, pageSize),
                activityService.getActivityStats(selectedUserId, startDate, endDate),
            ]);
            setActivities(Array.isArray(dataRes.data) ? dataRes.data : []);
            setTotalCount(dataRes.totalCount || 0);
            setStats(statsRes);
        } catch {
            toast.error("Failed to load activity logs");
        } finally {
            setLoading(false);
        }
    };

    const handlePeriodChange = (val: string) => {
        setPeriod(val);
        setPage(1);
        const today = new Date();
        let start = today;
        const end = today;

        if (val === "week") start = startOfWeek(today);
        else if (val === "month") start = startOfMonth(today);
        else if (val === "year") start = startOfYear(today);
        else if (val === "custom") return;

        setStartDate(format(start, "yyyy-MM-dd"));
        setEndDate(format(end, "yyyy-MM-dd"));
    };

    const barData = useMemo(() => {
        if (!stats?.activitiesByDate) return [];
        return Object.keys(stats.activitiesByDate).map((date) => ({
            date,
            count: stats.activitiesByDate[date],
        }));
    }, [stats]);

    const pieData = useMemo(() => {
        if (!stats?.activitiesByAction) return [];
        return Object.keys(stats.activitiesByAction).map((action) => ({
            name: action,
            value: stats.activitiesByAction[action],
        }));
    }, [stats]);

    const columns = useMemo<DataTableColumnDef<ActivityDto>[]>(
        () => [
            {
                id: "userName",
                header: "User",
                accessorFn: (row) => row.userName || "",
                meta: { label: "User", csvHeader: "User" },
                cell: ({ row }) => (
                    <div className="flex items-center gap-2.5 whitespace-nowrap">
                        <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center text-[#1E3A8A] text-xs font-extrabold">
                            {(row.original.userName || "U").charAt(0).toUpperCase()}
                        </div>
                        <span className="font-semibold text-foreground">{row.original.userName}</span>
                    </div>
                ),
            },
            {
                id: "action",
                header: "Action",
                accessorFn: (row) => row.action || "",
                meta: { label: "Action", csvHeader: "Action" },
                cell: ({ row }) => {
                    const a = (row.original.action || "").toLowerCase();
                    const cls =
                        a.includes("add") || a.includes("create")
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : a.includes("del")
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-amber-50 text-amber-800 border-amber-200";
                    return (
                        <span className={`px-2.5 py-0.5 rounded-md text-xs font-bold border whitespace-nowrap ${cls}`}>
                            {row.original.action}
                        </span>
                    );
                },
            },
            {
                id: "entityName",
                header: "Module / Record",
                accessorFn: (row) => `${row.entityName || ""} ${row.details || ""}`,
                meta: { label: "Module / Record", csvHeader: "Entity" },
                cell: ({ row }) => (
                    <div>
                        <div className="font-semibold text-foreground">
                            {row.original.entityName}{" "}
                            {row.original.entityId ? (
                                <span className="font-mono text-xs text-primary">#{row.original.entityId}</span>
                            ) : null}
                        </div>
                        {row.original.details && (
                            <div className="text-xs text-muted-foreground truncate max-w-[340px]">
                                {row.original.details}
                            </div>
                        )}
                    </div>
                ),
            },
            {
                id: "timestamp",
                header: "Timestamp",
                accessorFn: (row) => row.timestamp || "",
                meta: { label: "Timestamp", csvHeader: "Time" },
                cell: ({ row }) => (
                    <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
                        {format(new Date(row.original.timestamp), "dd MMM yyyy, HH:mm:ss")}
                    </span>
                ),
            },
            {
                id: "changes",
                header: "Details",
                enableSorting: false,
                meta: { align: "right", label: "Details", hideFromCsv: true },
                cell: ({ row }) => (
                    <div className="flex justify-end">
                        <button
                            type="button"
                            disabled={!row.original.oldValue && !row.original.newValue && !row.original.details}
                            onClick={() => setInspectItem(row.original)}
                            className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                        >
                            <Eye className="h-3.5 w-3.5 text-primary" />
                            <span>View</span>
                        </button>
                    </div>
                ),
            },
        ],
        []
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Overview"
                title="Activity Monitoring"
                count={totalCount}
                subtitle="Track live user activity volume and detailed operational events across your organization."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-2 h-10 px-3 rounded-lg bg-card border border-input">
                            <User className="h-4 w-4 text-primary shrink-0" />
                            <select
                                className="bg-transparent text-xs sm:text-sm font-semibold focus:outline-none"
                                value={selectedUserId}
                                onChange={(e) => {
                                    setSelectedUserId(e.target.value);
                                    setPage(1);
                                }}
                            >
                                <option value="">All Team Members</option>
                                {users.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.fullName}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="flex items-center gap-2 h-10 px-3 rounded-lg bg-card border border-input">
                            <Calendar className="h-4 w-4 text-primary shrink-0" />
                            <select
                                className="bg-transparent text-xs sm:text-sm font-semibold focus:outline-none"
                                value={period}
                                onChange={(e) => handlePeriodChange(e.target.value)}
                            >
                                <option value="today">Today</option>
                                <option value="week">This Week</option>
                                <option value="month">This Month</option>
                                <option value="year">This Year</option>
                                <option value="custom">Custom Dates</option>
                            </select>
                        </div>

                        {period === "custom" && (
                            <div className="flex items-center gap-2">
                                <input
                                    type="date"
                                    className="h-10 rounded-lg border border-input bg-card px-2.5 text-xs font-medium"
                                    value={startDate}
                                    onChange={(e) => {
                                        setStartDate(e.target.value);
                                        setPage(1);
                                    }}
                                />
                                <span className="text-xs text-muted-foreground">to</span>
                                <input
                                    type="date"
                                    className="h-10 rounded-lg border border-input bg-card px-2.5 text-xs font-medium"
                                    value={endDate}
                                    onChange={(e) => {
                                        setEndDate(e.target.value);
                                        setPage(1);
                                    }}
                                />
                            </div>
                        )}
                    </div>
                }
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="md:col-span-2 orderful-card p-5">
                    <h3 className="text-xs font-bold text-muted-foreground mb-4 uppercase tracking-wider">
                        Daily Activity Volume
                    </h3>
                    <div className="h-60">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={barData}>
                                <XAxis dataKey="date" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                                <Tooltip
                                    cursor={{ fill: "rgba(30,58,138,0.06)" }}
                                    contentStyle={{
                                        borderRadius: "10px",
                                        border: "1px solid #CBD5E1",
                                        backgroundColor: "#FFFFFF",
                                    }}
                                />
                                <Bar dataKey="count" fill="#1E3A8A" radius={[6, 6, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="orderful-card p-5">
                    <h3 className="text-xs font-bold text-muted-foreground mb-4 uppercase tracking-wider">
                        Actions Breakdown
                    </h3>
                    <div className="h-60 flex flex-col items-center justify-center relative">
                        {pieData.length > 0 ? (
                            <>
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={pieData}
                                            innerRadius={56}
                                            outerRadius={78}
                                            paddingAngle={4}
                                            dataKey="value"
                                        >
                                            {pieData.map((_, index) => (
                                                <Cell
                                                    key={`cell-${index}`}
                                                    fill={CHART_COLORS[index % CHART_COLORS.length]}
                                                />
                                            ))}
                                        </Pie>
                                        <Tooltip />
                                    </PieChart>
                                </ResponsiveContainer>
                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                    <span className="text-2xl font-extrabold text-foreground">
                                        {stats?.totalActivities || 0}
                                    </span>
                                    <span className="text-[11px] font-bold text-muted-foreground uppercase">Events</span>
                                </div>
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">No activities in selected range.</p>
                        )}
                    </div>
                </div>
            </div>

            <DataTable
                data={activities}
                columns={columns}
                loading={loading}
                searchPlaceholder="Filter current page events... (Press /)"
                exportFilename="activity-monitoring"
                serverPagination={{
                    page,
                    pageSize,
                    hasNextPage: page * pageSize < totalCount,
                    totalCount,
                    onPageChange: setPage,
                    onPageSizeChange: (s) => {
                        setPageSize(s);
                        setPage(1);
                    },
                }}
            />

            {inspectItem && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) setInspectItem(null);
                    }}
                >
                    <div className="bg-card border border-border rounded-xl w-full max-w-lg p-6 space-y-4 elevation-2">
                        <div className="flex items-center justify-between border-b border-border pb-3">
                            <h3 className="text-base font-bold text-foreground">
                                {inspectItem.userName} · {inspectItem.action} {inspectItem.entityName}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setInspectItem(null)}
                                className="p-1 rounded-lg hover:bg-secondary"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        {inspectItem.details && (
                            <p className="text-sm font-medium text-foreground">{inspectItem.details}</p>
                        )}
                        <div className="grid grid-cols-1 gap-3 text-xs font-mono">
                            {inspectItem.oldValue && (
                                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 break-all max-h-40 overflow-y-auto">
                                    <strong className="block mb-1 font-sans">Previous:</strong>
                                    {inspectItem.oldValue}
                                </div>
                            )}
                            {inspectItem.newValue && (
                                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 break-all max-h-40 overflow-y-auto">
                                    <strong className="block mb-1 font-sans">Updated:</strong>
                                    {inspectItem.newValue}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
