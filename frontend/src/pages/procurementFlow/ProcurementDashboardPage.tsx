import React, { useEffect, useMemo, useState } from "react";
import { procurementFlowService } from "../../services/procurementFlowService";
import { ProcurementRequestDto } from "../../types/procurementFlow";
import { format } from "date-fns";
import { useNavigate } from "react-router-dom";
import {
    Plus,
    Eye,
    ClipboardList,
    Clock,
    CheckCircle2,
    ShoppingBag,
    ShieldCheck,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatCard } from "../../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../../components/ui/DataTable";

export function formatProcurementStatus(raw?: string): { label: string; classes: string; group: "pending" | "progress" | "completed" | "rejected" } {
    const s = (raw || "").trim();
    const norm = s.toLowerCase();
    if (norm === "pendingpdapproval") {
        return {
            label: "Pending PD Approval",
            classes: "bg-amber-50 text-amber-800 border-amber-200",
            group: "pending",
        };
    }
    if (norm === "pendingregionalhead" || norm === "pendingregionalheadapproval") {
        return {
            label: "Pending Regional Approval",
            classes: "bg-amber-50 text-amber-800 border-amber-200",
            group: "pending",
        };
    }
    if (norm === "approvedbypd" || norm === "approved") {
        return {
            label: "Approved by PD",
            classes: "bg-blue-50 text-blue-800 border-blue-200",
            group: "progress",
        };
    }
    if (norm === "assignedtoexecutive" || norm === "assigned") {
        return {
            label: "Assigned for Sourcing",
            classes: "bg-sky-50 text-sky-800 border-sky-200",
            group: "progress",
        };
    }
    if (norm === "quotessubmitted") {
        return {
            label: "Quotes Submitted",
            classes: "bg-indigo-50 text-indigo-800 border-indigo-200",
            group: "progress",
        };
    }
    if (norm === "arfcreated") {
        return {
            label: "ARF Created",
            classes: "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]",
            group: "progress",
        };
    }
    if (norm === "completed") {
        return {
            label: "Completed",
            classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
            group: "completed",
        };
    }
    if (norm.includes("reject")) {
        return {
            label: s.replace(/([a-z])([A-Z])/g, "$1 $2"),
            classes: "bg-rose-50 text-rose-800 border-rose-200",
            group: "rejected",
        };
    }
    return {
        label: s ? s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/PD/g, "PD").replace(/ARF/g, "ARF") : "Submitted",
        classes: "bg-secondary text-foreground border-border",
        group: "progress",
    };
}

const ProcurementDashboardPage: React.FC = () => {
    const [procurements, setProcurements] = useState<ProcurementRequestDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<"all" | "pending" | "progress" | "completed">("all");
    const navigate = useNavigate();
    const { hasRole } = useAuth();

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        try {
            setLoading(true);
            const data = await procurementFlowService.getAll();
            setProcurements(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error("Failed to load procurements", error);
            toast.error("Failed to load procurement requisitions");
        } finally {
            setLoading(false);
        }
    };

    const pendingList = procurements.filter((p) => formatProcurementStatus(p.status).group === "pending");
    const inProgressList = procurements.filter((p) => formatProcurementStatus(p.status).group === "progress");
    const completedList = procurements.filter((p) => formatProcurementStatus(p.status).group === "completed");

    const filteredRows = useMemo(() => {
        if (activeTab === "pending") return pendingList;
        if (activeTab === "progress") return inProgressList;
        if (activeTab === "completed") return completedList;
        return procurements;
    }, [procurements, activeTab, pendingList, inProgressList, completedList]);

    const statusTabs = useMemo(
        () => [
            { key: "all", label: "All Requisitions", count: procurements.length },
            { key: "pending", label: "Pending Approval", count: pendingList.length },
            { key: "progress", label: "Sourcing & ARF", count: inProgressList.length },
            { key: "completed", label: "Completed", count: completedList.length },
        ],
        [procurements.length, pendingList.length, inProgressList.length, completedList.length]
    );

    const columns = useMemo<DataTableColumnDef<ProcurementRequestDto>[]>(
        () => [
            {
                id: "procurementNumber",
                header: "Requisition #",
                accessorFn: (row) => row.procurementNumber || "",
                meta: { label: "Requisition #", csvHeader: "Procurement Number" },
                cell: ({ row }) => (
                    <div className="flex items-center gap-2 font-semibold text-foreground whitespace-nowrap">
                        <ClipboardList className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="font-mono text-xs sm:text-sm">{row.original.procurementNumber}</span>
                    </div>
                ),
            },
            {
                id: "createdAt",
                header: "Submitted Date",
                accessorFn: (row) => row.createdAt || "",
                meta: {
                    label: "Submitted Date",
                    csvHeader: "Date",
                    csvValue: (r) => (r.createdAt ? format(new Date(r.createdAt), "dd MMM yyyy") : ""),
                },
                cell: ({ row }) => (
                    <span className="text-xs sm:text-sm text-muted-foreground tabular-nums whitespace-nowrap">
                        {row.original.createdAt ? format(new Date(row.original.createdAt), "dd MMM yyyy") : "—"}
                    </span>
                ),
            },
            {
                id: "status",
                header: "Stage",
                accessorFn: (row) => formatProcurementStatus(row.status).label,
                meta: { label: "Stage", csvHeader: "Status" },
                cell: ({ row }) => {
                    const st = formatProcurementStatus(row.original.status);
                    return (
                        <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${st.classes}`}
                        >
                            {st.label}
                        </span>
                    );
                },
            },
            {
                id: "items",
                header: "Requested Items",
                accessorFn: (row) => (row.items || []).map((i) => i.itemName).join(", "),
                meta: {
                    label: "Requested Items",
                    csvHeader: "Items Count",
                    csvValue: (r) => r.items?.length || 0,
                },
                cell: ({ row }) => {
                    const list = row.original.items || [];
                    const preview = list
                        .slice(0, 2)
                        .map((i) => i.itemName)
                        .filter(Boolean)
                        .join(", ");
                    return (
                        <div className="min-w-[160px]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-secondary text-foreground border border-border">
                                {list.length} {list.length === 1 ? "item" : "items"}
                            </span>
                            {preview && (
                                <div className="text-xs text-muted-foreground truncate max-w-[240px] mt-0.5" title={preview}>
                                    {preview}
                                    {list.length > 2 ? ` +${list.length - 2} more` : ""}
                                </div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "supervisorName",
                header: "Initiated By",
                accessorFn: (row) => `${row.supervisorName || ""} ${row.supervisorEmail || ""}`,
                meta: {
                    label: "Initiated By",
                    csvHeader: "Supervisor",
                    csvValue: (r) => r.supervisorName || "",
                },
                cell: ({ row }) => (
                    <div className="min-w-[150px]">
                        <div className="font-semibold text-foreground">{row.original.supervisorName || "—"}</div>
                        {row.original.supervisorEmail && (
                            <div className="text-xs text-muted-foreground truncate">{row.original.supervisorEmail}</div>
                        )}
                    </div>
                ),
            },
            {
                id: "handler",
                header: "Assigned Handler",
                accessorFn: (row) => row.assignedExecutiveEmail || row.pdEmail || row.supervisorName || "",
                meta: { label: "Assigned Handler", csvHeader: "Handler" },
                cell: ({ row }) => {
                    const p = row.original;
                    const handler = p.assignedExecutiveEmail || p.pdEmail || p.supervisorName || "—";
                    return <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">{handler}</span>;
                },
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => (
                    <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => navigate(`/procurement-flow/${row.original.id}`)}
                            className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                            <Eye className="h-3.5 w-3.5 text-primary" />
                            <span>View Details</span>
                        </button>
                    </div>
                ),
            },
        ],
        [navigate]
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Procurement & Requisitions"
                title="Procurement Dashboard"
                count={procurements.length}
                subtitle="Track material requisitions from site initiation through director approval, vendor quotes, ARF funding, and delivery."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {hasRole(["CEO", "Project Director"]) && pendingList.length > 0 && (
                            <button
                                type="button"
                                onClick={() => navigate("/procurement-flow/pending-approvals")}
                                className="h-10 px-3.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                            >
                                <ShieldCheck className="h-4 w-4" />
                                <span>Review Pending ({pendingList.length})</span>
                            </button>
                        )}
                        {hasRole(["Site Supervisor"]) && (
                            <button
                                type="button"
                                onClick={() => navigate("/procurement-flow/create")}
                                className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                            >
                                <Plus className="h-4 w-4" />
                                <span>Initiate Request</span>
                            </button>
                        )}
                    </div>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Requisitions"
                    value={procurements.length}
                    subtitle="All site material requests"
                    icon={ClipboardList}
                    accentColor="blue"
                />
                <StatCard
                    title="Pending Approval"
                    value={pendingList.length}
                    subtitle="Awaiting Regional / PD review"
                    icon={Clock}
                    accentColor="amber"
                    href={hasRole(["CEO", "Project Director"]) ? "/procurement-flow/pending-approvals" : undefined}
                    trend={pendingList.length > 0 ? "neutral" : "up"}
                    trendLabel={pendingList.length > 0 ? "Needs review" : "All clear"}
                />
                <StatCard
                    title="Sourcing & ARF Stage"
                    value={inProgressList.length}
                    subtitle="Vendor quotes or ARF funding"
                    icon={ShoppingBag}
                    accentColor="indigo"
                />
                <StatCard
                    title="Completed Deliveries"
                    value={completedList.length}
                    subtitle="Fulfilled & closed requisitions"
                    icon={CheckCircle2}
                    accentColor="emerald"
                />
            </div>

            <DataTable
                data={filteredRows}
                columns={columns}
                loading={loading}
                statusTabs={statusTabs}
                activeStatusTab={activeTab}
                onStatusTabChange={(k) => setActiveTab(k as any)}
                searchPlaceholder="Search PR #, supervisor, item, or status... (Press /)"
                exportFilename="procurement-requisitions"
                densityStorageKey="fzp_procurement_dash_density"
                defaultPageSize={10}
                onRowClick={(row) => navigate(`/procurement-flow/${row.id}`)}
                emptyTitle="No procurement requisitions found"
                emptyDescription="Site material requisitions will appear here once initiated by supervisors."
            />
        </div>
    );
};

export default ProcurementDashboardPage;
