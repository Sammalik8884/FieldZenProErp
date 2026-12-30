import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { PremiumChart } from "../components/dashboard/PremiumChart";
import { StatCard } from "../components/dashboard/StatCard";
import { SystemSetupGuide } from "../components/SystemSetupGuide";
import { PageHeader } from "../components/ui/PageHeader";
import { apiClient } from "../services/apiClient";
import {
    AlertTriangle,
    RefreshCw,
    Calendar,
    Zap,
    Search,
    Plus,
    DollarSign,
    Receipt,
    FileText,
    Briefcase,
    Activity,
    Sparkles,
} from "lucide-react";
import { format, subDays, subMonths, subYears } from "date-fns";

import { EstimatorDashboard } from "../components/dashboard/EstimatorDashboard";
import { ExpenseAuditorDashboard } from "../components/dashboard/ExpenseAuditorDashboard";
import { CeoAiGovernanceCard } from "../components/dashboard/CeoAiGovernanceCard";

interface ChartDataPoint {
    name: string;
    value: number;
    secondaryValue?: number;
}

interface DashboardMetrics {
    totalQuotations: number;
    totalQuotationValue: number;
    pendingQuotations: number;
    revenueOverTime: ChartDataPoint[];
    workOrdersByStatus: ChartDataPoint[];
    quotationsByStatus: ChartDataPoint[];
    topCustomersByRevenue: ChartDataPoint[];
    jobsCompletedOverTime: ChartDataPoint[];
    invoiceStatusBreakdown: ChartDataPoint[];
}

export const DashboardPage: React.FC = () => {
    const navigate = useNavigate();
    const { user, hasCapability, isModuleEnabled, formatMoney } = useAuth();
    const fmt = (n: number) => formatMoney(Number.isFinite(n) ? n : 0, { decimals: 0 });
    const currencyPrefix = formatMoney(0, { decimals: 0 }).replace(/0$/, "");
    const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
    const [loading, setLoading] = useState(true);
    const [lastRefresh, setLastRefresh] = useState(new Date());

    // Date Filtering State
    const [dateRange, setDateRange] = useState<"30days" | "6months" | "1year" | "all" | "custom">("6months");
    const [customStartDate, setCustomStartDate] = useState(format(subMonths(new Date(), 1), "yyyy-MM-dd"));
    const [customEndDate, setCustomEndDate] = useState(format(new Date(), "yyyy-MM-dd"));

    const fetchMetrics = async () => {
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

            const metricsRes = await apiClient.get("/Dashboard/metrics", {
                params: { startDate, endDate },
            });

            setMetrics(metricsRes.data);
            setLastRefresh(new Date());
        } catch (e) {
            console.error("Dashboard fetch failed", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (user?.roles?.includes("CEO") || user?.roles?.includes("Project Director")) {
            fetchMetrics();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dateRange, user]);

    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const firstName = user?.fullName?.split(" ")[0] ?? "User";

    if (
        user?.roles?.includes("Estimation") &&
        !user?.roles?.includes("CEO") &&
        !user?.roles?.includes("Project Director")
    ) {
        return <EstimatorDashboard />;
    }

    const isExpenseAuditor = user?.roles?.includes("Accounts Head") || hasCapability("accounts.access");

    if (isExpenseAuditor && !user?.roles?.includes("CEO") && !user?.roles?.includes("Project Director")) {
        return <ExpenseAuditorDashboard />;
    }

    const renderQuickLaunchStrip = (isExecutive: boolean) => (
        <div className="orderful-card p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("fzp:open-command-palette"))}
                    className="inline-flex items-center gap-2 h-8 px-3 rounded-lg bg-background border border-input hover:border-foreground/40 text-xs font-semibold text-foreground transition-colors"
                >
                    <Search className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Quick Jump</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-border text-[10px] font-semibold text-muted-foreground">
                        Ctrl K
                    </kbd>
                </button>

                {isExecutive && isModuleEnabled("quotations") && (
                    <button
                        type="button"
                        onClick={() => navigate("/quotations/new")}
                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3 text-xs"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>New Quote</span>
                    </button>
                )}

                {isModuleEnabled("finance_arf") && (
                    <>
                        <button
                            type="button"
                            onClick={() => navigate("/amount-request")}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
                        >
                            <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
                            <span>New ARF</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/expenses/new")}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
                        >
                            <Receipt className="h-3.5 w-3.5 text-muted-foreground" />
                            <span>New Expense</span>
                        </button>
                    </>
                )}

                {isExecutive && isModuleEnabled("work_orders") && (
                    <button
                        type="button"
                        onClick={() => navigate("/work-orders")}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
                    >
                        <Briefcase className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>Dispatch Board</span>
                    </button>
                )}
            </div>

            {isModuleEnabled("ai_copilot") && (
                <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("fzp:open-zen-ai"))}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1E3A8A] dark:bg-secondary text-white dark:text-foreground border border-[#1E3A8A] dark:border-border hover:bg-[#1E40AF] text-xs font-semibold transition-colors"
                >
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    <span>
                        Ask Zen AI
                    </span>
                </button>
            )}
        </div>
    );

    if (!(user?.roles?.includes("CEO") || user?.roles?.includes("Project Director"))) {
        return (
            <div className="space-y-6 pb-12">
                <PageHeader
                    eyebrow="WORKSPACE OVERVIEW"
                    title={`${greeting}, ${firstName}`}
                    subtitle="Access your operational tools, fund requests, and assigned field workflows."
                />
                {renderQuickLaunchStrip(false)}
                <SystemSetupGuide />
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-16">
            <PageHeader
                eyebrow="OPERATIONS & EXECUTIVE COMMAND"
                title={`${greeting}, ${firstName}`}
                subtitle="Global analytics command deck across revenue trajectory, quotation pipeline, and field dispatch."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 h-9 px-2.5 bg-card border border-input rounded-lg">
                            <Calendar size={13} className="text-muted-foreground shrink-0" />
                            <select
                                value={dateRange}
                                onChange={(e) => setDateRange(e.target.value as any)}
                                className="bg-transparent text-foreground text-xs font-semibold focus:outline-none cursor-pointer pr-2"
                            >
                                <option value="30days">Last 30 Days</option>
                                <option value="6months">Last 6 Months</option>
                                <option value="1year">Last 1 Year</option>
                                <option value="all">All Time</option>
                                <option value="custom">Custom Range</option>
                            </select>
                        </div>

                        {dateRange === "custom" && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                    type="date"
                                    value={customStartDate}
                                    onChange={(e) => setCustomStartDate(e.target.value)}
                                    className="h-9 bg-card border border-input text-xs rounded-lg px-2.5 text-foreground"
                                />
                                <span className="text-muted-foreground text-xs">–</span>
                                <input
                                    type="date"
                                    value={customEndDate}
                                    onChange={(e) => setCustomEndDate(e.target.value)}
                                    className="h-9 bg-card border border-input text-xs rounded-lg px-2.5 text-foreground"
                                />
                                <button
                                    type="button"
                                    onClick={fetchMetrics}
                                    className="btn-vermillion h-9 px-3 text-xs"
                                >
                                    Apply
                                </button>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={fetchMetrics}
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                        >
                            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
                            <span>
                                {lastRefresh.toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                            </span>
                        </button>
                    </div>
                }
            />

            {/* Quick-Launch Command Strip */}
            {renderQuickLaunchStrip(true)}

            {/* System Setup Guide for New Admins */}
            <SystemSetupGuide />

            {/* CEO Zen AI Governance & Monthly Role Limits */}
            {(user?.roles?.includes("CEO") || hasCapability("ceo.override")) && isModuleEnabled("ai_copilot") && (
                <CeoAiGovernanceCard />
            )}

            {loading ? (
                <div className="space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="h-24 rounded-lg bg-card border border-border animate-pulse" />
                        <div className="h-24 rounded-lg bg-card border border-border animate-pulse" />
                        <div className="h-24 rounded-lg bg-card border border-border animate-pulse" />
                    </div>
                    <div className="h-80 rounded-lg bg-card border border-border animate-pulse" />
                    <div className="grid gap-5 lg:grid-cols-2">
                        <div className="h-72 rounded-lg bg-card border border-border animate-pulse" />
                        <div className="h-72 rounded-lg bg-card border border-border animate-pulse" />
                    </div>
                </div>
            ) : metrics ? (
                <div className="space-y-5">
                    {/* Executive KPI Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <StatCard
                            title="Total Pipeline Value"
                            value={fmt(metrics.totalQuotationValue)}
                            subtitle="Cumulative commercial pipeline"
                            icon={Activity}
                            href="/quotations"
                            accentColor="orange"
                        />
                        <StatCard
                            title="Quotations Issued"
                            value={metrics.totalQuotations}
                            subtitle="Quotes in selected window"
                            icon={FileText}
                            href="/quotations"
                            accentColor="blue"
                        />
                        <StatCard
                            title="Pending Quotes"
                            value={metrics.pendingQuotations}
                            subtitle="Draft or awaiting approval"
                            icon={AlertTriangle}
                            href="/quotations"
                            accentColor="amber"
                        />
                    </div>

                    {/* Top Focus: Financial Trajectory */}
                    <div className="w-full">
                        <PremiumChart
                            title="Revenue Growth & Financial Trajectory"
                            subtitle="Historical analysis of paid invoices for selected period"
                            data={metrics.revenueOverTime}
                            defaultType="area"
                            color="#1E3A8A"
                            allowedTypes={["area", "bar", "line"]}
                            valuePrefix={currencyPrefix}
                            height={310}
                        />
                    </div>

                    {/* Split Level: Pipeline & Customers */}
                    <div className="grid gap-5 lg:grid-cols-2">
                        <PremiumChart
                            title="Customer Value Distribution"
                            subtitle="Top 5 highest paying customers (cumulative revenue)"
                            data={metrics.topCustomersByRevenue}
                            defaultType="bar"
                            color="#101828"
                            allowedTypes={["bar", "line", "pie"]}
                            valuePrefix={currencyPrefix}
                            height={290}
                        />
                        <PremiumChart
                            title="Sales Pipeline & Quotation Status"
                            subtitle="Distribution of quotes by stage"
                            data={metrics.quotationsByStatus}
                            defaultType="bar"
                            color="#16a34a"
                            allowedTypes={["bar", "pie", "line"]}
                            height={290}
                        />
                    </div>

                    {/* Lower Split: Operational Status */}
                    <div className="grid gap-5 lg:grid-cols-3">
                        <PremiumChart
                            title="Operational Throughput"
                            subtitle="Jobs completed over the selected period"
                            data={metrics.jobsCompletedOverTime}
                            defaultType="area"
                            color="#364153"
                            allowedTypes={["area", "bar", "line"]}
                            height={250}
                        />
                        <PremiumChart
                            title="Work Order Bottlenecks"
                            subtitle="Current job distribution by status"
                            data={metrics.workOrdersByStatus}
                            defaultType="pie"
                            color="#d97706"
                            allowedTypes={["pie", "bar"]}
                            height={250}
                        />
                        <PremiumChart
                            title="Accounts Receivable Health"
                            subtitle="Paid vs Issued vs Overdue invoices"
                            data={metrics.invoiceStatusBreakdown}
                            defaultType="pie"
                            color="#1E3A8A"
                            allowedTypes={["pie", "bar"]}
                            height={250}
                        />
                    </div>
                </div>
            ) : (
                <div className="orderful-card p-10 text-center flex flex-col items-center justify-center min-h-[340px]">
                    <div className="w-12 h-12 rounded-lg bg-primary/10 border border-primary/25 flex items-center justify-center mb-4">
                        <AlertTriangle size={22} className="text-primary" />
                    </div>
                    <h3 className="text-lg font-bold tracking-[-0.015em] text-foreground mb-2">
                        Advanced Analytics Locked
                    </h3>
                    <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
                        Unlock revenue trajectory, customer value distribution, and operational bottleneck insights by upgrading to the Pro plan.
                    </p>
                    <a
                        href="/subscription/plans"
                        className="btn-vermillion inline-flex items-center gap-2 h-9 px-4 text-xs"
                    >
                        <Zap size={15} />
                        <span>Upgrade to Pro</span>
                    </a>
                </div>
            )}
        </div>
    );
};
