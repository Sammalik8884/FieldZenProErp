import React, { useState, useEffect, useMemo } from "react";
import { ChequeDto, ChequeLedgerDto, chequeApi } from "../api/chequeApi";
import { toast } from "react-hot-toast";
import {
    Loader2,
    Plus,
    Edit,
    Trash2,
    X,
    FileText,
    Eye,
    ArrowLeft,
    CreditCard,
    Wallet,
    TrendingDown,
    CheckCircle2,
    FileSpreadsheet,
    ExternalLink,
    Landmark,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../components/ui/PageHeader";
import { StatCard } from "../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

const ManageChequesPage: React.FC = () => {
    const { formatMoney } = useAuth();
    const [cheques, setCheques] = useState<ChequeDto[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [editingCheque, setEditingCheque] = useState<ChequeDto | null>(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [statusTab, setStatusTab] = useState<"all" | "available" | "exhausted">("all");
    const [deleteTarget, setDeleteTarget] = useState<ChequeDto | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Ledger state
    const [ledger, setLedger] = useState<ChequeLedgerDto | null>(null);
    const [isLoadingLedger, setIsLoadingLedger] = useState(false);

    // Form fields
    const [chequeNumber, setChequeNumber] = useState("");
    const [initialAmount, setInitialAmount] = useState("");
    const [bankName, setBankName] = useState("");
    const [accountName, setAccountName] = useState("");
    const [accountNumber, setAccountNumber] = useState("");
    const [pictureUrl, setPictureUrl] = useState("");
    const [pictureFile, setPictureFile] = useState<File | null>(null);

    useEffect(() => {
        fetchCheques();
    }, []);

    const fetchCheques = async () => {
        setIsLoading(true);
        try {
            const data = await chequeApi.getAll();
            setCheques(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load cheques");
        } finally {
            setIsLoading(false);
        }
    };

    const handleOpenForm = (cheque?: ChequeDto) => {
        if (cheque) {
            setEditingCheque(cheque);
            setChequeNumber(cheque.chequeNumber);
            setInitialAmount(cheque.initialAmount.toString());
            setBankName(cheque.bankName || "");
            setAccountName(cheque.accountName || "");
            setAccountNumber(cheque.accountNumber || "");
            setPictureUrl(cheque.pictureUrl || "");
            setPictureFile(null);
        } else {
            setEditingCheque(null);
            setChequeNumber("");
            setInitialAmount("");
            setBankName("");
            setAccountName("");
            setAccountNumber("");
            setPictureUrl("");
            setPictureFile(null);
        }
        setIsFormOpen(true);
        setLedger(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        try {
            let finalPicUrl = pictureUrl;
            if (pictureFile) finalPicUrl = await chequeApi.uploadPicture(pictureFile);

            const payload = {
                chequeNumber,
                initialAmount: Number(initialAmount),
                bankName,
                accountName,
                accountNumber,
                pictureUrl: finalPicUrl,
            };
            if (editingCheque) {
                await chequeApi.update(editingCheque.id, payload);
                toast.success("Cheque updated successfully");
            } else {
                await chequeApi.create(payload);
                toast.success("Cheque created successfully");
            }
            setIsFormOpen(false);
            fetchCheques();
        } catch {
            toast.error("Failed to save cheque");
        } finally {
            setIsSubmitting(false);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await chequeApi.delete(deleteTarget.id);
            toast.success("Cheque deleted");
            setDeleteTarget(null);
            fetchCheques();
        } catch {
            toast.error("Failed to delete cheque");
        } finally {
            setDeleting(false);
        }
    };

    const handleViewLedger = async (cheque: ChequeDto) => {
        setIsLoadingLedger(true);
        setLedger(null);
        setIsFormOpen(false);
        try {
            const data = await chequeApi.getLedger(cheque.id);
            setLedger(data);
        } catch {
            toast.error("Failed to load cheque ledger");
        } finally {
            setIsLoadingLedger(false);
        }
    };

    const exportLedgerPDF = () => {
        if (!ledger) return;
        const doc = new jsPDF();
        const c = ledger.cheque;
        doc.setFontSize(16);
        doc.text(`Cheque Ledger — ${c.chequeNumber}`, 14, 18);
        doc.setFontSize(10);
        doc.text(`Bank: ${c.bankName || "-"}  |  Account: ${c.accountName} (${c.accountNumber})`, 14, 26);
        doc.text(
            `Initial: ${formatMoney(c.initialAmount)}  |  Released: ${formatMoney(c.releasedAmount)}  |  Remaining: ${formatMoney(c.remainingBalance)}`,
            14,
            32
        );

        autoTable(doc, {
            startY: 38,
            head: [["ARF#", "Employee", "Site", "Amount", "Date", "Remarks"]],
            body: ledger.payments.map((p) => [
                p.arfNumber,
                p.employeeName,
                p.siteName,
                formatMoney(p.releasedAmount),
                p.releasedDate ? new Date(p.releasedDate).toLocaleDateString() : "-",
                p.remarks,
            ]),
        });
        doc.save(`Cheque_Ledger_${c.chequeNumber}.pdf`);
    };

    const exportLedgerExcel = () => {
        if (!ledger) return;
        const c = ledger.cheque;
        const summary = [
            ["Cheque Number", c.chequeNumber],
            ["Bank Name", c.bankName || "-"],
            ["Account Name", c.accountName || "-"],
            ["Account Number", c.accountNumber || "-"],
            ["Initial Amount", c.initialAmount],
            ["Released Amount", c.releasedAmount],
            ["Remaining Balance", c.remainingBalance],
            [],
        ];
        const headers = [["ARF Number", "Employee", "Site", "Amount", "Date", "Remarks"]];
        const rows = ledger.payments.map((p) => [
            p.arfNumber,
            p.employeeName,
            p.siteName,
            p.releasedAmount,
            p.releasedDate ? new Date(p.releasedDate).toLocaleDateString() : "-",
            p.remarks,
        ]);
        const ws = XLSX.utils.aoa_to_sheet([...summary, ...headers, ...rows]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Ledger");
        XLSX.writeFile(wb, `Cheque_Ledger_${c.chequeNumber}.xlsx`);
    };

    const exportAllPDF = () => {
        const doc = new jsPDF();
        doc.setFontSize(16);
        doc.text("Cheque Management Ledger", 14, 18);
        autoTable(doc, {
            startY: 24,
            head: [["Cheque#", "Bank", "Account Name", "Acc#", "Initial", "Released", "Remaining"]],
            body: cheques.map((c) => [
                c.chequeNumber,
                c.bankName || "-",
                c.accountName || "-",
                c.accountNumber || "-",
                formatMoney(c.initialAmount),
                formatMoney(c.releasedAmount),
                formatMoney(c.remainingBalance),
            ]),
        });
        doc.save("Cheques_Summary.pdf");
    };

    const exportAllExcel = () => {
        const rows = cheques.map((c) => ({
            "Cheque Number": c.chequeNumber,
            "Bank Name": c.bankName || "-",
            "Account Name": c.accountName || "-",
            "Account Number": c.accountNumber || "-",
            "Initial Amount": c.initialAmount,
            "Released Amount": c.releasedAmount,
            "Remaining Balance": c.remainingBalance,
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Cheques");
        XLSX.writeFile(wb, "Cheques_Summary.xlsx");
    };

    const totalInitial = cheques.reduce((s, c) => s + (Number(c.initialAmount) || 0), 0);
    const totalReleased = cheques.reduce((s, c) => s + (Number(c.releasedAmount) || 0), 0);
    const totalRemaining = cheques.reduce((s, c) => s + (Number(c.remainingBalance) || 0), 0);
    const availableCheques = cheques.filter((c) => Number(c.remainingBalance) > 0);
    const exhaustedCheques = cheques.filter((c) => Number(c.remainingBalance) <= 0);

    const filteredCheques = useMemo(() => {
        if (statusTab === "available") return availableCheques;
        if (statusTab === "exhausted") return exhaustedCheques;
        return cheques;
    }, [cheques, statusTab, availableCheques, exhaustedCheques]);

    const statusTabs = useMemo(
        () => [
            { key: "all", label: "All Cheques", count: cheques.length },
            { key: "available", label: "Available Funds", count: availableCheques.length },
            { key: "exhausted", label: "Fully Released", count: exhaustedCheques.length },
        ],
        [cheques.length, availableCheques.length, exhaustedCheques.length]
    );

    const columns = useMemo<DataTableColumnDef<ChequeDto>[]>(
        () => [
            {
                id: "chequeNumber",
                header: "Cheque #",
                accessorFn: (row) => row.chequeNumber || "",
                meta: { label: "Cheque #", csvHeader: "Cheque Number" },
                cell: ({ row }) => {
                    const c = row.original;
                    const isExhausted = Number(c.remainingBalance) <= 0;
                    return (
                        <div className="flex items-center gap-2 whitespace-nowrap">
                            <CreditCard className="h-3.5 w-3.5 text-primary shrink-0" />
                            <button
                                type="button"
                                onClick={() => handleViewLedger(c)}
                                className="font-mono font-bold text-foreground hover:text-primary hover:underline"
                            >
                                {c.chequeNumber}
                            </button>
                            <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                    isExhausted
                                        ? "bg-slate-100 text-slate-600 border-slate-300"
                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                }`}
                            >
                                {isExhausted ? "Exhausted" : "Active"}
                            </span>
                        </div>
                    );
                },
            },
            {
                id: "bankAccount",
                header: "Bank & Account Holder",
                accessorFn: (row) => `${row.bankName || ""} ${row.accountName || ""} ${row.accountNumber || ""}`,
                meta: {
                    label: "Bank & Account Holder",
                    csvHeader: "Bank / Account",
                    csvValue: (r) => `${r.bankName || ""} - ${r.accountName || ""} (${r.accountNumber || ""})`,
                },
                cell: ({ row }) => {
                    const c = row.original;
                    return (
                        <div className="min-w-[200px]">
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                                <Landmark className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                <span>{c.bankName || "Unspecified Bank"}</span>
                            </div>
                            <div className="text-xs text-muted-foreground truncate mt-0.5">
                                {c.accountName || "—"}
                                {c.accountNumber ? ` · Acc# ${c.accountNumber}` : ""}
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "initialAmount",
                header: "Initial Value",
                accessorFn: (row) => Number(row.initialAmount) || 0,
                meta: { align: "right", label: "Initial Value", csvHeader: "Initial Amount" },
                cell: ({ row }) => (
                    <span className="font-semibold text-foreground tabular-nums whitespace-nowrap">
                        {formatMoney(row.original.initialAmount)}
                    </span>
                ),
            },
            {
                id: "releasedAmount",
                header: "Released to ARFs",
                accessorFn: (row) => Number(row.releasedAmount) || 0,
                meta: { align: "right", label: "Released to ARFs", csvHeader: "Released Amount" },
                cell: ({ row }) => {
                    const c = row.original;
                    const pct = c.initialAmount > 0 ? Math.min(100, Math.round((c.releasedAmount / c.initialAmount) * 100)) : 0;
                    return (
                        <div className="min-w-[130px] text-right">
                            <div className="font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                                {formatMoney(c.releasedAmount)}
                            </div>
                            <div className="mt-1 flex items-center justify-end gap-1.5">
                                <div className="w-16 h-1.5 rounded-full bg-secondary overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${pct >= 100 ? "bg-slate-500" : "bg-[#1E3A8A]"}`}
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                                <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">{pct}%</span>
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "remainingBalance",
                header: "Remaining Balance",
                accessorFn: (row) => Number(row.remainingBalance) || 0,
                meta: { align: "right", label: "Remaining Balance", csvHeader: "Remaining Balance" },
                cell: ({ row }) => {
                    const rem = Number(row.original.remainingBalance) || 0;
                    return (
                        <span
                            className={`font-extrabold tabular-nums whitespace-nowrap ${
                                rem <= 0 ? "text-rose-700" : "text-emerald-700"
                            }`}
                        >
                            {formatMoney(rem)}
                        </span>
                    );
                },
            },
            {
                id: "slip",
                header: "Scan / Slip",
                enableSorting: false,
                meta: { align: "center", label: "Scan / Slip", hideFromCsv: true },
                cell: ({ row }) =>
                    row.original.pictureUrl ? (
                        <a
                            href={row.original.pictureUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] hover:bg-blue-100 whitespace-nowrap"
                        >
                            <ExternalLink className="h-3 w-3" />
                            <span>View Scan</span>
                        </a>
                    ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                    ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const c = row.original;
                    return (
                        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => handleViewLedger(c)}
                                className="h-8 px-2.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-blue-100 text-[#1E3A8A] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                                title="View ARF Release Ledger"
                            >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Ledger</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleOpenForm(c)}
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-secondary text-foreground inline-flex items-center justify-center transition-colors"
                                title="Edit Cheque"
                            >
                                <Edit className="h-3.5 w-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                title="Delete Cheque"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    );
                },
            },
        ],
        [formatMoney]
    );

    // ─── LEDGER VIEW ───
    if (ledger) {
        const c = ledger.cheque;
        return (
            <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
                <PageHeader
                    eyebrow="Finance & Accounts · Cheque Drill-Down"
                    title={`Cheque Ledger — ${c.chequeNumber}`}
                    count={`${ledger.payments.length} releases`}
                    subtitle={[c.bankName, c.accountName, c.accountNumber ? `Acc# ${c.accountNumber}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setLedger(null)}
                                className="h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-semibold inline-flex items-center gap-2"
                            >
                                <ArrowLeft className="h-4 w-4" />
                                <span>All Cheques</span>
                            </button>
                            <button
                                type="button"
                                onClick={exportLedgerPDF}
                                className="h-10 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-sm font-semibold inline-flex items-center gap-1.5"
                            >
                                <FileText className="h-4 w-4" />
                                <span>Export PDF</span>
                            </button>
                            <button
                                type="button"
                                onClick={exportLedgerExcel}
                                className="h-10 px-3.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-sm font-semibold inline-flex items-center gap-1.5"
                            >
                                <FileSpreadsheet className="h-4 w-4" />
                                <span>Export Excel</span>
                            </button>
                        </div>
                    }
                />

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <StatCard
                        title="Initial Cheque Amount"
                        value={formatMoney(c.initialAmount)}
                        subtitle="Total face value"
                        icon={CreditCard}
                        accentColor="blue"
                    />
                    <StatCard
                        title="Released to ARFs"
                        value={formatMoney(c.releasedAmount)}
                        subtitle={`${ledger.payments.length} ARF disbursement(s)`}
                        icon={TrendingDown}
                        accentColor="rose"
                    />
                    <StatCard
                        title="Remaining Balance"
                        value={formatMoney(c.remainingBalance)}
                        subtitle={c.remainingBalance <= 0 ? "Cheque fully utilized" : "Available for ARF allocation"}
                        icon={Wallet}
                        accentColor={c.remainingBalance <= 0 ? "amber" : "emerald"}
                    />
                </div>

                <div className="orderful-card overflow-hidden">
                    <div className="bg-muted/30 px-5 py-3.5 border-b border-border flex items-center justify-between">
                        <span className="text-sm font-bold text-foreground">
                            ARF Disbursement History ({ledger.payments.length})
                        </span>
                    </div>
                    {ledger.payments.length === 0 ? (
                        <div className="text-center text-muted-foreground p-12 text-sm">
                            No ARF payments have been released against this cheque yet.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border text-xs font-bold uppercase tracking-wider text-muted-foreground bg-secondary/50">
                                        <th className="px-4 py-3 text-left">#</th>
                                        <th className="px-4 py-3 text-left">ARF Number</th>
                                        <th className="px-4 py-3 text-left">Employee</th>
                                        <th className="px-4 py-3 text-left">Site</th>
                                        <th className="px-4 py-3 text-right">Released Amount</th>
                                        <th className="px-4 py-3 text-left">Release Date</th>
                                        <th className="px-4 py-3 text-left">Remarks</th>
                                        <th className="px-4 py-3 text-center">Payment Slip</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {ledger.payments.map((p, i) => (
                                        <tr key={p.paymentId} className="hover:bg-muted/20 transition-colors">
                                            <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{i + 1}</td>
                                            <td className="px-4 py-3 font-mono font-bold text-primary whitespace-nowrap">
                                                {p.arfNumber}
                                            </td>
                                            <td className="px-4 py-3 font-medium text-foreground">{p.employeeName}</td>
                                            <td className="px-4 py-3 text-muted-foreground">{p.siteName || "—"}</td>
                                            <td className="px-4 py-3 text-right font-bold text-rose-700 tabular-nums whitespace-nowrap">
                                                {formatMoney(p.releasedAmount)}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                                {p.releasedDate ? new Date(p.releasedDate).toLocaleDateString() : "—"}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">{p.remarks || "—"}</td>
                                            <td className="px-4 py-3 text-center">
                                                {(() => {
                                                    let urls: string[] = [];
                                                    if (p.paymentSlipUrl && p.paymentSlipUrl !== "[]") {
                                                        try {
                                                            const parsed = JSON.parse(p.paymentSlipUrl);
                                                            if (Array.isArray(parsed)) urls = parsed;
                                                            else urls = [p.paymentSlipUrl];
                                                        } catch {
                                                            urls = [p.paymentSlipUrl];
                                                        }
                                                    }
                                                    if (urls.length === 0)
                                                        return <span className="text-muted-foreground text-xs">—</span>;
                                                    return (
                                                        <div className="flex flex-wrap gap-1 justify-center">
                                                            {urls.map((u, idx) => (
                                                                <a
                                                                    key={idx}
                                                                    href={u}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] text-xs font-semibold hover:bg-blue-100"
                                                                >
                                                                    Slip {urls.length > 1 ? idx + 1 : ""}
                                                                </a>
                                                            ))}
                                                        </div>
                                                    );
                                                })()}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ─── MAIN LIST VIEW ───
    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            {isLoadingLedger && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[1px]">
                    <div className="bg-card border border-border rounded-xl px-6 py-4 flex items-center gap-3 elevation-2 text-sm font-semibold">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        <span>Loading cheque ledger...</span>
                    </div>
                </div>
            )}

            <PageHeader
                eyebrow="Finance & Accounts"
                title="Manage Cheques"
                count={cheques.length}
                subtitle="Track treasury cheque balances, ARF fund releases, and remaining available funds."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={exportAllPDF}
                            className="h-10 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                            <FileText className="h-4 w-4" />
                            <span>Export PDF</span>
                        </button>
                        <button
                            type="button"
                            onClick={exportAllExcel}
                            className="h-10 px-3.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                            <FileSpreadsheet className="h-4 w-4" />
                            <span>Export Excel</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleOpenForm()}
                            className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                        >
                            <Plus className="h-4 w-4" />
                            <span>Add Cheque</span>
                        </button>
                    </div>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Cheque Value"
                    value={formatMoney(totalInitial, { compact: true })}
                    subtitle={`${cheques.length} registered cheque(s)`}
                    icon={CreditCard}
                    accentColor="blue"
                />
                <StatCard
                    title="Released to ARFs"
                    value={formatMoney(totalReleased, { compact: true })}
                    subtitle="Allocated to approved requests"
                    icon={TrendingDown}
                    accentColor="rose"
                />
                <StatCard
                    title="Available Balance"
                    value={formatMoney(totalRemaining, { compact: true })}
                    subtitle="Ready for disbursement"
                    icon={Wallet}
                    accentColor="emerald"
                    trend={totalRemaining > 0 ? "up" : "neutral"}
                    trendLabel={totalRemaining > 0 ? "Funded" : "Depleted"}
                />
                <StatCard
                    title="Active Cheques"
                    value={`${availableCheques.length} / ${cheques.length}`}
                    subtitle={`${exhaustedCheques.length} fully exhausted`}
                    icon={CheckCircle2}
                    accentColor="amber"
                />
            </div>

            {/* Add / Edit Modal */}
            {isFormOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !isSubmitting) setIsFormOpen(false);
                    }}
                >
                    <div className="bg-card border border-border rounded-xl w-full max-w-xl elevation-2 overflow-hidden">
                        <div className="px-5 py-4 border-b border-border bg-muted/30 flex justify-between items-center">
                            <div className="flex items-center gap-2.5">
                                <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                                    <CreditCard className="h-4 w-4" />
                                </div>
                                <h2 className="text-base font-bold text-foreground">
                                    {editingCheque ? "Edit Cheque Record" : "Register New Cheque"}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsFormOpen(false)}
                                className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <datalist id="datalist-chequeNumber">
                                {Array.from(new Set(cheques.map((c) => c.chequeNumber).filter(Boolean))).map((v) => (
                                    <option key={v} value={v} />
                                ))}
                            </datalist>
                            <datalist id="datalist-bankName">
                                {Array.from(new Set(cheques.map((c) => c.bankName).filter(Boolean))).map((v) => (
                                    <option key={v} value={v} />
                                ))}
                            </datalist>
                            <datalist id="datalist-accountName">
                                {Array.from(new Set(cheques.map((c) => c.accountName).filter(Boolean))).map((v) => (
                                    <option key={v} value={v} />
                                ))}
                            </datalist>
                            <datalist id="datalist-accountNumber">
                                {Array.from(new Set(cheques.map((c) => c.accountNumber).filter(Boolean))).map((v) => (
                                    <option key={v} value={v} />
                                ))}
                            </datalist>

                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Cheque Number</label>
                                <input
                                    required
                                    list="datalist-chequeNumber"
                                    value={chequeNumber}
                                    onChange={(e) => setChequeNumber(e.target.value)}
                                    className="w-full h-10 px-3 border border-input rounded-lg bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/25"
                                    placeholder="e.g. 00158597"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Initial Amount</label>
                                <input
                                    required
                                    type="number"
                                    value={initialAmount}
                                    onChange={(e) => setInitialAmount(e.target.value)}
                                    className="w-full h-10 px-3 border border-input rounded-lg bg-background text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/25"
                                    placeholder="e.g. 300000"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Bank &amp; Branch</label>
                                <input
                                    list="datalist-bankName"
                                    value={bankName}
                                    onChange={(e) => setBankName(e.target.value)}
                                    className="w-full h-10 px-3 border border-input rounded-lg bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/25"
                                    placeholder="e.g. Askari Bank Safoora"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Account Number</label>
                                <input
                                    list="datalist-accountNumber"
                                    value={accountNumber}
                                    onChange={(e) => setAccountNumber(e.target.value)}
                                    className="w-full h-10 px-3 border border-input rounded-lg bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/25"
                                    placeholder="e.g. 0002370420001807"
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Account Holder Title</label>
                                <input
                                    list="datalist-accountName"
                                    value={accountName}
                                    onChange={(e) => setAccountName(e.target.value)}
                                    className="w-full h-10 px-3 border border-input rounded-lg bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/25"
                                    placeholder="Company account title"
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Cheque Scan / Image</label>
                                <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => {
                                        if (e.target.files?.[0]) setPictureFile(e.target.files[0]);
                                    }}
                                    className="w-full text-sm p-2 border border-input rounded-lg bg-background file:mr-3 file:px-3 file:py-1 file:rounded-md file:border-0 file:bg-[#EFF6FF] file:text-[#1E3A8A] file:font-semibold file:text-xs"
                                />
                                {pictureUrl && !pictureFile && (
                                    <p className="text-xs text-muted-foreground mt-1.5">
                                        Current image attached.{" "}
                                        <a href={pictureUrl} target="_blank" rel="noreferrer" className="text-primary font-semibold underline">
                                            Preview scan
                                        </a>
                                    </p>
                                )}
                            </div>
                            <div className="sm:col-span-2 flex gap-2.5 justify-end pt-3 border-t border-border mt-1">
                                <button
                                    type="button"
                                    onClick={() => setIsFormOpen(false)}
                                    className="h-9 px-4 border border-border bg-card rounded-lg hover:bg-secondary text-xs font-semibold"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="h-9 px-5 btn-vermillion text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                    {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{isSubmitting ? "Saving..." : editingCheque ? "Update Cheque" : "Create Cheque"}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <DataTable
                data={filteredCheques}
                columns={columns}
                loading={isLoading}
                statusTabs={statusTabs}
                activeStatusTab={statusTab}
                onStatusTabChange={(k) => setStatusTab(k as any)}
                searchPlaceholder="Search cheque #, bank, or account title... (Press /)"
                exportFilename={false}
                densityStorageKey="fzp_cheques_density"
                defaultPageSize={10}
                onRowClick={(row) => handleViewLedger(row)}
                emptyTitle="No cheques registered"
                emptyDescription="Register a company bank cheque to link ARF fund releases and track remaining treasury balances."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => handleOpenForm()}
                        className="h-9 px-4 btn-vermillion text-xs inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Cheque</span>
                    </button>
                }
            />

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Cheque Record"
                description={
                    deleteTarget
                        ? `Are you sure you want to delete cheque ${deleteTarget.chequeNumber} (${deleteTarget.bankName || "Bank"})?`
                        : ""
                }
                confirmLabel="Delete Cheque"
                variant="destructive"
                loading={deleting}
                onConfirm={confirmDelete}
                onCancel={() => setDeleteTarget(null)}
            />
        </div>
    );
};

export default ManageChequesPage;
