import { useState, useEffect, useMemo } from "react";
import {
    Plus,
    FileText,
    DownloadCloud,
    Send,
    Edit,
    Trash2,
    FilePlus2,
    Briefcase,
    CheckCircle,
    XCircle,
    FileSignature,
    Activity,
    AlertTriangle,
    Copy,
    Pin,
    Sheet,
    CheckCircle2,
    FileSpreadsheet,
} from "lucide-react";
import { StatCard } from "../components/dashboard/StatCard";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { quotationService, QuotationDto } from "../services/quotationService";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { PromptModal } from "../components/common/PromptModal";
import { GenerateInvoiceFromQuoteModal } from "../components/common/GenerateInvoiceFromQuoteModal";

const extractApiError = (error: any, fallback: string) => {
    if (!error || !error.response || !error.response.data) {
        return error?.message || fallback;
    }
    const d = error.response.data;
    if (typeof d === "string") return d;
    return d.error || d.Error || d.message || d.Message || d.detail || d.title || fallback;
};

type TabKey =
    | "all"
    | "pending"
    | "draft"
    | "pendingapproval"
    | "approved"
    | "senttocustomer"
    | "rejected";

type QuoteRowItem = QuotationDto & {
    _revisionLevel: number;
    _hasChildren: boolean;
};

export const QuotationsPage = () => {
    const navigate = useNavigate();
    const { hasRole, hasCapability, isModuleEnabled } = useAuth();
    const [quotations, setQuotations] = useState<QuotationDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [activeTab, setActiveTab] = useState<TabKey>("all");

    const canApproveQuotations = hasCapability("quotations.approve");

    const TABS: { key: TabKey; label: string }[] = canApproveQuotations
        ? [
              { key: "all", label: "All" },
              { key: "draft", label: "Draft" },
              { key: "pendingapproval", label: "Pending Approval" },
              { key: "approved", label: "Approved" },
              { key: "senttocustomer", label: "Sent" },
              { key: "rejected", label: "Rejected" },
          ]
        : [
              { key: "all", label: "All" },
              { key: "pending", label: "Pending" },
              { key: "approved", label: "Approved" },
              { key: "senttocustomer", label: "Sent" },
              { key: "rejected", label: "Rejected" },
          ];

    const [pinnedQuotes, setPinnedQuotes] = useState<number[]>(() => {
        try {
            const saved = localStorage.getItem("pinnedQuotes");
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });

    const togglePin = (id: number) => {
        setPinnedQuotes((prev) => {
            const newPins = prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id];
            localStorage.setItem("pinnedQuotes", JSON.stringify(newPins));
            return newPins;
        });
    };

    const [confirmDialog, setConfirmDialog] = useState<{
        open: boolean;
        title: string;
        description: string;
        confirmLabel?: string;
        variant: "primary" | "destructive" | "warning";
        onConfirm: () => void;
    }>({
        open: false,
        title: "",
        description: "",
        variant: "primary",
        onConfirm: () => {},
    });

    const [promptModal, setPromptModal] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        onConfirm: (val: string) => void;
    }>({ isOpen: false, title: "", message: "", onConfirm: () => {} });

    const [quoteInvoiceModal, setQuoteInvoiceModal] = useState<{
        isOpen: boolean;
        quote: QuotationDto | null;
    }>({ isOpen: false, quote: null });

    const normalizeStatus = (s: string) => s.toLowerCase().replace(/\s/g, "");

    const totalQuotations = quotations.length;
    const pendingQuotes = quotations.filter((q) =>
        ["draft", "pendingapproval"].includes(normalizeStatus(q.status))
    ).length;
    const approvedOrSentQuotes = quotations.filter((q) =>
        ["approved", "senttocustomer"].includes(normalizeStatus(q.status))
    ).length;
    const pipelineValue = quotations.reduce((sum, q) => sum + q.grandTotal, 0);

    const fmt = (n: number) =>
        n >= 1_000_000
            ? `$${(n / 1_000_000).toFixed(1)}M`
            : n >= 1_000
            ? `$${(n / 1_000).toFixed(1)}K`
            : `$${n.toFixed(0)}`;

    const fetchData = async () => {
        try {
            setLoading(true);
            const data = await quotationService.getAllQuotations();
            setQuotations(data);
        } catch {
            toast.error("Failed to load quotations");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        window.scrollTo(0, 0);
    }, []);

    // Build hierarchical parent -> revision rows after status tab + search filtering
    const hierarchicalRows = useMemo<QuoteRowItem[]>(() => {
        const tabFiltered =
            activeTab === "all"
                ? quotations
                : activeTab === "pending"
                ? quotations.filter((q) =>
                      ["draft", "pendingapproval"].includes(normalizeStatus(q.status))
                  )
                : quotations.filter((q) => normalizeStatus(q.status) === activeTab);

        const qLower = searchQuery.trim().toLowerCase();
        const searched = !qLower
            ? tabFiltered
            : tabFiltered.filter(
                  (q) =>
                      q.quoteNumber.toLowerCase().includes(qLower) ||
                      q.customerName.toLowerCase().includes(qLower) ||
                      (q.siteName && q.siteName.toLowerCase().includes(qLower)) ||
                      (q.projectCode && q.projectCode.toLowerCase().includes(qLower)) ||
                      q.status.toLowerCase().includes(qLower)
              );

        const sorted = [...searched].sort((a, b) => {
            const aPinned = pinnedQuotes.includes(a.id);
            const bPinned = pinnedQuotes.includes(b.id);
            if (aPinned && !bPinned) return -1;
            if (!aPinned && bPinned) return 1;
            return b.id - a.id;
        });

        const roots = sorted.filter((quote) => {
            if (!quote.parentQuoteId) return true;
            return !sorted.some((q) => q.id === quote.parentQuoteId);
        });

        const out: QuoteRowItem[] = [];
        const visited = new Set<number>();

        const pushWithChildren = (quote: QuotationDto, level: number) => {
            if (visited.has(quote.id)) return;
            visited.add(quote.id);
            const hasChildren = quotations.some((q) => q.parentQuoteId === quote.id);
            out.push({
                ...quote,
                _revisionLevel: level,
                _hasChildren: hasChildren,
            });
            const children = sorted
                .filter((q) => q.parentQuoteId === quote.id)
                .sort((a, b) => a.id - b.id);
            for (const child of children) {
                pushWithChildren(child, level + 1);
            }
        };

        for (const root of roots) {
            pushWithChildren(root, 0);
        }

        return out;
    }, [quotations, activeTab, searchQuery, pinnedQuotes]);

    const statusTabs = useMemo(
        () =>
            TABS.map((tab) => {
                let count = 0;
                if (tab.key === "all") count = quotations.length;
                else if (tab.key === "pending")
                    count = quotations.filter((q) =>
                        ["draft", "pendingapproval"].includes(normalizeStatus(q.status))
                    ).length;
                else
                    count = quotations.filter((q) => normalizeStatus(q.status) === tab.key).length;
                return { key: tab.key, label: tab.label, count };
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [quotations, canApproveQuotations]
    );

    const handleDownloadPdf = async (id: number, quoteNumber: string, siteName?: string) => {
        try {
            toast.loading("Generating PDF...", { id: `pdf-${id}` });
            const blob = await quotationService.downloadPdf(id);
            if (blob.type !== "application/pdf") {
                const text = await blob.text();
                let errorMsg = "Failed to generate PDF";
                try {
                    const j = JSON.parse(text);
                    errorMsg = j.Error || j.error || j.Message || errorMsg;
                } catch {
                    // Ignore
                }
                toast.error(errorMsg, { id: `pdf-${id}` });
                return;
            }
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = siteName ? `${quoteNumber} ${siteName}.pdf` : `${quoteNumber}.pdf`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
            toast.success("PDF Downloaded", { id: `pdf-${id}` });
        } catch {
            toast.error("Failed to download PDF", { id: `pdf-${id}` });
        }
    };

    const handleDownloadExcel = async (id: number, quoteNumber: string, siteName?: string) => {
        try {
            toast.loading("Generating Excel...", { id: `excel-${id}` });
            const blob = await quotationService.downloadExcel(id);
            if (blob.type !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
                const text = await blob.text();
                let errorMsg = "Failed to generate Excel";
                try {
                    const j = JSON.parse(text);
                    errorMsg = j.Error || j.error || j.Message || errorMsg;
                } catch {
                    // Ignore
                }
                toast.error(errorMsg, { id: `excel-${id}` });
                return;
            }
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = siteName ? `${quoteNumber} ${siteName}.xlsx` : `${quoteNumber}.xlsx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
            toast.success("Excel Downloaded", { id: `excel-${id}` });
        } catch {
            toast.error("Failed to download Excel", { id: `excel-${id}` });
        }
    };

    const confirmAction = (
        title: string,
        description: string,
        variant: "primary" | "destructive" | "warning",
        confirmLabel: string,
        action: () => Promise<void>
    ) => {
        setConfirmDialog({
            open: true,
            title,
            description,
            confirmLabel,
            variant,
            onConfirm: async () => {
                setConfirmDialog((prev) => ({ ...prev, open: false }));
                await action();
            },
        });
    };

    const handleSendEmail = (id: number) =>
        confirmAction(
            "Send Quotation Email",
            "Send this quotation directly to the customer via email?",
            "primary",
            "Send Email",
            async () => {
                try {
                    toast.loading("Sending...", { id: `email-${id}` });
                    await quotationService.sendEmail(id);
                    toast.success("Email sent", { id: `email-${id}` });
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to send email"), { id: `email-${id}` });
                }
            }
        );

    const handleGenerateInvoice = (id: number) => {
        const quote = quotations.find((q) => q.id === id);
        if (quote) setQuoteInvoiceModal({ isOpen: true, quote });
    };

    const handleConvertToWorkOrder = (id: number) =>
        confirmAction(
            "Convert to Work Order",
            "Create an active field Work Order from this quotation?",
            "primary",
            "Convert",
            async () => {
                try {
                    toast.loading("Converting...", { id: `wo-${id}` });
                    const r = await quotationService.convertToWorkOrder(id);
                    toast.success(r.message, { id: `wo-${id}` });
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to convert"), { id: `wo-${id}` });
                }
            }
        );

    const handleApprove = (id: number) =>
        confirmAction(
            "Approve Quotation",
            "Approve this quotation for customer issuance and billing?",
            "primary",
            "Approve",
            async () => {
                try {
                    toast.loading("Approving...", { id: `approve-${id}` });
                    await quotationService.approve(id);
                    toast.success("Quotation Approved", { id: `approve-${id}` });
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to approve"), { id: `approve-${id}` });
                }
            }
        );

    const handleSubmitForApproval = (id: number) =>
        confirmAction(
            "Submit for Approval",
            "Submit this draft quotation to management for approval?",
            "primary",
            "Submit",
            async () => {
                try {
                    toast.loading("Submitting...", { id: `submit-${id}` });
                    await quotationService.submitForApproval(id);
                    toast.success("Quotation Submitted for Approval", { id: `submit-${id}` });
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to submit"), { id: `submit-${id}` });
                }
            }
        );

    const handleSendToSalesman = (id: number) =>
        confirmAction(
            "Send to Salesman",
            "Forward this quotation to the linked salesman?",
            "primary",
            "Send",
            async () => {
                try {
                    toast.loading("Sending...", { id: `send-salesman-${id}` });
                    await quotationService.sendToSalesman(id);
                    toast.success("Sent to Salesman", { id: `send-salesman-${id}` });
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to send"), {
                        id: `send-salesman-${id}`,
                    });
                }
            }
        );

    const handleReject = (id: number) =>
        setPromptModal({
            isOpen: true,
            title: "Reject Quotation",
            message: "Reason for rejection:",
            onConfirm: async (comment) => {
                setPromptModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    toast.loading("Rejecting...", { id: `reject-${id}` });
                    await quotationService.reject(id, comment);
                    toast.success("Quotation Rejected", { id: `reject-${id}` });
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to reject"), { id: `reject-${id}` });
                }
            },
        });

    const handleConvertToContract = (id: number) =>
        confirmAction(
            "Convert to AMC Contract",
            "Convert this quotation into an Annual Maintenance Contract (AMC)?",
            "primary",
            "Convert",
            async () => {
                try {
                    toast.loading("Converting...", { id: `contract-${id}` });
                    const r = await quotationService.convertToContract(id);
                    toast.success(r.message, { id: `contract-${id}` });
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to convert"), {
                        id: `contract-${id}`,
                    });
                }
            }
        );

    const handleDeleteQuote = (id: number) =>
        confirmAction(
            "Delete Quotation",
            "Are you sure you want to permanently delete this quotation? This action cannot be undone.",
            "destructive",
            "Delete Quotation",
            async () => {
                try {
                    await quotationService.deleteQuotation(id);
                    toast.success("Quotation deleted.");
                    fetchData();
                } catch (error: any) {
                    toast.error(extractApiError(error, "Failed to delete quotation"));
                }
            }
        );

    const getStatusBadgeClasses = (status: string) => {
        switch (normalizeStatus(status)) {
            case "draft":
                return "bg-secondary text-muted-foreground border-border";
            case "senttocustomer":
                return "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25";
            case "approved":
                return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25";
            case "rejected":
                return "bg-destructive/10 text-destructive border-destructive/25";
            case "pendingapproval":
                return "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25";
            default:
                return "bg-secondary text-foreground border-border";
        }
    };

    const getStatusLabel = (status: string) => {
        if (normalizeStatus(status) === "pendingapproval") return "Pending";
        if (normalizeStatus(status) === "senttocustomer") return "Sent";
        return status;
    };

    const columns = useMemo<DataTableColumnDef<QuoteRowItem>[]>(
        () => [
            {
                id: "quoteNumber",
                header: "Quote #",
                accessorFn: (row) => row.quoteNumber,
                meta: { label: "Quote #", csvHeader: "Quote Number" },
                cell: ({ row }) => {
                    const quote = row.original;
                    const isPinned = pinnedQuotes.includes(quote.id);
                    return (
                        <div
                            className="flex items-center gap-2 font-semibold text-foreground whitespace-nowrap"
                            style={{ paddingLeft: `${quote._revisionLevel * 1.25}rem` }}
                        >
                            {quote._revisionLevel > 0 && (
                                <span className="text-muted-foreground font-normal">↳</span>
                            )}
                            <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span>{quote.quoteNumber}</span>
                            {isPinned && (
                                <Pin className="h-3 w-3 text-primary fill-primary shrink-0" />
                            )}
                            {quote._revisionLevel > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-secondary text-foreground border border-border">
                                    Rev
                                </span>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "customerName",
                header: "Customer & Site",
                accessorFn: (row) => row.customerName,
                meta: {
                    label: "Customer & Site",
                    csvHeader: "Customer",
                    csvValue: (r) => (r.siteName ? `${r.customerName} (${r.siteName})` : r.customerName),
                },
                cell: ({ row }) => {
                    const quote = row.original;
                    return (
                        <div className="min-w-[160px]">
                            <div className="font-semibold text-foreground">{quote.customerName}</div>
                            {quote.siteName && (
                                <div className="text-xs text-muted-foreground truncate">
                                    {quote.siteName}
                                </div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "quoteMode",
                header: "Mode",
                accessorFn: (row) => row.quoteMode || "Local",
                meta: { label: "Mode", csvHeader: "Mode" },
                cell: ({ row }) => {
                    const modes = row.original.quoteMode
                        ? row.original.quoteMode.split(",")
                        : ["Local"];
                    return (
                        <div className="flex gap-1 flex-wrap">
                            {modes.map((mode, idx) => (
                                <span
                                    key={idx}
                                    className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-background text-muted-foreground border border-border"
                                >
                                    {mode.trim()}
                                </span>
                            ))}
                        </div>
                    );
                },
            },
            {
                id: "grandTotal",
                header: "Amount",
                accessorFn: (row) => row.grandTotal,
                meta: {
                    align: "right",
                    label: "Amount",
                    csvHeader: "Grand Total",
                    csvValue: (r) => `${r.grandTotal} ${r.currency}`,
                },
                cell: ({ row }) => {
                    const quote = row.original;
                    return (
                        <span className="font-semibold text-foreground tabular-nums whitespace-nowrap">
                            {quote.grandTotal.toLocaleString()}{" "}
                            <span className="text-xs text-muted-foreground font-normal">
                                {quote.currency}
                            </span>
                        </span>
                    );
                },
            },
            {
                id: "validUntil",
                header: "Valid Until",
                accessorFn: (row) => row.validUntil,
                meta: {
                    label: "Valid Until",
                    csvHeader: "Valid Until",
                    csvValue: (r) => new Date(r.validUntil).toLocaleDateString(),
                },
                cell: ({ row }) => (
                    <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {new Date(row.original.validUntil).toLocaleDateString()}
                    </span>
                ),
            },
            {
                id: "status",
                header: "Status",
                accessorFn: (row) => getStatusLabel(row.status),
                meta: { label: "Status", csvHeader: "Status" },
                cell: ({ row }) => (
                    <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase tracking-[0.03em] border whitespace-nowrap ${getStatusBadgeClasses(
                            row.original.status
                        )}`}
                    >
                        {getStatusLabel(row.original.status)}
                    </span>
                ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", hideFromCsv: true },
                cell: ({ row }) => {
                    const quote = row.original;
                    const normStatus = normalizeStatus(quote.status);
                    const isPinned = pinnedQuotes.includes(quote.id);

                    return (
                        <div className="flex justify-end items-center gap-1">
                            <button
                                type="button"
                                onClick={() => togglePin(quote.id)}
                                title={isPinned ? "Unpin" : "Pin to top"}
                                className={`p-1.5 rounded-lg transition-colors ${
                                    isPinned
                                        ? "text-primary bg-primary/10 hover:bg-primary/15"
                                        : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                                }`}
                            >
                                <Pin className={`h-3.5 w-3.5 ${isPinned ? "fill-current" : ""}`} />
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    handleDownloadPdf(quote.id, quote.quoteNumber, quote.siteName)
                                }
                                title="Download PDF"
                                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                            >
                                <DownloadCloud className="h-3.5 w-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    handleDownloadExcel(quote.id, quote.quoteNumber, quote.siteName)
                                }
                                title="Download Excel"
                                className="p-1.5 text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10 rounded-lg transition-colors"
                            >
                                <Sheet className="h-3.5 w-3.5" />
                            </button>
                            {!hasRole(["Estimation"]) && (
                                <button
                                    type="button"
                                    onClick={() => handleSendEmail(quote.id)}
                                    title="Send Email"
                                    className="p-1.5 text-muted-foreground hover:text-blue-600 hover:bg-blue-500/10 rounded-lg transition-colors"
                                >
                                    <Send className="h-3.5 w-3.5" />
                                </button>
                            )}
                            {!quote._hasChildren && (
                                <button
                                    type="button"
                                    onClick={() => navigate(`/quotations/edit/${quote.id}`)}
                                    title="Edit"
                                    className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                                >
                                    <Edit className="h-3.5 w-3.5" />
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => navigate(`/quotations/revise/${quote.id}`)}
                                title="Create Revision"
                                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                            >
                                <Copy className="h-3.5 w-3.5" />
                            </button>
                            {normStatus === "draft" && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => handleSubmitForApproval(quote.id)}
                                        title="Submit for Approval"
                                        className="p-1.5 text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10 rounded-lg transition-colors"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleSendToSalesman(quote.id)}
                                        title="Send to Salesman"
                                        className="p-1.5 text-muted-foreground hover:text-blue-600 hover:bg-blue-500/10 rounded-lg transition-colors"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                    </button>
                                </>
                            )}
                            {normStatus === "pendingapproval" && canApproveQuotations && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => handleApprove(quote.id)}
                                        title="Approve"
                                        className="p-1.5 text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10 rounded-lg transition-colors"
                                    >
                                        <CheckCircle className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleReject(quote.id)}
                                        title="Reject"
                                        className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors"
                                    >
                                        <XCircle className="h-3.5 w-3.5" />
                                    </button>
                                </>
                            )}
                            {!["draft", "pendingapproval", "rejected"].includes(normStatus) && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => handleGenerateInvoice(quote.id)}
                                        title="Generate Invoice"
                                        className="p-1.5 text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10 rounded-lg transition-colors"
                                    >
                                        <FilePlus2 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleConvertToWorkOrder(quote.id)}
                                        title="Convert to Work Order"
                                        className="p-1.5 text-muted-foreground hover:text-blue-600 hover:bg-blue-500/10 rounded-lg transition-colors"
                                    >
                                        <Briefcase className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleConvertToContract(quote.id)}
                                        title="Convert to AMC Contract"
                                        className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                                    >
                                        <FileSignature className="h-3.5 w-3.5" />
                                    </button>
                                </>
                            )}
                            <button
                                type="button"
                                onClick={() => handleDeleteQuote(quote.id)}
                                title="Delete"
                                className="p-1.5 text-destructive hover:bg-destructive/10 rounded-lg transition-colors"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    );
                },
            },
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [pinnedQuotes, quotations, canApproveQuotations]
    );

    return (
        <div className="space-y-6 pb-12">
            <PageHeader
                eyebrow="ESTIMATIONS & BILLING"
                title="Quotations"
                count={totalQuotations}
                subtitle="Manage commercial proposals, multi-level revisions, approvals, and downstream invoicing."
                actions={
                    <>
                        {isModuleEnabled("ai_copilot") && (
                            <button
                                type="button"
                                onClick={() =>
                                    window.dispatchEvent(
                                        new CustomEvent("fzp:open-zen-ai", { detail: { tab: "boq" } })
                                    )
                                }
                                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-[#1f1f1f] dark:bg-secondary text-white dark:text-foreground border border-[#1f1f1f] dark:border-border hover:bg-[#2c2c2c] dark:hover:border-muted-foreground/40 text-xs font-semibold transition-colors elevation-1"
                            >
                                <FileSpreadsheet className="h-3.5 w-3.5 text-[#e42b0c] shrink-0" />
                                <span>
                                    Generate from BOQ (Zen<span className="text-[#e42b0c] font-bold">*</span>)
                                </span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => navigate("/quotations/new")}
                            className="btn-vermillion inline-flex items-center gap-2 h-9 px-4 text-xs"
                        >
                            <Plus className="h-4 w-4" />
                            <span>Create Quotation</span>
                        </button>
                    </>
                }
            />

            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                    title="Total Quotations"
                    value={totalQuotations}
                    subtitle="All quotes & revisions"
                    icon={FileText}
                    accentColor="orange"
                />
                <StatCard
                    title="Pipeline Value"
                    value={fmt(pipelineValue)}
                    subtitle="Cumulative commercial value"
                    icon={Activity}
                    accentColor="emerald"
                    trend="up"
                    trendLabel="Pipeline"
                />
                <StatCard
                    title="Pending Review"
                    value={pendingQuotes}
                    subtitle="Draft or awaiting approval"
                    icon={AlertTriangle}
                    accentColor="amber"
                />
                <StatCard
                    title="Approved / Sent"
                    value={approvedOrSentQuotes}
                    subtitle="Ready for dispatch or billing"
                    icon={CheckCircle2}
                    accentColor="blue"
                />
            </div>

            <DataTable
                data={hierarchicalRows}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search quote #, customer, site, status... (Press /)"
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                statusTabs={statusTabs}
                activeStatusTab={activeTab}
                onStatusTabChange={(key) => setActiveTab(key as TabKey)}
                exportFilename="quotations"
                densityStorageKey="fzp_density_quotations"
                defaultPageSize={25}
                getRowClassName={(row) => (row._revisionLevel > 0 ? "bg-background/40" : "")}
                emptyTitle="No quotations found"
                emptyDescription="Create a new quotation or switch status filters above."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => navigate("/quotations/new")}
                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3.5 text-xs"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create Quotation</span>
                    </button>
                }
            />

            <ConfirmDialog
                open={confirmDialog.open}
                title={confirmDialog.title}
                description={confirmDialog.description}
                confirmLabel={confirmDialog.confirmLabel}
                variant={confirmDialog.variant}
                onConfirm={confirmDialog.onConfirm}
                onCancel={() => setConfirmDialog((prev) => ({ ...prev, open: false }))}
            />

            <PromptModal
                isOpen={promptModal.isOpen}
                title={promptModal.title}
                message={promptModal.message}
                onConfirm={promptModal.onConfirm}
                onCancel={() => setPromptModal((prev) => ({ ...prev, isOpen: false }))}
            />

            {quoteInvoiceModal.quote && (
                <GenerateInvoiceFromQuoteModal
                    isOpen={quoteInvoiceModal.isOpen}
                    onClose={() => setQuoteInvoiceModal({ isOpen: false, quote: null })}
                    onSuccess={() => {
                        setQuoteInvoiceModal({ isOpen: false, quote: null });
                        fetchData();
                    }}
                    quotation={quoteInvoiceModal.quote}
                />
            )}
        </div>
    );
};
