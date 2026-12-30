import React, { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
    Sparkles,
    ShieldCheck,
    Sliders,
    ChevronDown,
    ChevronUp,
    Check,
    PauseCircle,
    PlayCircle,
    Loader2,
    Users,
} from "lucide-react";
import { zenAiService, ZenAiGovernanceDto } from "../../services/zenAiService";
import { isImpersonationReadOnly } from "../../services/apiClient";

export const CeoAiGovernanceCard: React.FC = () => {
    const [gov, setGov] = useState<ZenAiGovernanceDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [expanded, setExpanded] = useState(false);

    const [aiEnabled, setAiEnabled] = useState(true);
    const [companyLimit, setCompanyLimit] = useState<number>(500);
    const [salesmanLimit, setSalesmanLimit] = useState<number>(100);
    const [estimationLimit, setEstimationLimit] = useState<number>(200);
    const [otherStaffLimit, setOtherStaffLimit] = useState<number>(75);

    const readOnly = isImpersonationReadOnly();

    const loadGovernance = useCallback(async () => {
        try {
            setLoading(true);
            const data = await zenAiService.getGovernance();
            setGov(data);
            setAiEnabled(data.aiEnabled);
            setCompanyLimit(data.companyMonthlyQuota);
            setSalesmanLimit(data.salesmanMonthlyLimit);
            setEstimationLimit(data.estimationMonthlyLimit);
            setOtherStaffLimit(data.otherStaffMonthlyLimit);
        } catch {
            // Silently hide if user lacks CEO access or endpoint unreachable
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadGovernance();
        const onUpdated = () => {
            loadGovernance();
        };
        window.addEventListener("fzp:ai-governance-updated", onUpdated);
        return () => window.removeEventListener("fzp:ai-governance-updated", onUpdated);
    }, [loadGovernance]);

    const handleSave = async (overrideEnabled?: boolean) => {
        if (readOnly || saving) return;
        const nextEnabled = overrideEnabled !== undefined ? overrideEnabled : aiEnabled;
        setSaving(true);
        try {
            const updated = await zenAiService.updateGovernance({
                aiEnabled: nextEnabled,
                companyMonthlyQuota: Math.max(0, Math.min(100000, Number(companyLimit) || 0)),
                salesmanMonthlyLimit: Math.max(0, Math.min(50000, Number(salesmanLimit) || 0)),
                estimationMonthlyLimit: Math.max(0, Math.min(50000, Number(estimationLimit) || 0)),
                otherStaffMonthlyLimit: Math.max(0, Math.min(50000, Number(otherStaffLimit) || 0)),
            });
            setGov(updated);
            setAiEnabled(updated.aiEnabled);
            setCompanyLimit(updated.companyMonthlyQuota);
            setSalesmanLimit(updated.salesmanMonthlyLimit);
            setEstimationLimit(updated.estimationMonthlyLimit);
            setOtherStaffLimit(updated.otherStaffMonthlyLimit);
            window.dispatchEvent(new CustomEvent("fzp:ai-governance-updated"));
            toast.success(
                nextEnabled
                    ? "Zen AI monthly usage limits saved"
                    : "Zen AI Copilot paused across workspace"
            );
        } catch (err: any) {
            const msg =
                err?.response?.data?.error ||
                err?.message ||
                "Failed to update Zen AI usage limits.";
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    if (loading && !gov) {
        return <div className="h-32 rounded-lg bg-card border border-border animate-pulse" />;
    }

    if (!gov) return null;

    const usedPct =
        gov.companyMonthlyQuota > 0
            ? Math.min(100, Math.round((gov.companyMonthlyUsed / gov.companyMonthlyQuota) * 100))
            : 100;
    const totalTokens = (gov.promptTokens || 0) + (gov.completionTokens || 0);

    return (
        <div className="orderful-card p-4 sm:p-5 space-y-4">
            {/* Top Executive Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.05em] text-[#1E3A8A] dark:text-blue-300">
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>CEO Zen AI Governance & Role Limits</span>
                        </span>
                        <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                gov.configured && aiEnabled
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                    : !aiEnabled
                                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25"
                                    : "bg-slate-500/10 text-muted-foreground border-border"
                            }`}
                        >
                            <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                    gov.configured && aiEnabled
                                        ? "bg-emerald-500"
                                        : !aiEnabled
                                        ? "bg-amber-500"
                                        : "bg-slate-400"
                                }`}
                            />
                            <span>
                                {!aiEnabled
                                    ? "Paused by CEO"
                                    : gov.configured
                                    ? `Live · ${gov.chatModel} + ${gov.visionModel}`
                                    : "Excel BOQ Ready · API Key Pending"}
                            </span>
                        </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Control monthly AI request budgets and enforce strict role-based data boundaries across Sales, Estimation, Finance, and Field teams.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        disabled={readOnly || saving}
                        onClick={() => {
                            const next = !aiEnabled;
                            setAiEnabled(next);
                            handleSave(next);
                        }}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                            aiEnabled
                                ? "bg-card border-input text-foreground hover:bg-secondary"
                                : "bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700"
                        }`}
                    >
                        {aiEnabled ? (
                            <>
                                <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
                                <span>Pause AI</span>
                            </>
                        ) : (
                            <>
                                <PlayCircle className="h-3.5 w-3.5" />
                                <span>Resume AI</span>
                            </>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent("fzp:open-zen-ai", { detail: { open: true } }))}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-xs font-semibold transition-colors"
                    >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Open Zen AI</span>
                    </button>
                </div>
            </div>

            {/* Monthly Usage Progress Strip */}
            <div className="rounded-lg bg-secondary/50 border border-border p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold text-foreground">
                        Monthly Company AI Usage ({gov.yearMonth}):{" "}
                        <span className="tabular-nums font-bold text-[#1E3A8A] dark:text-blue-300">
                            {gov.companyMonthlyUsed.toLocaleString()}
                        </span>{" "}
                        /{" "}
                        <span className="tabular-nums">
                            {gov.companyMonthlyQuota.toLocaleString()}
                        </span>{" "}
                        requests ({gov.companyRemaining.toLocaleString()} remaining)
                    </div>
                    <div className="text-[11px] text-muted-foreground tabular-nums">
                        {totalTokens.toLocaleString()} tokens processed · CEO role has unrestricted full-ERP access up to company cap
                    </div>
                </div>
                <div className="h-2 w-full rounded-full bg-background border border-border overflow-hidden">
                    <div
                        className={`h-full transition-all ${
                            usedPct >= 90
                                ? "bg-red-600"
                                : usedPct >= 75
                                ? "bg-amber-500"
                                : "bg-[#1E3A8A]"
                        }`}
                        style={{ width: `${usedPct}%` }}
                    />
                </div>
            </div>

            {/* 4 Editable Monthly Quota Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <label
                            htmlFor="ceo-ai-company-limit"
                            className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground"
                        >
                            Company Limit / Mo
                        </label>
                        <div className="inline-flex items-center gap-1">
                            {[500, 1500, 5000].map((preset) => (
                                <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setCompanyLimit(preset)}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                        companyLimit === preset
                                            ? "bg-[#1E3A8A] text-white border-[#1E3A8A]"
                                            : "bg-background border-border text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {preset >= 1000 ? `${preset / 1000}k` : preset}
                                </button>
                            ))}
                        </div>
                    </div>
                    <input
                        id="ceo-ai-company-limit"
                        type="number"
                        min={0}
                        max={100000}
                        value={companyLimit}
                        onChange={(e) => setCompanyLimit(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full h-9 px-3 rounded-lg bg-background border border-input text-xs font-semibold text-foreground tabular-nums focus:outline-none focus:border-[#1E3A8A]"
                    />
                </div>

                <div>
                    <label
                        htmlFor="ceo-ai-salesman-limit"
                        className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1"
                    >
                        Salesman Cap / Mo
                    </label>
                    <input
                        id="ceo-ai-salesman-limit"
                        type="number"
                        min={0}
                        max={50000}
                        value={salesmanLimit}
                        onChange={(e) => setSalesmanLimit(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full h-9 px-3 rounded-lg bg-background border border-input text-xs font-semibold text-foreground tabular-nums focus:outline-none focus:border-[#1E3A8A]"
                    />
                </div>

                <div>
                    <label
                        htmlFor="ceo-ai-estimator-limit"
                        className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1"
                    >
                        Estimator Cap / Mo
                    </label>
                    <input
                        id="ceo-ai-estimator-limit"
                        type="number"
                        min={0}
                        max={50000}
                        value={estimationLimit}
                        onChange={(e) => setEstimationLimit(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full h-9 px-3 rounded-lg bg-background border border-input text-xs font-semibold text-foreground tabular-nums focus:outline-none focus:border-[#1E3A8A]"
                    />
                </div>

                <div>
                    <label
                        htmlFor="ceo-ai-staff-limit"
                        className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1"
                    >
                        Other Staff Cap / Mo
                    </label>
                    <input
                        id="ceo-ai-staff-limit"
                        type="number"
                        min={0}
                        max={50000}
                        value={otherStaffLimit}
                        onChange={(e) => setOtherStaffLimit(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full h-9 px-3 rounded-lg bg-background border border-input text-xs font-semibold text-foreground tabular-nums focus:outline-none focus:border-[#1E3A8A]"
                    />
                </div>

                <div>
                    <button
                        type="button"
                        disabled={readOnly || saving}
                        onClick={() => handleSave()}
                        className="btn-vermillion w-full h-9 px-3 text-xs inline-flex items-center justify-center gap-1.5"
                    >
                        {saving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Save AI Limits</span>
                    </button>
                </div>
            </div>

            {/* Collapsible Role Permissions & Per-User Usage Breakdown */}
            <div className="pt-1 border-t border-border flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>
                        Strict RBAC Active: Salesmen only access own leads/quotes; Estimators only access BOQ & quotation pricing; Finance & Cheques locked to CEO/Accounts.
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] dark:text-blue-300 hover:underline"
                >
                    <Users className="h-3.5 w-3.5" />
                    <span>{expanded ? "Hide Team Usage & Role Matrix" : "View Team Usage & Role Matrix"}</span>
                    {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
            </div>

            {expanded && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                    {/* Enforced Role Scope Matrix */}
                    <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                            <Sliders className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            <span>Enforced Role-Based AI Data Boundaries</span>
                        </div>
                        <div className="space-y-1.5 text-xs">
                            <div className="p-2 rounded bg-secondary/50 border border-border">
                                <span className="font-semibold text-foreground">CEO:</span>{" "}
                                <span className="text-muted-foreground">
                                    Full company visibility & action proposals across Invoices, Cheques, Procurement POs, Quotations, ARFs, Work Orders & AI Limits.
                                </span>
                            </div>
                            <div className="p-2 rounded bg-secondary/50 border border-border">
                                <span className="font-semibold text-foreground">Salesman:</span>{" "}
                                <span className="text-muted-foreground">
                                    Strictly own Sales Leads, own Clients, own Quotations, Product Catalog & own ARFs. Blocked from other salesmen&apos;s clients/quotes, Invoices, Cheques, Stock & POs.
                                </span>
                            </div>
                            <div className="p-2 rounded bg-secondary/50 border border-border">
                                <span className="font-semibold text-foreground">Estimation Engineer:</span>{" "}
                                <span className="text-muted-foreground">
                                    Strictly BOQ Portal leads, Quotations & historical item rates, Product Catalog, BOQ → Quote generator & own ARFs. Blocked from Sales Invoices, Cheques & POs.
                                </span>
                            </div>
                            <div className="p-2 rounded bg-secondary/50 border border-border">
                                <span className="font-semibold text-foreground">Accounts / Procurement / Field:</span>{" "}
                                <span className="text-muted-foreground">
                                    Scoped strictly to their department records (Accounts: ARFs/Cheques/Invoices; Procurement: Requisitions/POs/Stock; Field Techs: Assigned Work Orders).
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Per-User Monthly Usage Table */}
                    <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                        <div className="text-xs font-bold text-foreground">
                            Team Monthly AI Usage ({gov.yearMonth})
                        </div>
                        <div className="max-h-56 overflow-y-auto custom-scrollbar divide-y divide-border">
                            {gov.userBreakdown.length === 0 ? (
                                <div className="py-6 text-center text-xs text-muted-foreground">
                                    No active users found.
                                </div>
                            ) : (
                                gov.userBreakdown.map((u) => (
                                    <div
                                        key={u.userId}
                                        className="py-2 flex items-center justify-between gap-2 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <div className="font-semibold text-foreground truncate">
                                                {u.fullName}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground truncate">
                                                {u.primaryRole} · {u.email}
                                            </div>
                                        </div>
                                        <span className="px-2 py-0.5 rounded bg-secondary border border-border font-semibold tabular-nums shrink-0">
                                            {u.requestsUsed} /{" "}
                                            {u.roleMonthlyLimit === null || u.roleMonthlyLimit === undefined
                                                ? `${gov.companyMonthlyQuota} (CEO)`
                                                : u.roleMonthlyLimit}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
