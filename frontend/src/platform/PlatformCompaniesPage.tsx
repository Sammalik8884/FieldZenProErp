import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
    Building2,
    ChevronLeft,
    ChevronRight,
    Eye,
    EyeOff,
    KeyRound,
    Loader2,
    Lock,
    Plus,
    Search,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { extractPlatformError, platformApi } from "./platformApi";
import {
    COUNTRY_OPTIONS,
    CountryCode,
    formatCompanyMoney,
    getCountryProfile,
} from "../utils/countryProfile";
import {
    ALL_MODULE_KEYS,
    CreatePlatformTenantPayload,
    PLAN_TIER_PRESETS,
    PLATFORM_MODULES,
    PlatformTenantSummary,
    formatPlatformDate,
    getPresetFee,
    getTenantCurrency,
    getTenantFee,
    getTenantStatusMeta,
} from "./platformTypes";

const STATUS_TABS = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "expiring", label: "Expiring Soon" },
    { key: "suspended", label: "Suspended" },
    { key: "deleted", label: "Trash / Deleted" },
];

const generateStrongPassword = (): string => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
    const arr = new Uint32Array(14);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (n) => chars[n % chars.length]).join("") + "A1!";
};

export const PlatformCompaniesPage: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    const [searchInput, setSearchInput] = useState(searchParams.get("search") || "");
    const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get("search") || "");
    const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "all");
    const [planFilter, setPlanFilter] = useState(searchParams.get("plan") || "");
    const [page, setPage] = useState(Number(searchParams.get("page")) || 1);
    const pageSize = 25;

    const [items, setItems] = useState<PlatformTenantSummary[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [loading, setLoading] = useState(true);

    // "+ New Company" Wizard Modal State
    const [showCreateModal, setShowCreateModal] = useState(false);

    // Debounce search input
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    // Sync URL query params cleanly
    useEffect(() => {
        const next: Record<string, string> = {};
        if (debouncedSearch) next.search = debouncedSearch;
        if (statusFilter !== "all") next.status = statusFilter;
        if (planFilter) next.plan = planFilter;
        if (page > 1) next.page = String(page);
        setSearchParams(next, { replace: true });
    }, [debouncedSearch, statusFilter, planFilter, page, setSearchParams]);

    const fetchCompanies = useCallback(async () => {
        setLoading(true);
        try {
            const res = await platformApi.listTenants({
                search: debouncedSearch,
                status: statusFilter,
                plan: planFilter,
                page,
                pageSize,
            });
            setItems(res.items);
            setTotalCount(res.totalCount);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load companies."));
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, statusFilter, planFilter, page]);

    useEffect(() => {
        fetchCompanies();
    }, [fetchCompanies]);

    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return (
        <div className="space-y-5">
            {/* Page Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
                        Companies Directory
                    </h1>
                    <p className="text-sm text-[#4a5565] mt-0.5">
                        Provision global companies, manage multi-currency plans, adjust module entitlements, and launch audited support sessions.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => setShowCreateModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white text-sm font-semibold transition-colors shadow-xs cursor-pointer"
                >
                    <Plus className="w-4 h-4" />
                    <span>+ New Company</span>
                </button>
            </div>

            {/* Filter & Search Bar Card */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 space-y-3 shadow-2xs">
                {/* Status Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] pb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {STATUS_TABS.map((tab) => {
                            const active = statusFilter === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => {
                                        setStatusFilter(tab.key);
                                        setPage(1);
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                        active
                                            ? "bg-[#1f1f1f] text-white"
                                            : "bg-[#f5f5f5] text-[#4a5565] hover:text-[#101828]"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    <div className="text-xs font-medium text-[#676767]">
                        Showing <strong className="text-[#101828]">{totalCount}</strong>{" "}
                        {totalCount === 1 ? "company" : "companies"}
                    </div>
                </div>

                {/* Search + Plan Filter */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 text-[#8a8a8a] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search by Company Name, Country, City, Tax ID, or Admin Email..."
                            className="w-full rounded-lg border border-[#e5e7eb] bg-white pl-10 pr-9 py-2 text-sm text-[#101828] focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/30 focus:border-[#e42b0c]"
                        />
                        {searchInput && (
                            <button
                                type="button"
                                onClick={() => setSearchInput("")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8a8a8a] hover:text-[#101828]"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <select
                        value={planFilter}
                        onChange={(e) => {
                            setPlanFilter(e.target.value);
                            setPage(1);
                        }}
                        className="rounded-lg border border-[#e5e7eb] bg-white px-3.5 py-2 text-sm font-medium text-[#101828] focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/30 focus:border-[#e42b0c] sm:w-48"
                    >
                        <option value="">All Plan Tiers</option>
                        <option value="Starter">Starter</option>
                        <option value="Growth">Growth</option>
                        <option value="Enterprise">Enterprise</option>
                        <option value="Custom">Custom Tier</option>
                    </select>
                </div>
            </div>

            {/* Companies Table Card */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-[#f5f5f5] border-b border-[#e5e7eb] text-[#4a5565] uppercase tracking-wider font-semibold">
                            <tr>
                                <th className="px-4 py-3.5">Company</th>
                                <th className="px-4 py-3.5">Status</th>
                                <th className="px-4 py-3.5">Plan &amp; Fee</th>
                                <th className="px-4 py-3.5">Seats</th>
                                <th className="px-4 py-3.5">Modules</th>
                                <th className="px-4 py-3.5">Expires</th>
                                <th className="px-4 py-3.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5e7eb]">
                            {loading ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-[#676767]">
                                        <div className="inline-flex items-center gap-2">
                                            <Loader2 className="w-4 h-4 animate-spin text-[#e42b0c]" />
                                            <span>Loading companies...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : items.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-[#676767]">
                                        <Building2 className="w-8 h-8 mx-auto mb-2 text-[#d4d4d4]" />
                                        <div className="font-semibold text-[#101828] text-sm">
                                            No matching companies found
                                        </div>
                                        <div className="mt-1">
                                            Try clearing search filters or click <strong>+ New Company</strong> to onboard a tenant.
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                items.map((t) => {
                                    const statusMeta = getTenantStatusMeta(t);
                                    const isFlagship = t.id === 3;
                                    return (
                                        <tr
                                            key={t.id}
                                            className="hover:bg-[#f5f5f5]/70 transition-colors"
                                        >
                                            <td className="px-4 py-3.5">
                                                <div className="flex items-center gap-2">
                                                    <Link
                                                        to={`/platform/companies/${t.id}`}
                                                        className="font-bold text-sm text-[#101828] hover:text-[#e42b0c]"
                                                    >
                                                        {t.companyName}
                                                    </Link>
                                                    <span className="text-[11px] font-mono text-[#8a8a8a]">
                                                        #{t.id}
                                                    </span>
                                                    {isFlagship && (
                                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1f1f1f] text-white text-[10px] font-bold uppercase tracking-wider">
                                                            <Lock className="w-2.5 h-2.5" />
                                                            Flagship
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-[#676767] mt-0.5 flex flex-wrap items-center gap-x-2">
                                                    <span className="font-semibold text-[#364153]">{(t.countryCode || "PK").toUpperCase()}</span>
                                                    {t.city && <span>· {t.city}</span>}
                                                    {t.ntnNumber && (
                                                        <span>
                                                            · {getCountryProfile(t.countryCode).primaryTaxIdShort}: {t.ntnNumber}
                                                        </span>
                                                    )}
                                                    {t.contactEmail && <span>· {t.contactEmail}</span>}
                                                </div>
                                            </td>

                                            <td className="px-4 py-3.5">
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${statusMeta.badgeClass}`}
                                                >
                                                    {statusMeta.label}
                                                </span>
                                                {t.suspensionReason && !t.deletedAt && (
                                                    <div
                                                        className="text-[10px] text-amber-800 mt-1 max-w-[160px] truncate"
                                                        title={t.suspensionReason}
                                                    >
                                                        {t.suspensionReason}
                                                    </div>
                                                )}
                                            </td>

                                            <td className="px-4 py-3.5">
                                                <div className="font-semibold text-[#101828]">
                                                    {t.planTier}
                                                </div>
                                                <div className="text-[11px] text-[#4a5565]">
                                                    {formatCompanyMoney(getTenantFee(t), getTenantCurrency(t))}{" "}
                                                    <span className="text-[#8a8a8a]">
                                                        / {t.billingCycle || "Monthly"}
                                                    </span>
                                                </div>
                                            </td>

                                            <td className="px-4 py-3.5">
                                                <div className="font-semibold text-[#101828]">
                                                    {t.activeUsersCount} / {t.maxUsers}
                                                </div>
                                                <div className="text-[11px] text-[#676767]">
                                                    {t.maxSessionsPerUser} sess/user
                                                </div>
                                            </td>

                                            <td className="px-4 py-3.5">
                                                <span className="px-2 py-0.5 rounded bg-[#f5f5f5] border border-[#e5e7eb] font-semibold text-[#364153]">
                                                    {Array.isArray(t.enabledModules)
                                                        ? t.enabledModules.length
                                                        : 0}{" "}
                                                    / 10
                                                </span>
                                            </td>

                                            <td className="px-4 py-3.5 font-medium text-[#364153]">
                                                {formatPlatformDate(t.subscriptionExpiresAt)}
                                            </td>

                                            <td className="px-4 py-3.5 text-right">
                                                <Link
                                                    to={`/platform/companies/${t.id}`}
                                                    className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#1f1f1f] hover:text-white hover:border-[#1f1f1f] font-semibold text-[#101828] transition-colors"
                                                >
                                                    Manage →
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Footer */}
                {totalCount > pageSize && (
                    <div className="px-4 py-3 bg-[#f5f5f5] border-t border-[#e5e7eb] flex items-center justify-between text-xs">
                        <span className="text-[#4a5565]">
                            Page <strong className="text-[#101828]">{page}</strong> of{" "}
                            <strong className="text-[#101828]">{totalPages}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#e5e7eb] bg-white disabled:opacity-50 font-semibold text-[#364153] cursor-pointer"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                Prev
                            </button>
                            <button
                                type="button"
                                disabled={page >= totalPages}
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#e5e7eb] bg-white disabled:opacity-50 font-semibold text-[#364153] cursor-pointer"
                            >
                                Next
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* + New Company Wizard Modal */}
            {showCreateModal && (
                <CreateCompanyWizardModal
                    onClose={() => setShowCreateModal(false)}
                    onCreated={(newTenantId) => {
                        setShowCreateModal(false);
                        if (newTenantId) {
                            navigate(`/platform/companies/${newTenantId}`);
                        } else {
                            fetchCompanies();
                        }
                    }}
                />
            )}
        </div>
    );
};

interface CreateCompanyWizardModalProps {
    onClose: () => void;
    onCreated: (tenantId?: number) => void;
}

const CreateCompanyWizardModal: React.FC<CreateCompanyWizardModalProps> = ({
    onClose,
    onCreated,
}) => {
    const defaultGrowth = PLAN_TIER_PRESETS[1];

    const [countryCode, setCountryCode] = useState<CountryCode>("PK");
    const [billingCurrency, setBillingCurrency] = useState<string>("PKR");
    const [companyName, setCompanyName] = useState("");
    const [legalName, setLegalName] = useState("");
    const [ntnNumber, setNtnNumber] = useState("");
    const [strnNumber, setStrnNumber] = useState("");
    const [city, setCity] = useState("Lahore");
    const [contactPhone, setContactPhone] = useState("");

    const [planTier, setPlanTier] = useState<string>(defaultGrowth.tier);
    const [monthlyFeePkr, setMonthlyFeePkr] = useState<number>(defaultGrowth.monthlyFeePkr);
    const [billingCycle, setBillingCycle] = useState<string>("Monthly");
    const [subscriptionDays, setSubscriptionDays] = useState<number>(30);

    const [maxUsers, setMaxUsers] = useState<number>(defaultGrowth.maxUsers);
    const [maxSessionsPerUser, setMaxSessionsPerUser] = useState<number>(
        defaultGrowth.maxSessionsPerUser
    );
    const [aiMonthlyQuota, setAiMonthlyQuota] = useState<number>(defaultGrowth.aiMonthlyQuota);
    const [enabledModules, setEnabledModules] = useState<string[]>(defaultGrowth.defaultModules);

    const [adminFullName, setAdminFullName] = useState("");
    const [adminEmail, setAdminEmail] = useState("");
    const [adminPassword, setAdminPassword] = useState(() => generateStrongPassword());
    const [showPassword, setShowPassword] = useState(true);

    const [submitting, setSubmitting] = useState(false);

    const selectedProfile = getCountryProfile(countryCode);

    const handleCountryChange = (nextCode: CountryCode) => {
        const nextProfile = getCountryProfile(nextCode);
        setCountryCode(nextCode);
        setBillingCurrency(nextProfile.defaultCurrency);
        setCity(nextProfile.sampleCities[0] || "");
        setMonthlyFeePkr(getPresetFee(planTier, nextCode));
    };

    const applyTierPreset = (tierName: string) => {
        setPlanTier(tierName);
        const preset = PLAN_TIER_PRESETS.find((p) => p.tier === tierName);
        if (preset) {
            setMonthlyFeePkr(getPresetFee(tierName, countryCode));
            setMaxUsers(preset.maxUsers);
            setMaxSessionsPerUser(preset.maxSessionsPerUser);
            setAiMonthlyQuota(preset.aiMonthlyQuota);
            setEnabledModules([...preset.defaultModules]);
        }
    };

    const toggleModule = (modKey: string) => {
        setEnabledModules((prev) =>
            prev.includes(modKey) ? prev.filter((k) => k !== modKey) : [...prev, modKey]
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!companyName.trim() || !adminFullName.trim() || !adminEmail.trim() || !adminPassword) {
            toast.error("Please complete all required company and initial CEO admin fields.");
            return;
        }

        setSubmitting(true);
        try {
            const feeAmount = Number(monthlyFeePkr) || 0;
            const payload: CreatePlatformTenantPayload = {
                companyName: companyName.trim(),
                legalName: legalName.trim() || undefined,
                ntnNumber: ntnNumber.trim() || undefined,
                strnNumber: strnNumber.trim() || undefined,
                city: city.trim() || undefined,
                contactPhone: contactPhone.trim() || undefined,
                countryCode,
                billingCurrency,
                planTier,
                monthlyFeePkr: feeAmount,
                monthlyFee: feeAmount,
                billingCycle,
                subscriptionDays: Number(subscriptionDays) || 30,
                maxUsers: Number(maxUsers) || 10,
                maxSessionsPerUser: Number(maxSessionsPerUser) || 2,
                aiMonthlyQuota: Number(aiMonthlyQuota) || 0,
                enabledModules,
                adminFullName: adminFullName.trim(),
                adminEmail: adminEmail.trim(),
                adminPassword,
            };

            const created = await platformApi.createTenant(payload);
            toast.success(`Provisioned ${payload.companyName} successfully!`);
            onCreated(created?.id ?? created?.tenantId);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to provision new company."));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
            <div className="bg-white border border-[#e5e7eb] rounded-lg shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div className="bg-[#1f1f1f] text-white px-6 py-4 flex items-center justify-between shrink-0">
                    <div>
                        <h2 className="text-base font-bold tracking-tight">
                            Provision New Company Workspace
                        </h2>
                        <p className="text-xs text-[#99a1af] mt-0.5">
                            Creates an isolated multi-tenant workspace, module entitlements, and initial CEO account.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-[#99a1af] hover:text-white hover:bg-white/10 cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Scrollable Body */}
                <form
                    onSubmit={handleSubmit}
                    className="flex-1 overflow-y-auto p-6 space-y-6 text-xs text-[#101828]"
                >
                    {/* Section 1: Company Profile */}
                    <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#101828] border-b border-[#e5e7eb] pb-2 mb-3">
                            1. Company Identity &amp; Region
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Country / Region
                                </label>
                                <select
                                    data-testid="platform-create-country"
                                    value={countryCode}
                                    onChange={(e) => handleCountryChange(e.target.value as CountryCode)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                                >
                                    {COUNTRY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Billing Currency
                                </label>
                                <select
                                    data-testid="platform-create-currency"
                                    value={billingCurrency}
                                    onChange={(e) => setBillingCurrency(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                                >
                                    {["PKR", "USD", "AED", "SAR", "GBP", "EUR"].map((cur) => (
                                        <option key={cur} value={cur}>
                                            {cur}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Company Display Name <span className="text-[#e42b0c]">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    placeholder={
                                        countryCode === "US"
                                            ? "e.g. Lone Star Fire & Mechanical"
                                            : "e.g. Indus Engineering & MEP"
                                    }
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Registered Legal Name
                                </label>
                                <input
                                    type="text"
                                    value={legalName}
                                    onChange={(e) => setLegalName(e.target.value)}
                                    placeholder={
                                        countryCode === "US"
                                            ? "e.g. Lone Star Fire & Mechanical LLC"
                                            : "e.g. Indus Engineering (Pvt.) Ltd."
                                    }
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    {selectedProfile.primaryTaxIdLabel}
                                </label>
                                <input
                                    type="text"
                                    value={ntnNumber}
                                    onChange={(e) => setNtnNumber(e.target.value)}
                                    placeholder={countryCode === "US" ? "e.g. 12-3456789" : "e.g. 7482910-4"}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    {selectedProfile.secondaryTaxIdLabel}
                                </label>
                                <input
                                    type="text"
                                    value={strnNumber}
                                    onChange={(e) => setStrnNumber(e.target.value)}
                                    placeholder="Optional Secondary Reg #"
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    City
                                </label>
                                <input
                                    type="text"
                                    list="fzp-region-cities"
                                    value={city}
                                    onChange={(e) => setCity(e.target.value)}
                                    placeholder={selectedProfile.sampleCities.slice(0, 3).join(" / ")}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                                <datalist id="fzp-region-cities">
                                    {selectedProfile.sampleCities.map((c) => (
                                        <option key={c} value={c} />
                                    ))}
                                </datalist>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Contact Phone
                                </label>
                                <input
                                    type="text"
                                    value={contactPhone}
                                    onChange={(e) => setContactPhone(e.target.value)}
                                    placeholder={selectedProfile.phonePlaceholder}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Section 2: Plan Tier & Pricing */}
                    <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#101828] border-b border-[#e5e7eb] pb-2 mb-3">
                            2. Plan Tier, {billingCurrency} Billing &amp; Quotas
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
                            {PLAN_TIER_PRESETS.map((preset) => {
                                const selected = planTier === preset.tier;
                                const tierFee = getPresetFee(preset.tier, countryCode);
                                return (
                                    <button
                                        key={preset.tier}
                                        type="button"
                                        onClick={() => applyTierPreset(preset.tier)}
                                        className={`text-left rounded-lg border p-3 transition-all cursor-pointer ${
                                            selected
                                                ? "border-[#e42b0c] bg-[#e42b0c]/5 ring-1 ring-[#e42b0c]"
                                                : "border-[#e5e7eb] bg-[#f5f5f5]/50 hover:bg-[#f5f5f5]"
                                        }`}
                                    >
                                        <div className="font-bold text-sm text-[#101828]">
                                            {preset.label}
                                        </div>
                                        <div className="text-[11px] font-semibold text-[#e42b0c] mt-0.5">
                                            {formatCompanyMoney(tierFee, billingCurrency)}
                                        </div>
                                        <div className="text-[10px] text-[#676767] mt-1">
                                            {preset.maxUsers} seats · {preset.defaultModules.length} modules
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Monthly Fee ({billingCurrency})
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    step={billingCurrency === "PKR" ? 500 : 1}
                                    value={monthlyFeePkr}
                                    onChange={(e) => setMonthlyFeePkr(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Billing Cycle
                                </label>
                                <select
                                    value={billingCycle}
                                    onChange={(e) => setBillingCycle(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                                >
                                    <option value="Monthly">Monthly</option>
                                    <option value="Quarterly">Quarterly</option>
                                    <option value="Annual">Annual</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Initial Subscription Days
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={1825}
                                    value={subscriptionDays}
                                    onChange={(e) => setSubscriptionDays(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Max Users (Seats)
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    value={maxUsers}
                                    onChange={(e) => setMaxUsers(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Max Sessions / User
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={20}
                                    value={maxSessionsPerUser}
                                    onChange={(e) => setMaxSessionsPerUser(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    AI Monthly Quota
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    value={aiMonthlyQuota}
                                    onChange={(e) => setAiMonthlyQuota(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Section 3: Module Entitlements */}
                    <div>
                        <div className="flex items-center justify-between border-b border-[#e5e7eb] pb-2 mb-3">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[#101828]">
                                3. Enabled Modules ({enabledModules.length} / 10)
                            </h3>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setEnabledModules([...ALL_MODULE_KEYS])}
                                    className="text-[11px] font-semibold text-[#e42b0c] hover:underline cursor-pointer"
                                >
                                    Select All 10
                                </button>
                                <span className="text-[#d4d4d4]">|</span>
                                <button
                                    type="button"
                                    onClick={() => setEnabledModules([])}
                                    className="text-[11px] font-semibold text-[#676767] hover:underline cursor-pointer"
                                >
                                    Clear
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {PLATFORM_MODULES.map((mod) => {
                                const checked = enabledModules.includes(mod.key);
                                return (
                                    <label
                                        key={mod.key}
                                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                                            checked
                                                ? "border-[#101828] bg-[#f5f5f5]"
                                                : "border-[#e5e7eb] bg-white hover:bg-[#f5f5f5]/40"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleModule(mod.key)}
                                            className="mt-0.5 accent-[#e42b0c]"
                                        />
                                        <div className="min-w-0">
                                            <div className="font-semibold text-[#101828]">
                                                {mod.title}
                                            </div>
                                            <div className="text-[11px] text-[#676767] line-clamp-1">
                                                {mod.description}
                                            </div>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    {/* Section 4: Initial CEO Admin */}
                    <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#101828] border-b border-[#e5e7eb] pb-2 mb-3">
                            4. Initial CEO Administrator Account
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    CEO Full Name <span className="text-[#e42b0c]">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={adminFullName}
                                    onChange={(e) => setAdminFullName(e.target.value)}
                                    placeholder="e.g. Bilal Ahmed"
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    CEO Login Email <span className="text-[#e42b0c]">*</span>
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={adminEmail}
                                    onChange={(e) => setAdminEmail(e.target.value)}
                                    placeholder="ceo@company.pk"
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="font-semibold text-[#364153]">
                                        Initial Password <span className="text-[#e42b0c]">*</span>
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setAdminPassword(generateStrongPassword())}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e42b0c] hover:underline cursor-pointer"
                                    >
                                        <KeyRound className="w-3 h-3" />
                                        Generate
                                    </button>
                                </div>
                                <div className="relative">
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        required
                                        value={adminPassword}
                                        onChange={(e) => setAdminPassword(e.target.value)}
                                        className="w-full rounded-lg border border-[#e5e7eb] pl-3 pr-9 py-2 text-sm font-mono focus:outline-none focus:border-[#e42b0c]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((s) => !s)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#676767] hover:text-[#101828]"
                                    >
                                        {showPassword ? (
                                            <EyeOff className="w-4 h-4" />
                                        ) : (
                                            <Eye className="w-4 h-4" />
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Footer Buttons */}
                    <div className="pt-3 border-t border-[#e5e7eb] flex items-center justify-end gap-2.5">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] text-xs font-semibold text-[#364153] cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-5 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Provisioning Workspace...
                                </>
                            ) : (
                                "Create Company & Provision CEO"
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
