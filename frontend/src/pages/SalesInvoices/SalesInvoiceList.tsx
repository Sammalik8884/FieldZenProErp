import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient as api } from "../../services/apiClient";
import {
    Plus,
    Edit,
    Trash2,
    Receipt,
    DownloadCloud,
    DollarSign,
    FileCheck2,
    Briefcase,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatCard } from "../../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../../components/ui/DataTable";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";

export function SalesInvoiceList() {
    const navigate = useNavigate();
    const { formatMoney } = useAuth();
    const [invoices, setInvoices] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTypeTab, setActiveTypeTab] = useState<string>("all");
    const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        fetchInvoices();
        window.scrollTo(0, 0);
    }, []);

    const fetchInvoices = async () => {
        try {
            setLoading(true);
            const res = await api.get("/salesinvoice");
            setInvoices(Array.isArray(res.data) ? res.data : []);
        } catch (error) {
            console.error("Failed to fetch sales invoices", error);
            toast.error("Failed to load sales invoices");
        } finally {
            setLoading(false);
        }
    };

    const downloadPdf = async (id: number, invoiceNumber: string) => {
        const toastId = `sinv-pdf-${id}`;
        try {
            toast.loading("Generating invoice PDF...", { id: toastId });
            const response = await api.get(`/salesinvoice/${id}/pdf`, { responseType: "blob" });
            const url = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
            const link = document.createElement("a");
            link.href = url;
            const safeName = invoiceNumber
                ? invoiceNumber.replace(/[/\\]/g, "-").replace(/\s+/g, "_")
                : `SalesInvoice_${id}`;
            link.setAttribute("download", `${safeName}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            toast.success("Invoice PDF downloaded", { id: toastId });
        } catch (error) {
            console.error("Failed to download PDF", error);
            toast.error("Failed to download invoice PDF", { id: toastId });
        }
    };

    const confirmDeleteInvoice = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await api.delete(`/salesinvoice/${deleteTarget.id}`);
            toast.success("Sales invoice deleted");
            setDeleteTarget(null);
            fetchInvoices();
        } catch (error) {
            console.error("Failed to delete", error);
            toast.error("Failed to delete sales invoice");
        } finally {
            setDeleting(false);
        }
    };

    const salesTaxInvoices = invoices.filter((i) => (i.invoiceType || "Sales Tax Invoice") !== "Service Tax Invoice");
    const serviceTaxInvoices = invoices.filter((i) => i.invoiceType === "Service Tax Invoice");
    const totalBilled = invoices.reduce((sum, i) => sum + (Number(i.grandTotal) || 0), 0);

    const filteredInvoices = useMemo(() => {
        if (activeTypeTab === "sales") return salesTaxInvoices;
        if (activeTypeTab === "service") return serviceTaxInvoices;
        return invoices;
    }, [invoices, activeTypeTab, salesTaxInvoices, serviceTaxInvoices]);

    const statusTabs = useMemo(
        () => [
            { key: "all", label: "All Invoices", count: invoices.length },
            { key: "sales", label: "Sales Tax", count: salesTaxInvoices.length },
            { key: "service", label: "Service Tax", count: serviceTaxInvoices.length },
        ],
        [invoices.length, salesTaxInvoices.length, serviceTaxInvoices.length]
    );

    const columns = useMemo<DataTableColumnDef<any>[]>(
        () => [
            {
                id: "invoiceNumber",
                header: "Invoice #",
                accessorFn: (row) => row.invoiceNumber || "",
                meta: { label: "Invoice #", csvHeader: "Invoice Number" },
                cell: ({ row }) => (
                    <div className="flex items-center gap-2 font-semibold text-foreground whitespace-nowrap">
                        <Receipt className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="font-mono text-xs sm:text-sm">{row.original.invoiceNumber || `#${row.original.id}`}</span>
                    </div>
                ),
            },
            {
                id: "customerName",
                header: "Customer & Project",
                accessorFn: (row) => `${row.customerName || ""} ${row.projectName || ""} ${row.siteName || ""}`,
                meta: {
                    label: "Customer & Project",
                    csvHeader: "Customer",
                    csvValue: (r) => r.customerName || "",
                },
                cell: ({ row }) => {
                    const inv = row.original;
                    return (
                        <div className="min-w-[180px]">
                            <div className="font-semibold text-foreground">{inv.customerName || "—"}</div>
                            {(inv.projectName || inv.siteName) && (
                                <div className="text-xs text-muted-foreground truncate mt-0.5">
                                    {[inv.projectName, inv.siteName].filter(Boolean).join(" · ")}
                                </div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "invoiceType",
                header: "Tax Type",
                accessorFn: (row) => row.invoiceType || "Sales Tax Invoice",
                meta: { label: "Tax Type", csvHeader: "Invoice Type" },
                cell: ({ row }) => {
                    const isService = row.original.invoiceType === "Service Tax Invoice";
                    return (
                        <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
                                isService
                                    ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                    : "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]"
                            }`}
                        >
                            {row.original.invoiceType || "Sales Tax Invoice"}
                        </span>
                    );
                },
            },
            {
                id: "invoiceDate",
                header: "Date",
                accessorFn: (row) => row.invoiceDate || "",
                meta: {
                    label: "Date",
                    csvHeader: "Date",
                    csvValue: (r) => (r.invoiceDate ? new Date(r.invoiceDate).toLocaleDateString() : ""),
                },
                cell: ({ row }) => (
                    <span className="text-xs sm:text-sm text-muted-foreground tabular-nums whitespace-nowrap">
                        {row.original.invoiceDate
                            ? new Date(row.original.invoiceDate).toLocaleDateString(undefined, {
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
                header: "Grand Total",
                accessorFn: (row) => Number(row.grandTotal) || 0,
                meta: {
                    align: "right",
                    label: "Grand Total",
                    csvHeader: "Grand Total",
                    csvValue: (r) => Number(r.grandTotal) || 0,
                },
                cell: ({ row }) => (
                    <span className="font-bold text-foreground tabular-nums whitespace-nowrap">
                        {formatMoney(Number(row.original.grandTotal) || 0)}
                    </span>
                ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const inv = row.original;
                    return (
                        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => navigate(`/sales-invoices/edit/${inv.id}`)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                title="Edit Invoice"
                            >
                                <Edit className="h-3.5 w-3.5 text-primary" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => downloadPdf(inv.id, inv.invoiceNumber)}
                                className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                                title="Download Branded PDF"
                            >
                                <DownloadCloud className="h-3.5 w-3.5" />
                                <span>PDF</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(inv)}
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                title="Delete Invoice"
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
                title="Sales Invoices"
                count={invoices.length}
                subtitle="Issue compliant Sales Tax and Service Tax invoices with PO/SES references and instant PDF export."
                actions={
                    <button
                        type="button"
                        onClick={() => navigate("/sales-invoices/new")}
                        className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                    >
                        <Plus className="h-4 w-4" />
                        <span>Create Invoice</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Sales Invoices"
                    value={invoices.length}
                    subtitle="Issued tax invoices"
                    icon={Receipt}
                    accentColor="blue"
                />
                <StatCard
                    title="Total Billed Amount"
                    value={formatMoney(totalBilled, { compact: true })}
                    subtitle="Gross tax-inclusive value"
                    icon={DollarSign}
                    accentColor="emerald"
                    trend={totalBilled > 0 ? "up" : "neutral"}
                    trendLabel="Billed"
                />
                <StatCard
                    title="Sales Tax Invoices"
                    value={salesTaxInvoices.length}
                    subtitle="Material & supply billing"
                    icon={FileCheck2}
                    accentColor="indigo"
                />
                <StatCard
                    title="Service Tax Invoices"
                    value={serviceTaxInvoices.length}
                    subtitle="Installation & service billing"
                    icon={Briefcase}
                    accentColor="amber"
                />
            </div>

            <DataTable
                data={filteredInvoices}
                columns={columns}
                loading={loading}
                statusTabs={statusTabs}
                activeStatusTab={activeTypeTab}
                onStatusTabChange={setActiveTypeTab}
                searchPlaceholder="Search invoice #, customer, or project... (Press /)"
                exportFilename="sales-invoices"
                densityStorageKey="fzp_sales_invoices_density"
                defaultPageSize={10}
                emptyTitle="No sales invoices found"
                emptyDescription="Create a Sales Tax or Service Tax invoice to bill customers and generate compliant PDFs."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => navigate("/sales-invoices/new")}
                        className="h-9 px-4 btn-vermillion text-xs inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create Invoice</span>
                    </button>
                }
            />

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Sales Invoice"
                description={
                    deleteTarget
                        ? `Are you sure you want to delete invoice ${deleteTarget.invoiceNumber || `#${deleteTarget.id}`}? This action cannot be undone.`
                        : ""
                }
                confirmLabel="Delete Invoice"
                variant="destructive"
                loading={deleting}
                onConfirm={confirmDeleteInvoice}
                onCancel={() => setDeleteTarget(null)}
            />
        </div>
    );
}
