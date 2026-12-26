import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Copy, Info, Loader2, Mail, Shield, X, Zap } from "lucide-react";
import toast from "react-hot-toast";
import { subscriptionService, SubscriptionPlan, SubscriptionStatusResponse } from "../services/subscriptionService";
import { useAuth } from "../auth/AuthContext";
import { formatCompanyMoney, CountryCode } from "../utils/countryProfile";

type TierKey = "starter" | "growth" | "enterprise";

interface TierDef {
    key: TierKey;
    name: string;
    blurb: string;
    users: string;
    features: string[];
    popular?: boolean;
}

const TIERS: TierDef[] = [
    {
        key: "starter",
        name: "Commercial Core",
        blurb: "For commercial service & contracting teams organizing BOQ quotes, sites, and tax invoicing.",
        users: "Up to 10 active users · 1 company / 2 warehouses",
        features: [
            "CRM, clients, multi-site hierarchy & product catalog",
            "BOQ & commercial quotations, work orders & tax invoicing",
            "Branded PDF & Excel documents with your letterhead",
            "Offline working mode + web & mobile app access",
        ],
    },
    {
        key: "growth",
        name: "Operations & Treasury Pro",
        blurb: "Full commercial estimation, role-gated procurement, multi-warehouse stores & ARF finance control.",
        users: "Up to 30 active users · Unlimited warehouses",
        popular: true,
        features: [
            "Everything in Commercial Core",
            "Supply quotations, multi-stage procurement & vendor POs",
            "Store tool logs, GRNs & multi-warehouse stock ledger",
            "Amount Request Forms (ARF), cheque ledger & expense audit",
            "Daily Progress Reports (DPRs) & Zen AI BOQ Copilot",
        ],
    },
    {
        key: "enterprise",
        name: "Enterprise Multi-Branch",
        blurb: "For multi-branch engineering & industrial groups needing custom approvals and HRM finance bridge.",
        users: "Unlimited active users · Multi-branch & custom workflows",
        features: [
            "Everything in Operations & Treasury Pro",
            "Custom approval matrix & department module controls",
            "1-click Enterprise HRM double-entry payroll finance bridge",
            "User activity audit trails with field-level diff inspection",
            "White-glove data migration, onboarding & priority SLA support",
        ],
    },
];

const PAYMENT_RAILS: Record<CountryCode, string> = {
    US: "ACH / Wire / Card",
    GLOBAL: "ACH / Wire / Card",
    PK: "Bank Transfer / Raast / Card",
    AE: "Bank Transfer / Card",
    SA: "Bank Transfer / Card",
    GB: "Bank Transfer / Card",
};

const BILLING_EMAIL = "fieldzenpro@gmail.com";

const matchesTier = (name: string | undefined | null, tier: TierKey) =>
    (name ?? "").toLowerCase().includes(tier);

const cardStyle: React.CSSProperties = {
    boxShadow: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px",
};

interface ActivationRequest {
    tier: TierDef;
    reference: string;
}

export const SubscriptionPlansPage: React.FC = () => {
    const { user, countryCode, countryProfile } = useAuth();
    const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
    const [status, setStatus] = useState<SubscriptionStatusResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [checkingOutTier, setCheckingOutTier] = useState<TierKey | null>(null);
    const [activation, setActivation] = useState<ActivationRequest | null>(null);

    useEffect(() => {
        const load = async () => {
            const [plansData, statusData] = await Promise.all([
                subscriptionService.getPlans().catch(() => [] as SubscriptionPlan[]),
                subscriptionService.getStatus().catch(() => null), // 404 means no active sub
            ]);
            setPlans(Array.isArray(plansData) ? plansData : []);
            setStatus(statusData);
            setIsLoading(false);
        };
        load();
    }, []);

    const pricing = countryProfile.planPricing;
    const priceFor = (tier: TierKey) => formatCompanyMoney(pricing[tier], pricing.currency);

    const hasActiveSubscription = Boolean(status?.hasSubscription && status.status !== "Canceled");
    const isCurrentTier = (tier: TierKey) =>
        hasActiveSubscription && status?.status === "Active" && matchesTier(status?.plan?.name, tier);

    const openActivation = (tier: TierDef) => {
        const suffix = user?.tenantId ? String(user.tenantId) : Math.random().toString(36).slice(2, 6).toUpperCase();
        setActivation({
            tier,
            reference: `FZP-${countryCode}-${tier.key.toUpperCase()}-${suffix}`,
        });
    };

    const handleActivate = async (tier: TierDef) => {
        const backendPlan = plans.find((p) => matchesTier(p.name, tier.key));
        if (!backendPlan?.stripePriceId) {
            openActivation(tier);
            return;
        }
        try {
            setCheckingOutTier(tier.key);
            const checkoutUrl = await subscriptionService.createCheckoutSession(
                backendPlan.stripePriceId,
                user?.email || ""
            );
            if (!checkoutUrl) throw new Error("No checkout URL returned.");
            window.location.href = checkoutUrl;
        } catch {
            // 503 billing_manual_activation or ANY other checkout failure => assisted activation (never an error toast).
            setCheckingOutTier(null);
            openActivation(tier);
        }
    };

    const handleCopyReference = async () => {
        if (!activation) return;
        try {
            await navigator.clipboard.writeText(activation.reference);
            toast.success("Activation reference copied.");
        } catch {
            toast("Select the reference text and copy it manually.");
        }
    };

    const handleEmailRequest = () => {
        if (!activation) return;
        const { tier, reference } = activation;
        const company = user?.companyName || "My Company";
        const subject = `FzpERP plan activation request - ${tier.name} (${reference})`;
        const body = [
            "Hello FzpERP Billing,",
            "",
            "Please activate the following plan for our workspace:",
            "",
            `Company: ${company}`,
            `Account email: ${user?.email || ""}`,
            `Country: ${countryProfile.name} (${countryCode})`,
            `Plan: ${tier.name}`,
            `Price: ${priceFor(tier.key)} / month`,
            `Activation reference: ${reference}`,
            `Preferred payment: ${PAYMENT_RAILS[countryCode]}`,
            "",
            "Thank you.",
        ].join("\n");
        window.location.href = `mailto:${BILLING_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        toast.success("Activation request prepared for FzpERP Billing.");
    };

    const currentPlanLabel = useMemo(
        () => status?.plan?.name || "Active",
        [status]
    );

    if (isLoading) {
        return (
            <div className="flex h-full min-h-[60vh] items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#1E3A8A]" />
            </div>
        );
    }

    return (
        <div className="mx-auto max-w-6xl p-4 md:p-8">
            <div className="mb-10 text-center">
                <span className="mb-3 inline-block rounded-lg border border-border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Plans &amp; Billing
                </span>
                <h1 className="mb-3 text-3xl font-semibold tracking-tight text-foreground lg:text-4xl">
                    Choose your plan
                </h1>
                <p className="mx-auto max-w-2xl text-base text-muted-foreground">
                    Priced in {pricing.currency} for {countryProfile.name}. No hidden fees - upgrade or change tier any time.
                </p>
            </div>

            {hasActiveSubscription && status && (
                <div
                    className="mb-8 flex flex-col items-start justify-between gap-4 rounded-lg border border-border bg-card p-5 md:flex-row md:items-center"
                    style={cardStyle}
                    data-testid="current-plan-banner"
                >
                    <div className="flex items-center gap-4">
                        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#1E3A8A] text-white">
                            <Shield className="h-5 w-5" />
                        </div>
                        <div>
                            <h3 className="text-lg font-semibold text-foreground">Your current plan: {currentPlanLabel}</h3>
                            <p className="text-sm text-muted-foreground">
                                Status: <span className="font-semibold uppercase text-foreground">{status.status}</span>
                                {status.currentPeriodEnd &&
                                    ` • Renews on ${new Date(status.currentPeriodEnd).toLocaleDateString()}`}
                            </p>
                        </div>
                    </div>
                    {status.status === "PastDue" && (
                        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[#dc2626]">
                            <Info className="h-5 w-5" />
                            <span className="text-sm font-semibold">Payment failed. Please update your billing method.</span>
                        </div>
                    )}
                </div>
            )}

            <div className="grid gap-6 md:grid-cols-3">
                {TIERS.map((tier) => {
                    const current = isCurrentTier(tier.key);
                    const busy = checkingOutTier === tier.key;
                    return (
                        <div
                            key={tier.key}
                            data-testid={`plan-card-${tier.key}`}
                            style={cardStyle}
                            className={`relative flex flex-col rounded-lg border bg-card p-6 ${
                                tier.popular ? "border-[#1E3A8A]" : "border-border"
                            }`}
                        >
                            {tier.popular && (
                                <span className="absolute -top-3 left-6 rounded-lg bg-[#1E3A8A] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white">
                                    Most Popular
                                </span>
                            )}

                            <h3 className="text-xl font-semibold text-foreground">{tier.name}</h3>
                            <div className="mt-3 flex items-baseline gap-2">
                                <span className="text-4xl font-semibold tracking-tight text-foreground">
                                    {priceFor(tier.key)}
                                </span>
                                <span className="text-sm text-muted-foreground">/ month</span>
                            </div>
                            <p className="mt-3 text-sm text-muted-foreground">{tier.blurb}</p>

                            <div className="my-5 border-t border-border" />

                            <ul className="mb-6 flex-1 space-y-3 text-sm text-foreground">
                                <li className="flex items-start gap-2.5">
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
                                    <span className="font-medium">{tier.users}</span>
                                </li>
                                {tier.features.map((f) => (
                                    <li key={f} className="flex items-start gap-2.5">
                                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
                                        <span>{f}</span>
                                    </li>
                                ))}
                            </ul>

                            <button
                                type="button"
                                data-testid={`plan-activate-${tier.key}`}
                                onClick={() => handleActivate(tier)}
                                disabled={checkingOutTier !== null || current}
                                className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold uppercase tracking-[0.025em] transition-colors disabled:cursor-not-allowed ${
                                    current
                                        ? "bg-secondary text-muted-foreground"
                                        : tier.popular
                                          ? "bg-[#1E3A8A] text-white hover:bg-[#1E40AF] disabled:opacity-60"
                                          : "border border-[#101828] bg-card text-[#0F172A] hover:bg-secondary disabled:opacity-60 dark:border-white dark:text-white"
                                }`}
                            >
                                {busy ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : current ? (
                                    "Current Plan"
                                ) : (
                                    <>
                                        <span>Activate {tier.name}</span>
                                        <ArrowRight className="h-4 w-4" />
                                    </>
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>

            <div className="mt-10 flex flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-[#1E3A8A]" />
                    <p>Annual billing saves ~17% and waives the one-time white-glove migration &amp; setup fee.</p>
                </div>
                <p className="text-xs">Card, ACH, wire, and assisted corporate invoice activation are available in your region.</p>
            </div>

            {activation && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="activation-title"
                    data-testid="activation-modal"
                >
                    <div
                        className="w-full max-w-lg rounded-lg border border-border bg-card p-6"
                        style={cardStyle}
                    >
                        <div className="mb-4 flex items-start justify-between gap-4">
                            <div>
                                <h2 id="activation-title" className="text-xl font-semibold text-foreground">
                                    Assisted Plan Activation
                                </h2>
                                <p className="mt-1 text-sm text-muted-foreground">
                                    Online checkout is not enabled for your workspace yet. Our billing team will activate your
                                    plan manually.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setActivation(null)}
                                aria-label="Close"
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <dl className="mb-4 divide-y divide-border rounded-lg border border-border text-sm">
                            <div className="flex items-center justify-between px-4 py-3">
                                <dt className="text-muted-foreground">Selected plan</dt>
                                <dd className="font-semibold text-foreground">{activation.tier.name}</dd>
                            </div>
                            <div className="flex items-center justify-between px-4 py-3">
                                <dt className="text-muted-foreground">Price</dt>
                                <dd className="font-semibold text-foreground">{priceFor(activation.tier.key)} / month</dd>
                            </div>
                            <div className="flex items-center justify-between px-4 py-3">
                                <dt className="text-muted-foreground">Payment rails</dt>
                                <dd className="font-semibold text-foreground">{PAYMENT_RAILS[countryCode]}</dd>
                            </div>
                        </dl>

                        <div className="mb-5">
                            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Activation reference
                            </span>
                            <div className="flex items-center gap-2">
                                <code
                                    data-testid="activation-reference"
                                    className="flex-1 select-all rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 font-mono text-sm text-foreground"
                                >
                                    {activation.reference}
                                </code>
                                <button
                                    type="button"
                                    data-testid="activation-copy"
                                    onClick={handleCopyReference}
                                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3.5 text-sm font-medium text-foreground hover:bg-secondary"
                                >
                                    <Copy className="h-4 w-4" />
                                    Copy
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                data-testid="activation-close"
                                onClick={() => setActivation(null)}
                                className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-5 text-sm font-medium text-foreground hover:bg-secondary"
                            >
                                Close
                            </button>
                            <button
                                type="button"
                                data-testid="activation-email"
                                onClick={handleEmailRequest}
                                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-sm font-semibold uppercase tracking-[0.025em] text-white hover:bg-[#1E40AF]"
                            >
                                <Mail className="h-4 w-4" />
                                Email Activation Request
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
