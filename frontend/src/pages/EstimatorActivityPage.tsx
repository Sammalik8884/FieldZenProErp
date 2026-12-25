import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { useAuth } from "../auth/AuthContext";
import { EstimatorActivityChart } from "../components/dashboard/EstimatorActivityChart";
import { getEstimatorsActivity, EstimatorActivityResponse } from "../services/dashboardService";
import { quotationService } from "../services/quotationService";
import {
    Calendar,
    RefreshCw,
    FileText,
    CheckCircle2,
    Clock,
    X,
    Loader2,
    ChevronLeft,
    ChevronRight,
    Search,
    CheckCheck,
} from "lucide-react";
import { format, subDays, subMonths, subYears } from "date-fns";
import { PageHeader } from "../components/ui/PageHeader";
import { StatCard } from "../components/dashboard/StatCard";

interface EstimatorQuoteCardProps {
    summary: EstimatorActivityResponse["estimatorsSummary"][number];
    onViewQuote: (quoteId: number) => void;
}

const EstimatorQuoteCard: React.FC<EstimatorQuoteCardProps> = ({ summary, onViewQuote }) => {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [quoteSearch, setQuoteSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<string>("all");

    useEffect(() => {
        setPage(1);
    }, [summary.estimatorId, quoteSearch, statusFilter, pageSize]);

    const filteredQuotes = useMemo(() => {
        return (summary.quoteActivityDetails || []).filter((q) => {
            if (statusFilter !== "all" && (q.status || "").toLowerCase() !== statusFilter) return false;
            if (quoteSearch.trim()) {
                return (q.quoteNumber || "").toLowerCase().includes(quoteSearch.trim().toLowerCase());
            }
            return true;
        });
    }, [summary.quoteActivityDetails, quoteSearch, statusFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredQuotes.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const pagedQuotes = useMemo(
        () => filteredQuotes.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredQuotes, safePage, pageSize]
    );

    const completionPct =
        summary.assignedQuotesCount > 0
            ? Math.round((summary.madeQuotesCount / summary.assignedQuotesCount) * 100)
            : 0;

    return (
        <div className="orderful-card overflow-hidden">
            <div className="p-5 border-b border-border bg-muted/30 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-lg font-extrabold text-foreground">{summary.estimatorName}</h2>
                        <span className="bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] px-2.5 py-0.5 rounded-md text-xs font-bold">
                            {completionPct}% Completion
                        </span>
                    </div>
                    <div className="text-muted-foreground text-xs sm:text-sm flex flex-wrap gap-4 mt-1.5 font-medium">
                        <span>
                            Assigned: <strong className="text-foreground">{summary.assignedQuotesCount}</strong>
                        </span>
                        <span>
                            Created: <strong className="text-foreground">{summary.madeQuotesCount}</strong>
                        </span>
                        <span>
                            Pending: <strong className="text-amber-700">{summary.pendingQuotesCount}</strong>
                        </span>
                        <span>
                            Approved: <strong className="text-emerald-700">{summary.approvedQuotesCount}</strong>
                        </span>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <div className="px-3 py-1.5 rounded-lg bg-card border border-border text-xs">
                        <span className="text-muted-foreground block">Local Lines</span>
                        <span className="font-bold text-[#1E3A8A] tabular-nums">
                            Supply {summary.localSupplyLines} · Install {summary.localInstallLines}
                        </span>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-card border border-border text-xs">
                        <span className="text-muted-foreground block">Imported Lines</span>
                        <span className="font-bold text-emerald-700 tabular-nums">
                            Supply {summary.importedSupplyLines} · Install {summary.importedInstallLines}
                        </span>
                    </div>
                </div>
            </div>

            {/* Search & Status Filter Toolbar */}
            <div className="px-5 py-3 border-b border-border bg-card flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                        { key: "all", label: `All (${summary.quoteActivityDetails.length})` },
                        { key: "approved", label: "Approved" },
                        { key: "pendingapproval", label: "Pending Approval" },
                        { key: "draft", label: "Draft" },
                    ].map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => setStatusFilter(t.key)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                statusFilter === t.key
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-secondary text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-2">
                    <div className="relative w-full sm:w-56">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                            type="text"
                            value={quoteSearch}
                            onChange={(e) => setQuoteSearch(e.target.value)}
                            placeholder="Filter quote #..."
                            className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/25"
                        />
                    </div>
                    <select
                        value={pageSize}
                        onChange={(e) => setPageSize(Number(e.target.value))}
                        className="h-8 px-2 rounded-lg border border-input bg-background text-xs font-semibold"
                        aria-label="Rows per page"
                    >
                        <option value={10}>10 / page</option>
                        <option value={25}>25 / page</option>
                        <option value={50}>50 / page</option>
                    </select>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                    <thead className="text-xs font-bold text-muted-foreground bg-secondary/50 uppercase border-b border-border">
                        <tr>
                            <th className="px-5 py-3">Quote #</th>
                            <th className="px-5 py-3">Date</th>
                            <th className="px-5 py-3">Status</th>
                            <th className="px-5 py-3 text-right">Total Lines</th>
                            <th className="px-5 py-3 text-right">Local Supply</th>
                            <th className="px-5 py-3 text-right">Imp. Supply</th>
                            <th className="px-5 py-3 text-right">Local Install</th>
                            <th className="px-5 py-3 text-right">Imp. Install</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {pagedQuotes.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="px-6 py-8 text-center text-muted-foreground text-sm">
                                    No quotes match the current filter in this period.
                                </td>
                            </tr>
                        ) : (
                            pagedQuotes.map((q) => (
                                <tr key={q.quoteId} className="hover:bg-muted/25 transition-colors">
                                    <td className="px-5 py-3 font-medium whitespace-nowrap">
                                        <button
                                            type="button"
                                            onClick={() => onViewQuote(q.quoteId)}
                                            className="font-mono text-xs sm:text-sm text-primary hover:underline font-bold focus:outline-none"
                                            title="Inspect quotation summary"
                                        >
                                            {q.quoteNumber}
                                        </button>
                                    </td>
                                    <td className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                                        {q.createdAt ? format(new Date(q.createdAt), "dd MMM yyyy") : "—"}
                                    </td>
                                    <td className="px-5 py-3 whitespace-nowrap">
                                        <span
                                            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                                                q.status === "Approved"
                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                    : q.status === "PendingApproval"
                                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                                    : "bg-secondary text-foreground border-border"
                                            }`}
                                        >
                                            {q.status === "PendingApproval" ? "Pending Approval" : q.status}
                                        </span>
                                    </td>
                                    <td className="px-5 py-3 text-right font-bold tabular-nums">{q.totalLineItems}</td>
                                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                                        {q.localSupplyLines}
                                    </td>
                                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                                        {q.importedSupplyLines}
                                    </td>
                                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                                        {q.localInstallLines}
                                    </td>
                                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                                        {q.importedInstallLines}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination Footer */}
            {filteredQuotes.length > 0 && (
                <div className="px-5 py-3 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-muted-foreground font-medium">
                        Showing{" "}
                        <strong className="text-foreground">
                            {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredQuotes.length)}
                        </strong>{" "}
                        of <strong className="text-foreground">{filteredQuotes.length}</strong> quotes
                    </span>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-40 inline-flex items-center gap-1 font-semibold"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Prev</span>
                        </button>
                        <span className="px-2.5 font-bold text-foreground tabular-nums">
                            Page {safePage} of {totalPages}
                        </span>
                        <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-40 inline-flex items-center gap-1 font-semibold"
                        >
                            <span>Next</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export const EstimatorActivityPage: React.FC = () => {
    const { user } = useAuth();
    const [activity, setActivity] = useState<EstimatorActivityResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [lastRefresh, setLastRefresh] = useState(new Date());

    // Default to Last 30 Days for instant initial render; users can switch to 6 Months / 1 Year / All Time anytime
    const [dateRange, setDateRange] = useState<"30days" | "6months" | "1year" | "all" | "custom">("6months");
    const [customStartDate, setCustomStartDate] = useState(format(subMonths(new Date(), 1), "yyyy-MM-dd"));
    const [customEndDate, setCustomEndDate] = useState(format(new Date(), "yyyy-MM-dd"));

    const [estimatorId, setEstimatorId] = useState<string>("");
    const [estimators, setEstimators] = useState<any[]>([]);

    const [selectedQuoteDetails, setSelectedQuoteDetails] = useState<any>(null);
    const [isQuoteLoading, setIsQuoteLoading] = useState(false);

    // Estimator cards pagination when viewing many estimators
    const [estimatorPage, setEstimatorPage] = useState(1);
    const ESTIMATORS_PER_PAGE = 5;

    const handleViewQuoteDetails = async (quoteId: number) => {
        setIsQuoteLoading(true);
        setSelectedQuoteDetails({ loading: true });
        try {
            const data = await quotationService.getQuotationById(quoteId);
            setSelectedQuoteDetails(data);
        } catch {
            toast.error("Failed to load quote details");
            setSelectedQuoteDetails(null);
        } finally {
            setIsQuoteLoading(false);
        }
    };

    const fetchActivity = async () => {
        try {
            setLoading(true);
            let startDate = "";
            let endDate = "";
            const today = new Date();

            if (dateRange === "30days") {
                startDate = format(subDays(today, 30), "yyyy-MM-dd");
                endDate = format(today, "yyyy-MM-dd");
            } else if (dateRange === "6months") {
                startDate = format(subMonths(today, 6), "yyyy-MM-dd");
                endDate = format(today, "yyyy-MM-dd");
            } else if (dateRange === "1year") {
                startDate = format(subYears(today, 1), "yyyy-MM-dd");
                endDate = format(today, "yyyy-MM-dd");
            } else if (dateRange === "custom") {
                startDate = customStartDate;
                endDate = customEndDate;
            } else if (dateRange === "all") {
                startDate = "2000-01-01";
                endDate = "2100-01-01";
            }

            const res = await getEstimatorsActivity(
                startDate ? new Date(startDate) : undefined,
                endDate ? new Date(endDate) : undefined,
                estimatorId || undefined
            ).catch(() => null);

            if (res) setActivity(res);
            setEstimatorPage(1);
            setLastRefresh(new Date());
        } catch (e) {
            console.error("Activity fetch failed", e);
        } finally {
            setLoading(false);
        }
    };

    const fetchFilters = async () => {
        try {
            const authService = (await import("../services/authService")).authService;
            const usersData = await authService.getUsers().catch(() => []);
            setEstimators(
                usersData.filter((u: any) => u.roles?.includes("Estimation") || u.roles?.includes("Estimator"))
            );
        } catch (e) {
            console.error("Filter fetch failed", e);
        }
    };

    useEffect(() => {
        if (user?.roles?.includes("CEO") || user?.roles?.includes("Project Director")) {
            fetchFilters();
        }
    }, [user]);

    useEffect(() => {
        if (user?.roles?.includes("CEO") || user?.roles?.includes("Project Director")) {
            fetchActivity();
        }
    }, [dateRange, estimatorId, user]);

    const summaries = activity?.estimatorsSummary || [];
    const totalAssigned = summaries.reduce((acc, curr) => acc + curr.assignedQuotesCount, 0);
    const totalMade = summaries.reduce((acc, curr) => acc + curr.madeQuotesCount, 0);
    const totalPending = summaries.reduce((acc, curr) => acc + curr.pendingQuotesCount, 0);
    const totalApproved = summaries.reduce((acc, curr) => acc + curr.approvedQuotesCount, 0);

    const totalEstimatorPages = Math.max(1, Math.ceil(summaries.length / ESTIMATORS_PER_PAGE));
    const visibleEstimators = summaries.slice(
        (estimatorPage - 1) * ESTIMATORS_PER_PAGE,
        estimatorPage * ESTIMATORS_PER_PAGE
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto pb-20 space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Estimations & Billing"
                title="Estimator Activity"
                subtitle="Monitor BOQ quote assignments, turnaround throughput, and local vs. imported line-item breakdowns."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={estimatorId}
                            onChange={(e) => setEstimatorId(e.target.value)}
                            className="h-10 bg-card text-foreground text-xs sm:text-sm font-semibold border border-input rounded-lg px-3 focus:outline-none focus:ring-2 focus:ring-primary/25"
                        >
                            <option value="">All Estimators</option>
                            {estimators.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.fullName}
                                </option>
                            ))}
                        </select>

                        <div className="flex items-center h-10 bg-card border border-input rounded-lg px-2.5 gap-1.5">
                            <Calendar size={14} className="text-primary shrink-0" />
                            <select
                                value={dateRange}
                                onChange={(e) => setDateRange(e.target.value as any)}
                                className="bg-transparent text-foreground text-xs sm:text-sm font-semibold focus:outline-none cursor-pointer pr-1"
                            >
                                <option value="30days">Last 30 Days</option>
                                <option value="6months">Last 6 Months</option>
                                <option value="1year">Last 1 Year</option>
                                <option value="all">All Time</option>
                                <option value="custom">Custom Range</option>
                            </select>
                        </div>

                        {dateRange === "custom" && (
                            <div className="flex items-center gap-2 flex-wrap">
                                <input
                                    type="date"
                                    value={customStartDate}
                                    onChange={(e) => setCustomStartDate(e.target.value)}
                                    className="h-10 bg-card border border-input text-xs rounded-lg px-2.5"
                                />
                                <span className="text-muted-foreground text-xs">to</span>
                                <input
                                    type="date"
                                    value={customEndDate}
                                    onChange={(e) => setCustomEndDate(e.target.value)}
                                    className="h-10 bg-card border border-input text-xs rounded-lg px-2.5"
                                />
                                <button
                                    type="button"
                                    onClick={fetchActivity}
                                    className="h-10 btn-vermillion px-3.5 text-xs"
                                >
                                    Apply
                                </button>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={fetchActivity}
                            className="h-10 inline-flex items-center gap-2 text-xs font-semibold text-foreground bg-card border border-border hover:bg-secondary px-3 rounded-lg transition-colors"
                        >
                            <RefreshCw size={13} className={`text-primary ${loading ? "animate-spin" : ""}`} />
                            <span>
                                {lastRefresh.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                        </button>
                    </div>
                }
            />

            {/* Metrics Ribbon */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Assigned Quotes"
                    value={loading ? "..." : totalAssigned}
                    subtitle="BOQ leads assigned in period"
                    icon={FileText}
                    accentColor="blue"
                />
                <StatCard
                    title="Created Quotes"
                    value={loading ? "..." : totalMade}
                    subtitle="Converted into formal quotes"
                    icon={CheckCircle2}
                    accentColor="emerald"
                    trend={totalMade > 0 ? "up" : "neutral"}
                    trendLabel={totalAssigned > 0 ? `${Math.round((totalMade / totalAssigned) * 100)}% done` : "0%"}
                />
                <StatCard
                    title="Pending Quotes"
                    value={loading ? "..." : totalPending}
                    subtitle="Awaiting estimator takeoff"
                    icon={Clock}
                    accentColor="amber"
                />
                <StatCard
                    title="Approved Quotes"
                    value={loading ? "..." : totalApproved}
                    subtitle="Management approved bids"
                    icon={CheckCheck}
                    accentColor="indigo"
                />
            </div>

            {loading ? (
                <div className="space-y-4">
                    <div className="h-64 rounded-xl bg-card border border-border animate-pulse" />
                    <div className="h-56 rounded-xl bg-card border border-border animate-pulse" />
                </div>
            ) : activity ? (
                <div className="space-y-6">
                    <EstimatorActivityChart estimatorsSummary={summaries} />

                    <div className="space-y-6">
                        {visibleEstimators.map((summary) => (
                            <EstimatorQuoteCard
                                key={summary.estimatorId}
                                summary={summary}
                                onViewQuote={handleViewQuoteDetails}
                            />
                        ))}
                    </div>

                    {summaries.length > ESTIMATORS_PER_PAGE && (
                        <div className="orderful-card px-5 py-3 flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">
                                Estimator Group{" "}
                                <strong className="text-foreground">
                                    {estimatorPage} of {totalEstimatorPages}
                                </strong>{" "}
                                ({summaries.length} estimators)
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={estimatorPage <= 1}
                                    onClick={() => setEstimatorPage((p) => Math.max(1, p - 1))}
                                    className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-40 font-semibold"
                                >
                                    Previous Estimators
                                </button>
                                <button
                                    type="button"
                                    disabled={estimatorPage >= totalEstimatorPages}
                                    onClick={() => setEstimatorPage((p) => Math.min(totalEstimatorPages, p + 1))}
                                    className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-40 font-semibold"
                                >
                                    Next Estimators
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            ) : null}

            {/* Quote Details Modal */}
            {selectedQuoteDetails &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
                        onMouseDown={(e) => {
                            if (e.target === e.currentTarget) setSelectedQuoteDetails(null);
                        }}
                    >
                        <div className="bg-card border border-border rounded-xl elevation-2 w-full max-w-xl flex flex-col max-h-[90vh] overflow-hidden">
                            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30 shrink-0">
                                <h3 className="text-base font-bold flex items-center gap-2 text-foreground">
                                    <FileText className="h-4 w-4 text-primary" />
                                    <span>
                                        {selectedQuoteDetails.loading
                                            ? "Loading Quotation..."
                                            : selectedQuoteDetails.quoteNumber}
                                    </span>
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setSelectedQuoteDetails(null)}
                                    className="p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground rounded-lg transition-colors"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <div className="p-6 overflow-y-auto flex-1">
                                {isQuoteLoading || selectedQuoteDetails.loading ? (
                                    <div className="flex flex-col items-center justify-center h-40 space-y-3">
                                        <Loader2 className="h-7 w-7 animate-spin text-primary" />
                                        <p className="text-sm text-muted-foreground">Fetching quotation details...</p>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="p-4 rounded-xl bg-secondary/40 border border-border">
                                                <div className="text-[11px] text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                                                    Client Name
                                                </div>
                                                <div className="font-semibold text-foreground">
                                                    {selectedQuoteDetails.customerName}
                                                </div>
                                            </div>
                                            <div className="p-4 rounded-xl bg-secondary/40 border border-border">
                                                <div className="text-[11px] text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                                                    Status
                                                </div>
                                                <span
                                                    className={`inline-flex px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                                                        selectedQuoteDetails.status === "Approved"
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            : "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]"
                                                    }`}
                                                >
                                                    {selectedQuoteDetails.status}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="p-4 rounded-xl bg-secondary/40 border border-border">
                                                <div className="text-[11px] text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                                                    Created Date
                                                </div>
                                                <div className="font-semibold text-sm flex items-center gap-2">
                                                    <Calendar className="h-4 w-4 text-primary" />
                                                    <span>
                                                        {format(new Date(selectedQuoteDetails.createdAt), "dd MMM yyyy")}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="p-4 rounded-xl bg-secondary/40 border border-border">
                                                <div className="text-[11px] text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                                                    Revision
                                                </div>
                                                <div className="font-semibold text-sm flex items-center gap-2">
                                                    <RefreshCw className="h-4 w-4 text-primary" />
                                                    <span>Revision {selectedQuoteDetails.revisionNumber}</span>
                                                </div>
                                            </div>
                                        </div>

                                        {selectedQuoteDetails.quoteHeadline && (
                                            <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE]">
                                                <div className="text-[11px] text-[#1E3A8A] mb-1 uppercase tracking-wider font-bold">
                                                    Headline / Subject
                                                </div>
                                                <div className="font-semibold text-sm text-foreground">
                                                    {selectedQuoteDetails.quoteHeadline}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="px-6 py-3.5 border-t border-border bg-muted/20 shrink-0 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => setSelectedQuoteDetails(null)}
                                    className="h-9 px-5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold transition-colors"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default EstimatorActivityPage;
