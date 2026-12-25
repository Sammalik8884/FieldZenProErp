import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient as api } from "../../services/apiClient";
import {
    Plus,
    Edit,
    Trash2,
    FileText,
    FileSpreadsheet,
    DownloadCloud,
    Calendar,
    DollarSign,
    Building2,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatCard } from "../../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../../components/ui/DataTable";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";

export function SupplyQuotationList() {
    const navigate = useNavigate();
    const { formatMoney } = useAuth();
    const [quotations, setQuotations] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        fetchQuotations();
        window.scrollTo(0, 0);
    }, []);

    const fetchQuotations = async () => {
        try {
            setLoading(true);
            const res = await api.get("/supplyquotation");
            setQuotations(Array.isArray(res.data) ? res.data : []);
        } catch (error) {
            console.error("Failed to fetch supply quotations", error);
            toast.error("Failed to load supply quotations");
        } finally {
            setLoading(false);
        }
    };

    const downloadPdf = async (id: number, quoteNumber: string) => {
        const toastId = `sq-pdf-${id}`;
        try {
            toast.loading("Generating PDF...", { id: toastId });
            const response = await api.get(`/supplyquotation/${id}/pdf`, { responseType: "blob" });
            const url = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
            const link = document.createElement("a");
            link.href = url;
            const safeName = quoteNumber
                ? quoteNumber.replace(/[/\\]/g, "-").replace(/\s+/g, "_")
                : `SupplyQuotation_${id}`;
            link.setAttribute("download", `${safeName}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            toast.success("PDF downloaded", { id: toastId });
        } catch {
            toast.error("Failed to download PDF", { id: toastId });
        }
    };

    const downloadExcel = async (id: number, quoteNumber: string) => {
        const toastId = `sq-xlsx-${id}`;
        try {
            toast.loading("Generating Excel sheet...", { id: toastId });
            const response = await api.get(`/supplyquotation/${id}/excel`, { responseType: "blob" });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement("a");
            link.href = url;
            const safeName = quoteNumber
                ? quoteNumber.replace(/[/\\]/g, "-").replace(/\s+/g, "_")
                : `SupplyQuotation_${id}`;
            link.setAttribute("download", `${safeName}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            toast.success("Excel sheet downloaded", { id: toastId });
        } catch {
            toast.error("Failed to download Excel sheet", { id: toastId });
        }
    };

    const confirmDeleteQuotation = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await api.delete(`/supplyquotation/${deleteTarget.id}`);
            toast.success("Supply quotation deleted");
            setDeleteTarget(null);
            fetchQuotations();
        } catch (error) {
            console.error("Failed to delete", error);
            toast.error("Failed to delete supply quotation");
        } finally {
            setDeleting(false);
        }
    };

    const now = new Date();
    const thisMonthCount = quotations.filter((q) => {
        if (!q.quoteDate) return false;
        const d = new Date(q.quoteDate);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    const totalPipeline = quotations.reduce((sum, q) => sum + (Number(q.grandTotal) || 0), 0);
    const uniqueClients = new Set(
        quotations.map((q) => (q.headerCompany || q.headerToName || q.quotationFor || "").trim()).filter(Boolean)
    ).size;

    const columns = useMemo<DataTableColumnDef<any>[]>(
        () => [
            {
                id: "quoteNumber",
                header: "Quote Number",
                accessorFn: (row) => row.quoteNumber || "",
                meta: { label: "Quote Number", csvHeader: "Quote Number" },
                cell: ({ row }) => {
                    const q = row.original;
                    return (
                        <div className="flex items-center gap-2 font-semibold text-foreground whitespace-nowrap">
                            <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="font-mono text-xs sm:text-sm">{q.quoteNumber}</span>
                            {q.revisionNumber && q.revisionNumber !== "0" && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]">
                                    Rev {q.revisionNumber}
                                </span>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "client",
                header: "Client & Subject",
                accessorFn: (row) => `${row.headerCompany || ""} ${row.headerToName || ""} ${row.quotationFor || ""}`,
                meta: {
                    label: "Client & Subject",
                    csvHeader: "Quotation For",
                    csvValue: (r) => r.quotationFor || r.headerCompany || "",
                },
                cell: ({ row }) => {
                    const q = row.original;
                    return (
                        <div className="min-w-[200px]">
                            <div className="font-semibold text-foreground">
                                {q.quotationFor || "Material Supply Quotation"}
                            </div>
                            {(q.headerCompany || q.headerToName) && (
                                <div className="text-xs text-muted-foreground truncate mt-0.5">
                                    {[q.headerCompany, q.headerToName, q.headerLocation].filter(Boolean).join(" · ")}
                                </div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "quoteDate",
                header: "Quote Date",
                accessorFn: (row) => row.quoteDate || "",
                meta: {
                    label: "Quote Date",
                    csvHeader: "Date",
                    csvValue: (r) => (r.quoteDate ? new Date(r.quoteDate).toLocaleDateString() : ""),
                },
                cell: ({ row }) => (
                    <span className="text-xs sm:text-sm text-muted-foreground tabular-nums whitespace-nowrap">
                        {row.original.quoteDate
                            ? new Date(row.original.quoteDate).toLocaleDateString(undefined, {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                              })
                            : "—"}
                    </span>
                ),
            },
            {
                id: "grandTotal",
                header: "Amount",
                accessorFn: (row) => Number(row.grandTotal) || 0,
                meta: {
                    align: "right",
                    label: "Amount",
                    csvHeader: "Grand Total",
                    csvValue: (r) => Number(r.grandTotal) || 0,
                },
                cell: ({ row }) => {
                    const val = Number(row.original.grandTotal) || 0;
                    return (
                        <span className="font-bold text-foreground tabular-nums whitespace-nowrap">
                            {val > 0 ? formatMoney(val) : "—"}
                        </span>
                    );
                },
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const q = row.original;
                    return (
                        <div
                            className="flex items-center justify-end gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={() => navigate(`/supply-quotations/edit/${q.id}`)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                title="Edit Quotation"
                            >
                                <Edit className="h-3.5 w-3.5 text-primary" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => downloadPdf(q.id, q.quoteNumber)}
                                className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                                title="Download PDF"
                            >
                                <DownloadCloud className="h-3.5 w-3.5" />
                                <span>PDF</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => downloadExcel(q.id, q.quoteNumber)}
                                className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                                title="Download Excel"
                            >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                <span>Excel</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(q)}
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                title="Delete Quotation"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    );
                },
            },
        ],
        [formatMoney, navigate]
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Estimations & Billing"
                title="Supply Quotations"
                count={quotations.length}
                subtitle="Create multi-column material supply proposals and export branded PDF or Excel rate schedules."
                actions={
                    <button
                        type="button"
                        onClick={() => navigate("/supply-quotations/new")}
                        className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                    >
                        <Plus className="h-4 w-4" />
                        <span>Create Quotation</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Supply Quotes"
                    value={quotations.length}
                    subtitle="All recorded supply bids"
                    icon={FileText}
                    accentColor="blue"
                />
                <StatCard
                    title="Created This Month"
                    value={thisMonthCount}
                    subtitle="Current month activity"
                    icon={Calendar}
                    accentColor="emerald"
                    trend={thisMonthCount > 0 ? "up" : "neutral"}
                    trendLabel="MTD"
                />
                <StatCard
                    title="Quoted Pipeline Value"
                    value={formatMoney(totalPipeline, { compact: true })}
                    subtitle="Combined grand total"
                    icon={DollarSign}
                    accentColor="indigo"
                />
                <StatCard
                    title="Clients Quoted"
                    value={uniqueClients}
                    subtitle="Distinct recipient accounts"
                    icon={Building2}
                    accentColor="amber"
                />
            </div>

            <DataTable
                data={quotations}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search quote #, client, or subject... (Press /)"
                exportFilename="supply-quotations"
                densityStorageKey="fzp_supply_quotes_density"
                defaultPageSize={10}
                emptyTitle="No supply quotations yet"
                emptyDescription="Create your first multi-column supply quotation to generate branded PDF and Excel proposals."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => navigate("/supply-quotations/new")}
                        className="h-9 px-4 btn-vermillion text-xs inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create Quotation</span>
                    </button>
                }
            />

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Supply Quotation"
                description={
                    deleteTarget
                        ? `Are you sure you want to delete ${deleteTarget.quoteNumber}? This action cannot be undone.`
                        : ""
                }
                confirmLabel="Delete Quotation"
                variant="destructive"
                loading={deleting}
                onConfirm={confirmDeleteQuotation}
                onCancel={() => setDeleteTarget(null)}
            />
        </div>
    );
}
