import React, { useEffect, useMemo, useState } from "react";
import { procurementFlowService } from "../../services/procurementFlowService";
import { ProcurementRequestDto } from "../../types/procurementFlow";
import { format } from "date-fns";
import {
    CheckCircle2,
    XCircle,
    Eye,
    ShieldAlert,
    Package,
    Users,
    ArrowLeft,
    X,
    Loader2,
    ClipboardCheck,
} from "lucide-react";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatCard } from "../../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../../components/ui/DataTable";

const PendingApprovalsPage: React.FC = () => {
    const [procurements, setProcurements] = useState<ProcurementRequestDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedRequest, setSelectedRequest] = useState<ProcurementRequestDto | null>(null);
    const [remarks, setRemarks] = useState("");
    const [submittingAction, setSubmittingAction] = useState<"approve" | "reject" | null>(null);
    const navigate = useNavigate();

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        try {
            setLoading(true);
            const data = await procurementFlowService.getPendingPd();
            setProcurements(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error("Failed to load pending approvals", error);
            toast.error("Failed to load pending procurement approvals");
        } finally {
            setLoading(false);
        }
    };

    const handleAction = async (isApproved: boolean) => {
        if (!selectedRequest) return;
        if (!isApproved && !remarks.trim()) {
            toast.error("Please add a short remark explaining why this request is being rejected.");
            return;
        }
        setSubmittingAction(isApproved ? "approve" : "reject");
        try {
            await procurementFlowService.pdReview(selectedRequest.id, { isApproved, remarks });
            toast.success(`Request ${isApproved ? "approved" : "rejected"} successfully`);
            setSelectedRequest(null);
            setRemarks("");
            loadData();
        } catch (error) {
            console.error("Failed to submit review", error);
            toast.error("Failed to submit review");
        } finally {
            setSubmittingAction(null);
        }
    };

    const totalItemsCount = procurements.reduce((sum, p) => sum + (p.items?.length || 0), 0);
    const uniqueSupervisors = new Set(procurements.map((p) => p.supervisorEmail || p.supervisorName).filter(Boolean)).size;

    const columns = useMemo<DataTableColumnDef<ProcurementRequestDto>[]>(
        () => [
            {
                id: "procurementNumber",
                header: "Requisition #",
                accessorFn: (row) => row.procurementNumber || "",
                meta: { label: "Requisition #", csvHeader: "Procurement Number" },
                cell: ({ row }) => (
                    <div className="flex items-center gap-2 font-semibold text-foreground whitespace-nowrap">
                        <span className="font-mono text-xs sm:text-sm">{row.original.procurementNumber}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                            Awaiting PD
                        </span>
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
                id: "supervisor",
                header: "Submitted By",
                accessorFn: (row) => `${row.supervisorName || ""} ${row.supervisorEmail || ""}`,
                meta: {
                    label: "Submitted By",
                    csvHeader: "Supervisor",
                    csvValue: (r) => r.supervisorName || "",
                },
                cell: ({ row }) => (
                    <div className="min-w-[160px]">
                        <div className="font-semibold text-foreground">{row.original.supervisorName || "—"}</div>
                        {row.original.supervisorEmail && (
                            <div className="text-xs text-muted-foreground truncate">{row.original.supervisorEmail}</div>
                        )}
                    </div>
                ),
            },
            {
                id: "items",
                header: "Items Requested",
                accessorFn: (row) => (row.items || []).map((i) => `${i.itemName} (${i.quantity})`).join(", "),
                meta: {
                    label: "Items Requested",
                    csvHeader: "Items Count",
                    csvValue: (r) => r.items?.length || 0,
                },
                cell: ({ row }) => {
                    const list = row.original.items || [];
                    const preview = list
                        .slice(0, 2)
                        .map((i) => `${i.itemName} (×${i.quantity})`)
                        .join(", ");
                    return (
                        <div className="min-w-[180px]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]">
                                {list.length} {list.length === 1 ? "line item" : "line items"}
                            </span>
                            {preview && (
                                <div className="text-xs text-muted-foreground truncate max-w-[280px] mt-0.5" title={preview}>
                                    {preview}
                                    {list.length > 2 ? ` +${list.length - 2} more` : ""}
                                </div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => navigate(`/procurement-flow/${p.id}`)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                                <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                                <span>View</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setRemarks("");
                                    setSelectedRequest(p);
                                }}
                                className="h-8 px-3 btn-vermillion text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                                <ClipboardCheck className="h-3.5 w-3.5" />
                                <span>Review &amp; Decide</span>
                            </button>
                        </div>
                    );
                },
            },
        ],
        [navigate]
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Procurement & Requisitions"
                title="Procurement Pending Approvals"
                count={procurements.length}
                subtitle="Review and sign off on site material requisitions submitted by supervisors before vendor sourcing begins."
                actions={
                    <button
                        type="button"
                        onClick={() => navigate("/procurement-flow/dashboard")}
                        className="h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        <span>All Requisitions</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <StatCard
                    title="Pending Sign-Off"
                    value={procurements.length}
                    subtitle="Requisitions awaiting PD decision"
                    icon={ShieldAlert}
                    accentColor="amber"
                    trend={procurements.length > 0 ? "neutral" : "up"}
                    trendLabel={procurements.length > 0 ? "Action needed" : "Queue clear"}
                />
                <StatCard
                    title="Total Items Requested"
                    value={totalItemsCount}
                    subtitle="Combined material line items"
                    icon={Package}
                    accentColor="blue"
                />
                <StatCard
                    title="Requesting Supervisors"
                    value={uniqueSupervisors}
                    subtitle="Active site leads in queue"
                    icon={Users}
                    accentColor="indigo"
                />
            </div>

            <DataTable
                data={procurements}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search PR #, supervisor, or requested item... (Press /)"
                exportFilename="procurement-pending-approvals"
                densityStorageKey="fzp_proc_pending_density"
                defaultPageSize={10}
                onRowClick={(row) => {
                    setRemarks("");
                    setSelectedRequest(row);
                }}
                emptyTitle="No pending procurement approvals"
                emptyDescription="Every supervisor material requisition has already been reviewed."
            />

            {selectedRequest && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !submittingAction) setSelectedRequest(null);
                    }}
                >
                    <div className="bg-card border border-border w-full max-w-2xl rounded-xl elevation-2 flex flex-col max-h-[90vh] overflow-hidden">
                        <div className="px-6 py-4 border-b border-border bg-muted/30 flex justify-between items-center">
                            <div>
                                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Project Director Sign-Off
                                </div>
                                <h2 className="text-lg font-bold text-foreground">
                                    Review Requisition {selectedRequest.procurementNumber}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedRequest(null)}
                                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-secondary/40 border border-border rounded-xl p-4 text-sm">
                                <div>
                                    <span className="text-xs font-semibold text-muted-foreground block">Submitted By</span>
                                    <span className="font-bold text-foreground">{selectedRequest.supervisorName}</span>
                                    {selectedRequest.supervisorEmail && (
                                        <span className="text-xs text-muted-foreground block">{selectedRequest.supervisorEmail}</span>
                                    )}
                                </div>
                                <div>
                                    <span className="text-xs font-semibold text-muted-foreground block">Submitted On</span>
                                    <span className="font-semibold text-foreground">
                                        {format(new Date(selectedRequest.createdAt), "dd MMM yyyy, hh:mm a")}
                                    </span>
                                </div>
                            </div>

                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
                                    Requested Material Line Items ({selectedRequest.items.length})
                                </h3>
                                <div className="border border-border rounded-xl overflow-hidden">
                                    <table className="w-full text-sm">
                                        <thead className="bg-secondary/60 text-xs font-bold uppercase text-muted-foreground border-b border-border">
                                            <tr>
                                                <th className="px-4 py-2.5 text-left">Item Description</th>
                                                <th className="px-4 py-2.5 text-center w-24">Qty</th>
                                                <th className="px-4 py-2.5 text-left">Site Purpose / Reason</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                            {selectedRequest.items.map((item) => (
                                                <tr key={item.id} className="hover:bg-muted/20">
                                                    <td className="px-4 py-2.5 font-semibold text-foreground">{item.itemName}</td>
                                                    <td className="px-4 py-2.5 text-center font-mono font-bold text-primary">
                                                        {item.quantity}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-muted-foreground">{item.reason || "—"}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
                                    Approval Notes / Rejection Reason
                                </label>
                                <textarea
                                    rows={3}
                                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary"
                                    value={remarks}
                                    onChange={(e) => setRemarks(e.target.value)}
                                    placeholder="Add optional approval instructions, or state reason if rejecting..."
                                />
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-border flex justify-end gap-2.5 bg-muted/30">
                            <button
                                type="button"
                                onClick={() => setSelectedRequest(null)}
                                disabled={Boolean(submittingAction)}
                                className="h-9 px-4 text-xs font-semibold border border-border bg-card hover:bg-secondary rounded-lg transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => handleAction(false)}
                                disabled={Boolean(submittingAction)}
                                className="h-9 px-4 text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                            >
                                {submittingAction === "reject" ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                )}
                                <span>Reject Request</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleAction(true)}
                                disabled={Boolean(submittingAction)}
                                className="h-9 px-5 text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                            >
                                {submittingAction === "approve" ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                <span>Approve for Sourcing</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PendingApprovalsPage;
