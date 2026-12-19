import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    CheckCircle2,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { extractPlatformError, platformApi } from "./platformApi";
import {
    PlatformInvoiceDto,
    PlatformTenantSummary,
    formatPlatformDate,
    getInvoiceAmount,
    getInvoiceCurrency,
    getPresetFee,
    getTenantCurrency,
    getTenantFee,
} from "./platformTypes";
import { CURRENCY_OPTIONS, formatCompanyMoney } from "../utils/countryProfile";
import { RecordPaymentModal } from "./PlatformCompanyDetailPage";

const BILLING_STATUS_TABS = [
    { key: "all", label: "All Invoices" },
    { key: "Pending", label: "Pending" },
    { key: "Overdue", label: "Overdue" },
    { key: "Paid", label: "Paid" },
];

export const PlatformBillingPage: React.FC = () => {
    const [statusFilter, setStatusFilter] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [invoices, setInvoices] = useState<PlatformInvoiceDto[]>([]);
    const [loading, setLoading] = useState(true);

    const [showIssueModal, setShowIssueModal] = useState(false);
    const [payTarget, setPayTarget] = useState<PlatformInvoiceDto | null>(null);

    const loadInvoices = useCallback(async () => {
        setLoading(true);
        try {
            const list = await platformApi.listInvoices({
                status: statusFilter !== "all" ? statusFilter : undefined,
            });
            setInvoices(list);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load billing ledger."));
        } finally {
            setLoading(false);
        }
    }, [statusFilter]);

    useEffect(() => {
        loadInvoices();
    }, [loadInvoices]);

    const filteredInvoices = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return invoices;
        return invoices.filter((inv) => {
            const cName = (inv.companyName || inv.tenantName || "").toLowerCase();
            const pLabel = (inv.periodLabel || "").toLowerCase();
            const ref = (inv.paymentReference || "").toLowerCase();
            const invNo = (inv.invoiceNumber || `inv-${inv.id}`).toLowerCase();
            return (
                cName.includes(q) ||
                pLabel.includes(q) ||
                ref.includes(q) ||
                invNo.includes(q)
            );
        });
    }, [invoices, searchQuery]);

    // Totals are kept per currency (never mixed across currencies).
    const totals = useMemo(() => {
        const byCurrency: Record<string, { billed: number; paid: number; outstanding: number }> = {};
        for (const inv of filteredInvoices) {
            const cur = getInvoiceCurrency(inv);
            const amt = getInvoiceAmount(inv);
            const bucket = (byCurrency[cur] ??= { billed: 0, paid: 0, outstanding: 0 });
            bucket.billed += amt;
            const isPaid =
                (inv.status || "").toLowerCase() === "paid" || Boolean(inv.paidAt);
            if (isPaid) bucket.paid += amt;
            else bucket.outstanding += amt;
        }
        if (Object.keys(byCurrency).length === 0) {
            byCurrency.PKR = { billed: 0, paid: 0, outstanding: 0 };
        }
        return Object.entries(byCurrency)
            .sort(([a], [b]) => (a === "PKR" ? -1 : b === "PKR" ? 1 : a.localeCompare(b)))
            .map(([currency, v]) => ({ currency, ...v }));
    }, [filteredInvoices]);

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
                        Subscriptions & Multi-Currency Billing
                    </h1>
                    <p className="text-sm text-[#4a5565] mt-0.5">
                        Track subscription invoices and collections per currency across Stripe / Card, ACH / Wire, Bank Transfer, Raast, JazzCash, Easypaisa, and Cheque.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={loadInvoices}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] text-xs font-semibold text-[#364153] cursor-pointer"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Refresh</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowIssueModal(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white text-xs font-semibold cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Issue Invoice</span>
                    </button>
                </div>
            </div>

            {/* 3 Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 shadow-2xs">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#676767]">
                        Total Billed (Filtered)
                    </div>
                    <div className="text-2xl font-extrabold text-[#101828] mt-1">
                        {totals.map((t) => (
                            <div key={t.currency} data-testid={`billing-total-billed-${t.currency}`}>
                                {formatCompanyMoney(t.billed, t.currency)}
                            </div>
                        ))}
                    </div>
                </div>
                <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 shadow-2xs">
                    <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                        Settled / Collected
                    </div>
                    <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                        {totals.map((t) => (
                            <div key={t.currency} data-testid={`billing-total-paid-${t.currency}`}>
                                {formatCompanyMoney(t.paid, t.currency)}
                            </div>
                        ))}
                    </div>
                </div>
                <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 shadow-2xs">
                    <div className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                        Outstanding Receivable
                    </div>
                    <div className="text-2xl font-extrabold text-[#101828] mt-1">
                        {totals.map((t) => (
                            <div key={t.currency} data-testid={`billing-total-outstanding-${t.currency}`}>
                                {formatCompanyMoney(t.outstanding, t.currency)}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Filters Bar */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex flex-wrap items-center gap-1.5">
                    {BILLING_STATUS_TABS.map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setStatusFilter(tab.key)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                statusFilter === tab.key
                                    ? "bg-[#1f1f1f] text-white"
                                    : "bg-[#f5f5f5] text-[#4a5565] hover:text-[#101828]"
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="relative sm:w-80">
                    <Search className="w-4 h-4 text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by company, period, or reference..."
                        className="w-full rounded-lg border border-[#e5e7eb] pl-9 pr-8 py-1.5 text-xs focus:outline-none focus:border-[#e42b0c]"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8a8a8a] hover:text-[#101828]"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            </div>

            {/* Invoices Table */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-[#f5f5f5] border-b border-[#e5e7eb] text-[#4a5565] uppercase tracking-wider font-semibold">
                            <tr>
                                <th className="px-4 py-3">Invoice</th>
                                <th className="px-4 py-3">Company</th>
                                <th className="px-4 py-3">Period</th>
                                <th className="px-4 py-3">Amount</th>
                                <th className="px-4 py-3">Due Date</th>
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3">Payment Channel & Ref</th>
                                <th className="px-4 py-3 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5e7eb]">
                            {loading ? (
                                <tr>
                                    <td colSpan={8} className="py-14 text-center text-[#676767]">
                                        <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#e42b0c]" />
                                        Loading invoices...
                                    </td>
                                </tr>
                            ) : filteredInvoices.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="py-14 text-center text-[#676767]">
                                        No invoices match the selected filter.
                                    </td>
                                </tr>
                            ) : (
                                filteredInvoices.map((inv) => {
                                    const isPaid =
                                        (inv.status || "").toLowerCase() === "paid" ||
                                        Boolean(inv.paidAt);
                                    const isOverdue =
                                        !isPaid &&
                                        ((inv.status || "").toLowerCase() === "overdue" ||
                                            (inv.dueDate && new Date(inv.dueDate).getTime() < Date.now()));
                                    const cName =
                                        inv.companyName ||
                                        inv.tenantName ||
                                        `Company #${inv.tenantId}`;

                                    return (
                                        <tr key={inv.id} className="hover:bg-[#f5f5f5]/60">
                                            <td className="px-4 py-3 font-mono font-semibold text-[#101828]">
                                                {inv.invoiceNumber || `INV-${inv.id}`}
                                            </td>
                                            <td className="px-4 py-3">
                                                <Link
                                                    to={`/platform/companies/${inv.tenantId}`}
                                                    className="font-bold text-[#101828] hover:text-[#e42b0c]"
                                                >
                                                    {cName}
                                                </Link>
                                            </td>
                                            <td className="px-4 py-3 text-[#364153]">
                                                {inv.periodLabel}
                                            </td>
                                            <td className="px-4 py-3 font-bold text-[#101828]">
                                                {formatCompanyMoney(getInvoiceAmount(inv), getInvoiceCurrency(inv))}
                                            </td>
                                            <td className="px-4 py-3 text-[#364153]">
                                                {formatPlatformDate(inv.dueDate)}
                                            </td>
                                            <td className="px-4 py-3">
                                                {isPaid ? (
                                                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold uppercase">
                                                        PAID
                                                    </span>
                                                ) : isOverdue ? (
                                                    <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-[10px] font-bold uppercase">
                                                        OVERDUE
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold uppercase">
                                                        {inv.status || "PENDING"}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-[#4a5565]">
                                                {isPaid ? (
                                                    <div>
                                                        <span className="font-semibold text-[#101828]">
                                                            {inv.paymentMethod || "Paid"}
                                                        </span>
                                                        {inv.paymentReference && (
                                                            <span className="font-mono text-[11px] ml-1.5">
                                                                ({inv.paymentReference})
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[#8a8a8a]">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {!isPaid ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPayTarget(inv)}
                                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                                                    >
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                        <span>Record Payment</span>
                                                    </button>
                                                ) : (
                                                    <span className="text-emerald-700 font-semibold">
                                                        Paid {formatPlatformDate(inv.paidAt)}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Issue Global Invoice Modal */}
            {showIssueModal && (
                <GlobalIssueInvoiceModal
                    onClose={() => setShowIssueModal(false)}
                    onCreated={() => {
                        setShowIssueModal(false);
                        loadInvoices();
                    }}
                />
            )}

            {/* Record Payment Modal */}
            {payTarget && (
                <RecordPaymentModal
                    invoice={payTarget}
                    onClose={() => setPayTarget(null)}
                    onPaid={() => {
                        setPayTarget(null);
                        loadInvoices();
                    }}
                />
            )}
        </div>
    );
};

const GlobalIssueInvoiceModal: React.FC<{
    onClose: () => void;
    onCreated: () => void;
}> = ({ onClose, onCreated }) => {
    const [tenants, setTenants] = useState<PlatformTenantSummary[]>([]);
    const [loadingTenants, setLoadingTenants] = useState(true);
    const [tenantId, setTenantId] = useState<number>(0);

    const now = new Date();
    const [periodLabel, setPeriodLabel] = useState(
        now.toLocaleDateString("en-US", { month: "long", year: "numeric" })
    );
    const [currency, setCurrency] = useState("PKR");
    const [amount, setAmount] = useState(getPresetFee("Growth", "PK"));
    const [dueDate, setDueDate] = useState(
        new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    );
    const [notes, setNotes] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        platformApi
            .listTenants({ status: "all", page: 1, pageSize: 200 })
            .then((res) => {
                const activeList = res.items.filter((t) => !t.deletedAt);
                setTenants(activeList);
                if (activeList.length > 0) {
                    setTenantId(activeList[0].id);
                    setCurrency(getTenantCurrency(activeList[0]));
                    setAmount(getTenantFee(activeList[0]) || getPresetFee("Growth", activeList[0].countryCode));
                }
            })
            .catch(() => {})
            .finally(() => setLoadingTenants(false));
    }, []);

    const handleTenantChange = (nextId: number) => {
        setTenantId(nextId);
        const found = tenants.find((t) => t.id === nextId);
        if (found) {
            setCurrency(getTenantCurrency(found));
            const fee = getTenantFee(found);
            if (fee) setAmount(fee);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!tenantId) {
            toast.error("Please select a company.");
            return;
        }
        setSaving(true);
        try {
            await platformApi.createInvoice({
                tenantId,
                periodLabel: periodLabel.trim(),
                currency,
                amount: Number(amount) || 0,
                amountPkr: Number(amount) || 0,
                dueDate: new Date(`${dueDate}T23:59:59Z`).toISOString(),
                notes: notes.trim() || undefined,
            });
            toast.success("Invoice issued.");
            onCreated();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to issue invoice."));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
            <form
                onSubmit={handleSubmit}
                className="bg-white border border-[#e5e7eb] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl text-xs"
            >
                <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#101828]">Issue New Invoice</h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Company *</label>
                    {loadingTenants ? (
                        <div className="py-2 text-[#676767]">Loading companies...</div>
                    ) : (
                        <select
                            required
                            value={tenantId}
                            onChange={(e) => handleTenantChange(Number(e.target.value))}
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                        >
                            {tenants.map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.companyName} (#{t.id} · {formatCompanyMoney(getTenantFee(t), getTenantCurrency(t))})
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Period Label *</label>
                    <input
                        type="text"
                        required
                        value={periodLabel}
                        onChange={(e) => setPeriodLabel(e.target.value)}
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Currency *</label>
                        <select
                            data-testid="invoice-currency-select"
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value)}
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                        >
                            {CURRENCY_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Amount ({currency}) *</label>
                        <input
                            data-testid="invoice-amount-input"
                            type="number"
                            required
                            min={1}
                            step="0.01"
                            value={amount}
                            onChange={(e) => setAmount(Number(e.target.value))}
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-bold focus:outline-none focus:border-[#e42b0c]"
                        />
                    </div>
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Due Date *</label>
                        <input
                            type="date"
                            required
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                        />
                    </div>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Notes</label>
                    <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional payment instructions..."
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg border border-[#e5e7eb] font-semibold text-[#364153]"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving || !tenantId}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                    >
                        {saving ? "Issuing..." : "Issue Invoice"}
                    </button>
                </div>
            </form>
        </div>
    );
};
