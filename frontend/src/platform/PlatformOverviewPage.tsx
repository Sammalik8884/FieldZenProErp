import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    AlertTriangle,
    ArrowRight,
    Banknote,
    Building2,
    Clock,
    Loader2,
    RefreshCw,
    ScrollText,
    TrendingUp,
    Users,
} from "lucide-react";
import toast from "react-hot-toast";
import { extractPlatformError, platformApi } from "./platformApi";
import { formatCompanyMoney, getCountryProfile } from "../utils/countryProfile";
import {
    PlatformOverviewDto,
    formatPlatformDate,
    formatPlatformDateTime,
    getDaysUntil,
    getTenantCurrency,
    getTenantFee,
    normalizeCurrencyTotals,
} from "./platformTypes";

export const PlatformOverviewPage: React.FC = () => {
    const [overview, setOverview] = useState<PlatformOverviewDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const loadOverview = useCallback(async (silent = false) => {
        if (silent) setRefreshing(true);
        else setLoading(true);

        try {
            const data = await platformApi.getOverview();
            setOverview(data);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load platform overview."));
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadOverview();
    }, [loadOverview]);

    if (loading && !overview) {
        return (
            <div className="flex items-center justify-center py-24 text-[#4a5565] text-sm gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
                <span>Loading Platform Telemetry...</span>
            </div>
        );
    }

    const stats = overview || {
        totalCompanies: 0,
        activeCompanies: 0,
        trialCompanies: 0,
        suspendedCompanies: 0,
        deletedCompanies: 0,
        expiringSoonCompanies: 0,
        totalActiveUsers: 0,
        mrrPkr: 0,
        collectedThisMonthPkr: 0,
        overdueInvoicesCount: 0,
        recentAudit: [],
        expiringTenants: [],
    };

    const mrrBreakdown = normalizeCurrencyTotals(stats.mrrByCurrency, stats.mrrPkr);
    const collectedBreakdown = normalizeCurrencyTotals(
        stats.collectedThisMonthByCurrency,
        stats.collectedThisMonthPkr
    );

    return (
        <div className="space-y-6">
            {/* Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
                        Executive Command Overview
                    </h1>
                    <p className="text-sm text-[#4a5565] mt-0.5">
                        Global multi-tenant subscription telemetry, multi-currency recurring revenue, and workspace health.
                    </p>
                </div>

                <div className="flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={() => loadOverview(true)}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:bg-[#F8FAFC] text-xs font-semibold text-[#364153] cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                    </button>
                    <Link
                        to="/platform/companies"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-xs font-semibold transition-colors"
                    >
                        <span>Manage Companies</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                </div>
            </div>

            {/* 4 Primary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {/* KPI 1: Active Companies / Total */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#4a5565]">
                        <span>Active Companies</span>
                        <Building2 className="w-4 h-4 text-[#0F172A]" />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <span className="text-3xl font-extrabold tracking-tight text-[#0F172A]">
                            {stats.activeCompanies}
                        </span>
                        <span className="text-sm font-medium text-[#676767]">
                            / {stats.totalCompanies} total
                        </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                        {stats.trialCompanies > 0 && (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                                {stats.trialCompanies} Trial
                            </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            {stats.suspendedCompanies} Suspended
                        </span>
                        {stats.deletedCompanies > 0 && (
                            <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                                {stats.deletedCompanies} Trash
                            </span>
                        )}
                    </div>
                </div>

                {/* KPI 2: Active Users Across Companies */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#4a5565]">
                        <span>Active Workspace Users</span>
                        <Users className="w-4 h-4 text-[#0F172A]" />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <span className="text-3xl font-extrabold tracking-tight text-[#0F172A]">
                            {(stats.totalActiveUsers ?? 0).toLocaleString()}
                        </span>
                        <span className="text-xs text-[#676767]">licensed seats</span>
                    </div>
                    <div className="mt-3 text-xs text-[#4a5565]">
                        {stats.expiringSoonCompanies > 0 ? (
                            <span className="text-amber-700 font-medium">
                                {stats.expiringSoonCompanies} company subscription(s) expiring soon
                            </span>
                        ) : (
                            <span>All active subscriptions healthy</span>
                        )}
                    </div>
                </div>

                {/* KPI 3: Monthly Recurring Revenue */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#4a5565]">
                        <span>Monthly Recurring (MRR)</span>
                        <TrendingUp className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="mt-3 space-y-1">
                        {mrrBreakdown.map((entry, idx) => (
                            <div
                                key={entry.currency}
                                className={
                                    idx === 0
                                        ? "text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A]"
                                        : "text-sm font-bold text-[#364153]"
                                }
                            >
                                {formatCompanyMoney(entry.amount, entry.currency)}
                            </div>
                        ))}
                    </div>
                    <div className="mt-3 text-xs text-[#4a5565]">
                        Contracted monthly recurring value by billing currency
                    </div>
                </div>

                {/* KPI 4: Collected This Month & Overdue */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#4a5565]">
                        <span>Collected This Month</span>
                        <Banknote className="w-4 h-4 text-[#0F172A]" />
                    </div>
                    <div className="mt-3 space-y-1">
                        {collectedBreakdown.map((entry, idx) => (
                            <div
                                key={entry.currency}
                                className={
                                    idx === 0
                                        ? "text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A]"
                                        : "text-sm font-bold text-[#364153]"
                                }
                            >
                                {formatCompanyMoney(entry.amount, entry.currency)}
                            </div>
                        ))}
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs">
                        {stats.overdueInvoicesCount > 0 ? (
                            <Link
                                to="/platform/billing"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-semibold hover:bg-red-100"
                            >
                                <AlertTriangle className="w-3 h-3" />
                                <span>{stats.overdueInvoicesCount} Overdue Invoice(s)</span>
                            </Link>
                        ) : (
                            <span className="text-emerald-700 font-medium">0 overdue invoices</span>
                        )}
                        <Link to="/platform/billing" className="text-[#1E3A8A] font-semibold hover:underline">
                            Ledger →
                        </Link>
                    </div>
                </div>
            </div>

            {/* Bottom Split: Expiring Soon Table + Recent Audit Feed */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Expiring Soon Companies (7 cols) */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden shadow-2xs flex flex-col">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-amber-600" />
                            <h2 className="text-sm font-bold text-[#0F172A]">
                                Expiring Soon Companies
                            </h2>
                            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 text-xs font-bold text-[#364153]">
                                {stats.expiringTenants?.length ?? 0}
                            </span>
                        </div>
                        <Link
                            to="/platform/companies?status=expiring"
                            className="text-xs font-semibold text-[#1E3A8A] hover:underline"
                        >
                            View All →
                        </Link>
                    </div>

                    <div className="overflow-x-auto flex-1">
                        {stats.expiringTenants && stats.expiringTenants.length > 0 ? (
                            <table className="w-full text-left text-xs">
                                <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[#4a5565] uppercase tracking-wider font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">Company</th>
                                        <th className="px-4 py-3">Plan & Fee</th>
                                        <th className="px-4 py-3">Expires</th>
                                        <th className="px-4 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#e5e7eb]">
                                    {stats.expiringTenants.map((t) => {
                                        const days = getDaysUntil(t.subscriptionExpiresAt);
                                        return (
                                            <tr key={t.id} className="hover:bg-[#F8FAFC]/60">
                                                <td className="px-4 py-3">
                                                    <div className="font-semibold text-[#0F172A]">
                                                        {t.companyName}
                                                    </div>
                                                    <div className="text-[11px] text-[#676767]">
                                                        {t.city || getCountryProfile(t.countryCode).name} · {t.activeUsersCount}/{t.maxUsers} seats
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="font-semibold text-[#0F172A]">
                                                        {t.planTier}
                                                    </span>
                                                    <div className="text-[11px] text-[#676767]">
                                                        {formatCompanyMoney(getTenantFee(t), getTenantCurrency(t))}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="font-medium text-[#0F172A]">
                                                        {formatPlatformDate(t.subscriptionExpiresAt)}
                                                    </div>
                                                    {days !== null && (
                                                        <span
                                                            className={`inline-block mt-0.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                                                days <= 3
                                                                    ? "bg-red-100 text-red-800"
                                                                    : "bg-amber-100 text-amber-800"
                                                            }`}
                                                        >
                                                            {days < 0
                                                                ? `${Math.abs(days)}d overdue`
                                                                : `${days}d left`}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <Link
                                                        to={`/platform/companies/${t.id}`}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-[#F8FAFC] font-semibold text-[#0F172A]"
                                                    >
                                                        Manage
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        ) : (
                            <div className="py-12 px-4 text-center text-xs text-[#676767]">
                                No companies have subscriptions expiring in the immediate window.
                            </div>
                        )}
                    </div>
                </div>

                {/* Recent Platform Audit Feed (5 cols) */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden shadow-2xs flex flex-col">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <ScrollText className="w-4 h-4 text-[#0F172A]" />
                            <h2 className="text-sm font-bold text-[#0F172A]">
                                Recent Platform Audit
                            </h2>
                        </div>
                        <Link
                            to="/platform/audit"
                            className="text-xs font-semibold text-[#1E3A8A] hover:underline"
                        >
                            Full Audit →
                        </Link>
                    </div>

                    <div className="divide-y divide-[#e5e7eb] max-h-[420px] overflow-y-auto">
                        {stats.recentAudit && stats.recentAudit.length > 0 ? (
                            stats.recentAudit.map((entry, idx) => {
                                const actor =
                                    entry.actorEmail ||
                                    entry.ownerEmail ||
                                    entry.performedBy ||
                                    "Platform Owner";
                                const company = entry.companyName || entry.tenantName;
                                const detail = entry.details || entry.reason;
                                const ts = entry.createdAt || entry.timestamp;

                                return (
                                    <div key={entry.id ?? idx} className="px-5 py-3.5 text-xs space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="px-2 py-0.5 rounded bg-[#F8FAFC] border border-slate-200 font-mono text-[11px] font-bold text-[#0F172A]">
                                                {entry.action}
                                            </span>
                                            <span className="text-[11px] text-[#8a8a8a] shrink-0">
                                                {formatPlatformDateTime(ts)}
                                            </span>
                                        </div>
                                        <div className="text-[#364153]">
                                            <span className="font-semibold text-[#0F172A]">{actor}</span>
                                            {company ? (
                                                <>
                                                    {" "}
                                                    →{" "}
                                                    {entry.tenantId ? (
                                                        <Link
                                                            to={`/platform/companies/${entry.tenantId}`}
                                                            className="font-semibold text-[#1E3A8A] hover:underline"
                                                        >
                                                            {company}
                                                        </Link>
                                                    ) : (
                                                        <span className="font-semibold">{company}</span>
                                                    )}
                                                </>
                                            ) : entry.tenantId ? (
                                                <>
                                                    {" "}
                                                    →{" "}
                                                    <Link
                                                        to={`/platform/companies/${entry.tenantId}`}
                                                        className="font-semibold text-[#1E3A8A] hover:underline"
                                                    >
                                                        Tenant #{entry.tenantId}
                                                    </Link>
                                                </>
                                            ) : null}
                                        </div>
                                        {detail && (
                                            <p className="text-[11px] text-[#676767] line-clamp-2">
                                                {detail}
                                            </p>
                                        )}
                                    </div>
                                );
                            })
                        ) : (
                            <div className="py-12 px-4 text-center text-xs text-[#676767]">
                                No recent platform audit events recorded yet.
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
