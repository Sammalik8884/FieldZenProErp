import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    AlertTriangle,
    ArchiveRestore,
    ArrowLeft,
    Banknote,
    CheckCircle2,
    Download,
    Eye,
    KeyRound,
    Loader2,
    Lock,
    PauseCircle,
    PlayCircle,
    Plus,
    Save,
    ShieldAlert,
    Sliders,
    Trash2,
    UserCheck,
    UserPlus,
    Users,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { setImpersonationSession } from "../services/apiClient";
import { clearTrialCache } from "../components/TrialBanner";
import { extractPlatformError, platformApi } from "./platformApi";
import {
    COUNTRY_OPTIONS,
    CURRENCY_OPTIONS,
    CountryCode,
    formatCompanyMoney,
    getCountryProfile,
    normalizeCountryCode,
} from "../utils/countryProfile";
import {
    ALL_MODULE_KEYS,
    PAYMENT_METHODS,
    PLAN_TIER_PRESETS,
    PLATFORM_MODULES,
    PlatformInvoiceDto,
    PlatformTenantDetail,
    PlatformTenantUserDto,
    TENANT_ROLES,
    UpdatePlatformTenantPayload,
    formatPlatformDate,
    getInvoiceAmount,
    getInvoiceCurrency,
    getPresetFee,
    getTenantCurrency,
    getTenantFee,
    getTenantStatusMeta,
} from "./platformTypes";

type DetailTab = "config" | "users" | "billing" | "danger";

const toDateInputValue = (iso?: string | null): string => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
};

const addDaysToDateInput = (currentVal: string, days: number): string => {
    const base = currentVal ? new Date(currentVal) : new Date();
    const start = Number.isNaN(base.getTime()) || base.getTime() < Date.now() ? new Date() : base;
    start.setDate(start.getDate() + days);
    return start.toISOString().slice(0, 10);
};

export const PlatformCompanyDetailPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const tenantId = Number(id);
    const navigate = useNavigate();

    const [tenant, setTenant] = useState<PlatformTenantDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<DetailTab>("config");

    // Editable Plan, Limits & Modules Form State
    const [companyName, setCompanyName] = useState("");
    const [countryCode, setCountryCode] = useState<CountryCode>("PK");
    const [billingCurrency, setBillingCurrency] = useState<string>("PKR");
    const [contactEmail, setContactEmail] = useState("");
    const [contactPhone, setContactPhone] = useState("");
    const [city, setCity] = useState("");
    const [ntnNumber, setNtnNumber] = useState("");
    const [notes, setNotes] = useState("");
    const [planTier, setPlanTier] = useState("Growth");
    const [monthlyFeePkr, setMonthlyFeePkr] = useState(30000);
    const [billingCycle, setBillingCycle] = useState("Monthly");
    const [subscriptionExpiresAt, setSubscriptionExpiresAt] = useState("");
    const [maxUsers, setMaxUsers] = useState(25);
    const [maxSessionsPerUser, setMaxSessionsPerUser] = useState(3);
    const [aiMonthlyQuota, setAiMonthlyQuota] = useState(500);
    const [autoSuspendOnOverdue, setAutoSuspendOnOverdue] = useState(false);
    const [enabledModules, setEnabledModules] = useState<string[]>([]);
    const [savingConfig, setSavingConfig] = useState(false);

    // Header Actions State
    const [exportingZip, setExportingZip] = useState(false);
    const [suspendModalOpen, setSuspendModalOpen] = useState(false);
    const [suspendReason, setSuspendReason] = useState("");
    const [trashModalOpen, setTrashModalOpen] = useState(false);
    const [trashReason, setTrashReason] = useState("");
    const [purgeModalOpen, setPurgeModalOpen] = useState(false);
    const [purgeConfirmName, setPurgeConfirmName] = useState("");
    const [purgeTotpCode, setPurgeTotpCode] = useState("");
    const [actionLoading, setActionLoading] = useState(false);

    // Users Tab State
    const [users, setUsers] = useState<PlatformTenantUserDto[]>([]);
    const [usersLoading, setUsersLoading] = useState(false);
    const [addUserModalOpen, setAddUserModalOpen] = useState(false);
    const [resetPwdUser, setResetPwdUser] = useState<PlatformTenantUserDto | null>(null);
    const [impersonateTarget, setImpersonateTarget] = useState<PlatformTenantUserDto | null>(null);

    // PKR Billing Tab State
    const [invoices, setInvoices] = useState<PlatformInvoiceDto[]>([]);
    const [invoicesLoading, setInvoicesLoading] = useState(false);
    const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
    const [payInvoiceTarget, setPayInvoiceTarget] = useState<PlatformInvoiceDto | null>(null);

    const populateFormFromTenant = (data: PlatformTenantDetail) => {
        const normCountry = normalizeCountryCode(data.countryCode);
        setCompanyName(data.companyName || "");
        setCountryCode(normCountry);
        setBillingCurrency(getTenantCurrency(data));
        setContactEmail(data.contactEmail || "");
        setContactPhone(data.contactPhone || "");
        setCity(data.city || "");
        setNtnNumber(data.ntnNumber || "");
        setNotes(data.notes || "");
        setPlanTier(data.planTier || "Growth");
        setMonthlyFeePkr(getTenantFee(data));
        setBillingCycle(data.billingCycle || "Monthly");
        setSubscriptionExpiresAt(toDateInputValue(data.subscriptionExpiresAt));
        setMaxUsers(data.maxUsers ?? 10);
        setMaxSessionsPerUser(data.maxSessionsPerUser ?? 2);
        setAiMonthlyQuota(data.aiMonthlyQuota ?? 0);
        setAutoSuspendOnOverdue(Boolean(data.autoSuspendOnOverdue));
        setEnabledModules(Array.isArray(data.enabledModules) ? data.enabledModules : []);
    };

    const loadTenant = useCallback(async () => {
        if (!tenantId || Number.isNaN(tenantId)) return;
        setLoading(true);
        try {
            const data = await platformApi.getTenant(tenantId);
            setTenant(data);
            populateFormFromTenant(data);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load company details."));
        } finally {
            setLoading(false);
        }
    }, [tenantId]);

    const loadUsers = useCallback(async () => {
        if (!tenantId) return;
        setUsersLoading(true);
        try {
            const list = await platformApi.listTenantUsers(tenantId);
            setUsers(list);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load company users."));
        } finally {
            setUsersLoading(false);
        }
    }, [tenantId]);

    const loadInvoices = useCallback(async () => {
        if (!tenantId) return;
        setInvoicesLoading(true);
        try {
            const list = await platformApi.listInvoices({ tenantId });
            setInvoices(list);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load billing invoices."));
        } finally {
            setInvoicesLoading(false);
        }
    }, [tenantId]);

    useEffect(() => {
        loadTenant();
    }, [loadTenant]);

    useEffect(() => {
        if (activeTab === "users") loadUsers();
        if (activeTab === "billing") loadInvoices();
    }, [activeTab, loadUsers, loadInvoices]);

    if (loading && !tenant) {
        return (
            <div className="py-24 flex items-center justify-center gap-2 text-sm text-[#4a5565]">
                <Loader2 className="w-5 h-5 animate-spin text-[#e42b0c]" />
                <span>Loading company workspace profile...</span>
            </div>
        );
    }

    if (!tenant) {
        return (
            <div className="bg-white border border-[#e5e7eb] rounded-lg p-8 text-center">
                <p className="text-sm font-semibold text-[#101828]">Company not found.</p>
                <Link
                    to="/platform/companies"
                    className="inline-flex items-center gap-1.5 mt-3 text-xs font-semibold text-[#e42b0c] hover:underline"
                >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Return to Companies Directory
                </Link>
            </div>
        );
    }

    const isFlagship = tenant.id === 3;
    const isDeleted = Boolean(tenant.deletedAt);
    const isSuspended = !tenant.isActive || Boolean(tenant.suspendedAt);
    const statusMeta = getTenantStatusMeta(tenant);
    const detailProfile = getCountryProfile(countryCode);
    const tenantDisplayCurrency = getTenantCurrency(tenant);
    const tenantDisplayProfile = getCountryProfile(tenant.countryCode);

    const handleSaveConfig = async (e: React.FormEvent) => {
        e.preventDefault();
        setSavingConfig(true);
        try {
            const feeAmount = Number(monthlyFeePkr) || 0;
            const payload: UpdatePlatformTenantPayload = {
                companyName: companyName.trim(),
                contactEmail: contactEmail.trim() || null,
                contactPhone: contactPhone.trim() || null,
                city: city.trim() || null,
                ntnNumber: ntnNumber.trim() || null,
                notes: notes.trim() || null,
                countryCode,
                billingCurrency,
                planTier,
                monthlyFeePkr: feeAmount,
                monthlyFee: feeAmount,
                billingCycle,
                subscriptionExpiresAt: subscriptionExpiresAt
                    ? new Date(`${subscriptionExpiresAt}T23:59:59Z`).toISOString()
                    : null,
                maxUsers: Number(maxUsers) || 1,
                maxSessionsPerUser: Number(maxSessionsPerUser) || 1,
                aiMonthlyQuota: Number(aiMonthlyQuota) || 0,
                autoSuspendOnOverdue,
                enabledModules,
            };
            await platformApi.updateTenant(tenant.id, payload);
            toast.success("Saved plan, quotas, and module entitlements.");
            await loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to update company configuration."));
        } finally {
            setSavingConfig(false);
        }
    };

    const handleExportZip = async () => {
        setExportingZip(true);
        try {
            await platformApi.exportTenantZip(tenant.id);
            toast.success(`Downloaded company-${tenant.id}-export.zip`);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to export company archive."));
        } finally {
            setExportingZip(false);
        }
    };

    const handleSuspendConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!suspendReason.trim()) {
            toast.error("Please enter a suspension reason.");
            return;
        }
        setActionLoading(true);
        try {
            await platformApi.suspendTenant(tenant.id, suspendReason.trim());
            toast.success(`${tenant.companyName} suspended.`);
            setSuspendModalOpen(false);
            setSuspendReason("");
            await loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to suspend company."));
        } finally {
            setActionLoading(false);
        }
    };

    const handleReactivate = async () => {
        setActionLoading(true);
        try {
            await platformApi.reactivateTenant(tenant.id);
            toast.success(`${tenant.companyName} reactivated.`);
            await loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to reactivate company."));
        } finally {
            setActionLoading(false);
        }
    };

    const handleSoftDeleteConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        setActionLoading(true);
        try {
            await platformApi.softDeleteTenant(tenant.id, trashReason.trim() || undefined);
            toast.success(`${tenant.companyName} moved to Trash.`);
            setTrashModalOpen(false);
            setTrashReason("");
            await loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to soft-delete company."));
        } finally {
            setActionLoading(false);
        }
    };

    const handleRestore = async () => {
        setActionLoading(true);
        try {
            await platformApi.restoreTenant(tenant.id);
            toast.success(`${tenant.companyName} restored from Trash.`);
            await loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to restore company."));
        } finally {
            setActionLoading(false);
        }
    };

    const handlePurgeConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (purgeConfirmName !== tenant.companyName) {
            toast.error("Typed company name does not match exactly.");
            return;
        }
        if (!purgeTotpCode.trim()) {
            toast.error("Enter your live 6-digit TOTP authenticator code.");
            return;
        }
        setActionLoading(true);
        try {
            await platformApi.purgeTenant(tenant.id, {
                confirmCompanyName: purgeConfirmName,
                totpCode: purgeTotpCode.trim(),
            });
            toast.success(`${tenant.companyName} permanently purged.`);
            setPurgeModalOpen(false);
            navigate("/platform/companies", { replace: true });
        } catch (err) {
            toast.error(extractPlatformError(err, "Permanent purge failed. Verify TOTP code."));
        } finally {
            setActionLoading(false);
        }
    };

    const handleToggleUserActive = async (u: PlatformTenantUserDto) => {
        try {
            await platformApi.toggleTenantUserActive(tenant.id, u.id);
            toast.success(`${u.fullName || u.email} ${u.isActive ? "deactivated" : "activated"}.`);
            loadUsers();
            loadTenant();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to toggle user status."));
        }
    };

    const toggleModule = (key: string) => {
        setEnabledModules((prev) =>
            prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]
        );
    };

    return (
        <div className="space-y-6">
            {/* Back Breadcrumb */}
            <div>
                <Link
                    to="/platform/companies"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4a5565] hover:text-[#101828]"
                >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Companies Directory</span>
                </Link>
            </div>

            {/* Company Header Card */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg p-5 sm:p-6 shadow-2xs space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                            <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
                                {tenant.companyName}
                            </h1>
                            <span className="font-mono text-xs text-[#8a8a8a]">#{tenant.id}</span>
                            <span
                                className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold uppercase tracking-wider ${statusMeta.badgeClass}`}
                            >
                                {statusMeta.label}
                            </span>
                            {isFlagship && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#1f1f1f] text-white text-[11px] font-bold uppercase tracking-wider">
                                    <Lock className="w-3 h-3 text-[#e42b0c]" />
                                    Flagship Protected
                                </span>
                            )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4a5565]">
                            <span>
                                Plan:{" "}
                                <strong className="text-[#101828]">
                                    {tenant.planTier} ({formatCompanyMoney(getTenantFee(tenant), tenantDisplayCurrency)} /{" "}
                                    {tenant.billingCycle || "Monthly"})
                                </strong>
                            </span>
                            <span>Country: {(tenant.countryCode || "PK").toUpperCase()}</span>
                            {tenant.city && <span>City: {tenant.city}</span>}
                            {tenant.ntnNumber && (
                                <span>
                                    {tenantDisplayProfile.primaryTaxIdShort}: {tenant.ntnNumber}
                                </span>
                            )}
                            <span>
                                Expires:{" "}
                                <strong className="text-[#101828]">
                                    {formatPlatformDate(tenant.subscriptionExpiresAt)}
                                </strong>
                            </span>
                        </div>

                        {tenant.suspensionReason && !isDeleted && (
                            <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>Suspension Reason: {tenant.suspensionReason}</span>
                            </div>
                        )}
                    </div>

                    {/* Header Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleExportZip}
                            disabled={exportingZip}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] text-xs font-semibold text-[#101828] cursor-pointer"
                        >
                            {exportingZip ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Export .zip</span>
                        </button>

                        {!isDeleted &&
                            (isSuspended ? (
                                <button
                                    type="button"
                                    disabled={actionLoading}
                                    onClick={handleReactivate}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    <span>Reactivate</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    disabled={isFlagship || actionLoading}
                                    onClick={() => setSuspendModalOpen(true)}
                                    title={
                                        isFlagship
                                            ? "Flagship workspace #3 is protected from suspension"
                                            : "Suspend company login access"
                                    }
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-xs font-semibold text-amber-900 cursor-pointer disabled:cursor-not-allowed"
                                >
                                    {isFlagship ? (
                                        <Lock className="w-3.5 h-3.5" />
                                    ) : (
                                        <PauseCircle className="w-3.5 h-3.5" />
                                    )}
                                    <span>Suspend</span>
                                </button>
                            ))}

                        {isDeleted ? (
                            <button
                                type="button"
                                disabled={actionLoading}
                                onClick={handleRestore}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1f1f1f] hover:bg-black text-white text-xs font-semibold cursor-pointer"
                            >
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Restore from Trash</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={isFlagship || actionLoading}
                                onClick={() => setTrashModalOpen(true)}
                                title={
                                    isFlagship
                                        ? "Flagship workspace #3 is protected from deletion"
                                        : "Soft-delete company to Trash"
                                }
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#dc2626] hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                            >
                                {isFlagship ? (
                                    <Lock className="w-3.5 h-3.5" />
                                ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                )}
                                <span>Move to Trash</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Usage Counters Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4 border-t border-[#e5e7eb]">
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            Active Seats
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {tenant.activeUsersCount}{" "}
                            <span className="text-xs font-medium text-[#676767]">
                                / {tenant.maxUsers}
                            </span>
                        </div>
                    </div>
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            Quotations
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {(tenant.quotationsCount ?? 0).toLocaleString()}
                        </div>
                    </div>
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            Work Orders
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {(tenant.workOrdersCount ?? 0).toLocaleString()}
                        </div>
                    </div>
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            Invoices
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {(tenant.invoicesCount ?? 0).toLocaleString()}
                        </div>
                    </div>
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            ARF Requests
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {(tenant.arfsCount ?? 0).toLocaleString()}
                        </div>
                    </div>
                    <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#676767]">
                            Expenses
                        </div>
                        <div className="text-lg font-extrabold text-[#101828] mt-0.5">
                            {(tenant.expensesCount ?? 0).toLocaleString()}
                        </div>
                    </div>
                </div>
            </div>

            {/* 4 Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e5e7eb] pb-2">
                <button
                    type="button"
                    onClick={() => setActiveTab("config")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        activeTab === "config"
                            ? "bg-[#1f1f1f] text-white"
                            : "bg-white border border-[#e5e7eb] text-[#4a5565] hover:text-[#101828]"
                    }`}
                >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Plan, Limits & Modules</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("users")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        activeTab === "users"
                            ? "bg-[#1f1f1f] text-white"
                            : "bg-white border border-[#e5e7eb] text-[#4a5565] hover:text-[#101828]"
                    }`}
                >
                    <Users className="w-3.5 h-3.5" />
                    <span>Users & Audited Impersonation ({tenant.totalUsersCount})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("billing")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        activeTab === "billing"
                            ? "bg-[#1f1f1f] text-white"
                            : "bg-white border border-[#e5e7eb] text-[#4a5565] hover:text-[#101828]"
                    }`}
                >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Subscriptions &amp; Billing</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("danger")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        activeTab === "danger"
                            ? "bg-[#dc2626] text-white"
                            : "bg-white border border-red-200 text-[#dc2626] hover:bg-red-50"
                    }`}
                >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Danger Zone</span>
                </button>
            </div>

            {/* ── TAB 1: Plan, Limits & Modules ───────────────────────────────── */}
            {activeTab === "config" && (
                <form onSubmit={handleSaveConfig} className="space-y-6">
                    {/* Profile & Plan Card */}
                    <div className="bg-white border border-[#e5e7eb] rounded-lg p-6 shadow-2xs space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e7eb] pb-3">
                            <div>
                                <h2 className="text-base font-bold text-[#101828]">
                                    Company Profile, {billingCurrency} Subscription &amp; Quotas
                                </h2>
                                <p className="text-xs text-[#676767]">
                                    Adjust commercial terms, country/currency, seat caps, concurrent session limits, and overdue enforcement.
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {PLAN_TIER_PRESETS.map((p) => (
                                    <button
                                        key={p.tier}
                                        type="button"
                                        onClick={() => {
                                            setPlanTier(p.tier);
                                            setMonthlyFeePkr(getPresetFee(p.tier, countryCode));
                                            setMaxUsers(p.maxUsers);
                                            setMaxSessionsPerUser(p.maxSessionsPerUser);
                                            setAiMonthlyQuota(p.aiMonthlyQuota);
                                        }}
                                        className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                                            planTier === p.tier
                                                ? "border-[#e42b0c] bg-[#e42b0c]/10 text-[#e42b0c]"
                                                : "border-[#e5e7eb] bg-[#f5f5f5] text-[#4a5565] hover:text-[#101828]"
                                        }`}
                                    >
                                        Apply {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Company Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Primary Contact Email
                                </label>
                                <input
                                    type="email"
                                    value={contactEmail}
                                    onChange={(e) => setContactEmail(e.target.value)}
                                    placeholder="billing@company.pk"
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Country / Region
                                </label>
                                <select
                                    value={countryCode}
                                    onChange={(e) => {
                                        const next = e.target.value as CountryCode;
                                        const nextProf = getCountryProfile(next);
                                        setCountryCode(next);
                                        setBillingCurrency(nextProf.defaultCurrency);
                                    }}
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
                                    value={billingCurrency}
                                    onChange={(e) => setBillingCurrency(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                                >
                                    {CURRENCY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Contact Phone
                                </label>
                                <input
                                    type="text"
                                    value={contactPhone}
                                    onChange={(e) => setContactPhone(e.target.value)}
                                    placeholder={detailProfile.phonePlaceholder}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    City
                                </label>
                                <input
                                    type="text"
                                    list="fzp-detail-cities"
                                    value={city}
                                    onChange={(e) => setCity(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                                <datalist id="fzp-detail-cities">
                                    {detailProfile.sampleCities.map((c) => (
                                        <option key={c} value={c} />
                                    ))}
                                </datalist>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    {detailProfile.primaryTaxIdLabel}
                                </label>
                                <input
                                    type="text"
                                    value={ntnNumber}
                                    onChange={(e) => setNtnNumber(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Plan Tier
                                </label>
                                <select
                                    value={planTier}
                                    onChange={(e) => setPlanTier(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                                >
                                    <option value="Starter">Starter</option>
                                    <option value="Growth">Growth</option>
                                    <option value="Enterprise">Enterprise</option>
                                    <option value="Custom">Custom</option>
                                </select>
                            </div>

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
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-bold focus:outline-none focus:border-[#e42b0c]"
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
                                <div className="flex items-center justify-between mb-1">
                                    <label className="font-semibold text-[#364153]">
                                        Subscription Expiry Date
                                    </label>
                                    <div className="space-x-1.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSubscriptionExpiresAt((cur) =>
                                                    addDaysToDateInput(cur, 30)
                                                )
                                            }
                                            className="text-[10px] font-bold text-[#e42b0c] hover:underline cursor-pointer"
                                        >
                                            +30d
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSubscriptionExpiresAt((cur) =>
                                                    addDaysToDateInput(cur, 365)
                                                )
                                            }
                                            className="text-[10px] font-bold text-[#e42b0c] hover:underline cursor-pointer"
                                        >
                                            +1yr
                                        </button>
                                    </div>
                                </div>
                                <input
                                    type="date"
                                    value={subscriptionExpiresAt}
                                    onChange={(e) => setSubscriptionExpiresAt(e.target.value)}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>

                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    Max Users (Licensed Seats)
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
                                    Max Concurrent Sessions / User
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={25}
                                    value={maxSessionsPerUser}
                                    onChange={(e) => setMaxSessionsPerUser(Number(e.target.value))}
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#364153] mb-1">
                                    AI Copilot Monthly Quota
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

                        {/* Internal Notes & Auto-Suspend Toggle */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
                            <div className="lg:col-span-8">
                                <label className="block text-xs font-semibold text-[#364153] mb-1">
                                    Internal Platform Owner Notes (Private)
                                </label>
                                <textarea
                                    rows={2}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Contract terms, commercial contacts, bank account reference notes..."
                                    className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs focus:outline-none focus:border-[#e42b0c]"
                                />
                            </div>

                            <div className="lg:col-span-4 flex items-center">
                                <label className="w-full flex items-center justify-between gap-3 rounded-lg border border-[#e5e7eb] bg-[#f5f5f5] p-3.5 cursor-pointer select-none">
                                    <div>
                                        <div className="text-xs font-bold text-[#101828]">
                                            Auto-Suspend on Overdue
                                        </div>
                                        <div className="text-[11px] text-[#676767] mt-0.5">
                                            Pause access automatically when subscription expires
                                        </div>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={autoSuspendOnOverdue}
                                        onChange={(e) => setAutoSuspendOnOverdue(e.target.checked)}
                                        className="w-4 h-4 accent-[#e42b0c]"
                                    />
                                </label>
                            </div>
                        </div>
                    </div>

                    {/* 10 Module Switch Cards */}
                    <div className="bg-white border border-[#e5e7eb] rounded-lg p-6 shadow-2xs space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e7eb] pb-3">
                            <div>
                                <h2 className="text-base font-bold text-[#101828]">
                                    Module Switchboard ({enabledModules.length} / 10 Active)
                                </h2>
                                <p className="text-xs text-[#676767]">
                                    Disabled modules are hidden from the company's sidebar and blocked at the API boundary.
                                </p>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                                <button
                                    type="button"
                                    onClick={() => setEnabledModules([...ALL_MODULE_KEYS])}
                                    className="px-2.5 py-1 rounded-md border border-[#e5e7eb] hover:bg-[#f5f5f5] font-semibold text-[#101828] cursor-pointer"
                                >
                                    Enable All 10
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setEnabledModules([])}
                                    className="px-2.5 py-1 rounded-md border border-[#e5e7eb] hover:bg-[#f5f5f5] font-semibold text-[#676767] cursor-pointer"
                                >
                                    Disable All
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {PLATFORM_MODULES.map((mod) => {
                                const enabled = enabledModules.includes(mod.key);
                                return (
                                    <div
                                        key={mod.key}
                                        onClick={() => toggleModule(mod.key)}
                                        className={`rounded-lg border p-4 flex items-start justify-between gap-4 cursor-pointer transition-all select-none ${
                                            enabled
                                                ? "border-[#101828] bg-white shadow-2xs"
                                                : "border-[#e5e7eb] bg-[#f5f5f5]/70 opacity-75 hover:opacity-100"
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-sm text-[#101828]">
                                                    {mod.title}
                                                </span>
                                                <code className="px-1.5 py-0.5 rounded bg-[#f5f5f5] border border-[#e5e7eb] text-[10px] font-mono text-[#4a5565]">
                                                    {mod.key}
                                                </code>
                                            </div>
                                            <p className="text-xs text-[#676767] mt-1 leading-relaxed">
                                                {mod.description}
                                            </p>
                                        </div>

                                        {/* Crisp Switch Pill */}
                                        <div
                                            role="switch"
                                            aria-checked={enabled}
                                            className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                                                enabled ? "bg-[#e42b0c] justify-end" : "bg-[#d4d4d4] justify-start"
                                            }`}
                                        >
                                            <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="pt-4 border-t border-[#e5e7eb] flex justify-end">
                            <button
                                type="submit"
                                disabled={savingConfig}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] disabled:opacity-60 text-white text-sm font-semibold shadow-xs cursor-pointer"
                            >
                                {savingConfig ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Saving Configuration...
                                    </>
                                ) : (
                                    <>
                                        <Save className="w-4 h-4" />
                                        Save Plan, Limits & Modules
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </form>
            )}

            {/* ── TAB 2: Users & Audited Impersonation ────────────────────────── */}
            {activeTab === "users" && (
                <div className="bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                    <div className="px-6 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-bold text-[#101828]">
                                Workspace Users & Audited Support Impersonation
                            </h2>
                            <p className="text-xs text-[#676767]">
                                Manage user seats ({tenant.activeUsersCount}/{tenant.maxUsers} active), reset credentials, or launch an audited support session.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setAddUserModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white text-xs font-semibold cursor-pointer"
                        >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>+ Add User</span>
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-[#f5f5f5] border-b border-[#e5e7eb] text-[#4a5565] uppercase tracking-wider font-semibold">
                                <tr>
                                    <th className="px-5 py-3">User</th>
                                    <th className="px-5 py-3">Roles</th>
                                    <th className="px-5 py-3">Status</th>
                                    <th className="px-5 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e5e7eb]">
                                {usersLoading ? (
                                    <tr>
                                        <td colSpan={4} className="py-12 text-center text-[#676767]">
                                            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#e42b0c]" />
                                            Loading company users...
                                        </td>
                                    </tr>
                                ) : users.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="py-12 text-center text-[#676767]">
                                            No users registered in this workspace yet.
                                        </td>
                                    </tr>
                                ) : (
                                    users.map((u) => (
                                        <tr key={u.id} className="hover:bg-[#f5f5f5]/60">
                                            <td className="px-5 py-3.5">
                                                <div className="font-bold text-sm text-[#101828]">
                                                    {u.fullName || "Unnamed User"}
                                                </div>
                                                <div className="text-[11px] text-[#676767]">
                                                    {u.email}
                                                    {u.designation ? ` · ${u.designation}` : ""}
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <div className="flex flex-wrap gap-1">
                                                    {(u.roles || []).map((r) => (
                                                        <span
                                                            key={r}
                                                            className="px-2 py-0.5 rounded bg-[#f5f5f5] border border-[#e5e7eb] font-semibold text-[#364153]"
                                                        >
                                                            {r}
                                                        </span>
                                                    ))}
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5">
                                                {u.isActive ? (
                                                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold uppercase">
                                                        ACTIVE
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-[10px] font-bold uppercase">
                                                        DISABLED
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={!u.isActive || isDeleted}
                                                        onClick={() => setImpersonateTarget(u)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1f1f1f] hover:bg-black disabled:opacity-40 text-white font-semibold cursor-pointer"
                                                    >
                                                        <Eye className="w-3.5 h-3.5 text-[#e42b0c]" />
                                                        <span>Impersonate</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => setResetPwdUser(u)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] font-semibold text-[#364153] cursor-pointer"
                                                    >
                                                        <KeyRound className="w-3.5 h-3.5" />
                                                        <span>Reset Password</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleUserActive(u)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] font-semibold text-[#364153] cursor-pointer"
                                                    >
                                                        <UserCheck className="w-3.5 h-3.5" />
                                                        <span>{u.isActive ? "Disable" : "Enable"}</span>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ── TAB 3: Subscriptions & Billing ─────────────────────────────── */}
            {activeTab === "billing" && (
                <div className="bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                    <div className="px-6 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-bold text-[#101828]">
                                Subscription Invoices · {tenant.companyName}
                            </h2>
                            <p className="text-xs text-[#676767]">
                                Issue multi-currency subscription invoices and record Stripe/Card, ACH/Wire, Bank Transfer, Raast, or Cheque payments.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setCreateInvoiceOpen(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white text-xs font-semibold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>+ Create Invoice</span>
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-[#f5f5f5] border-b border-[#e5e7eb] text-[#4a5565] uppercase tracking-wider font-semibold">
                                <tr>
                                    <th className="px-5 py-3">Invoice / Period</th>
                                    <th className="px-5 py-3">Amount</th>
                                    <th className="px-5 py-3">Due Date</th>
                                    <th className="px-5 py-3">Status</th>
                                    <th className="px-5 py-3">Payment Reference</th>
                                    <th className="px-5 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e5e7eb]">
                                {invoicesLoading ? (
                                    <tr>
                                        <td colSpan={6} className="py-12 text-center text-[#676767]">
                                            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#e42b0c]" />
                                            Loading invoices...
                                        </td>
                                    </tr>
                                ) : invoices.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-12 text-center text-[#676767]">
                                            No subscription billing invoices issued for this company yet.
                                        </td>
                                    </tr>
                                ) : (
                                    invoices.map((inv) => {
                                        const isPaid =
                                            (inv.status || "").toLowerCase() === "paid" ||
                                            Boolean(inv.paidAt);
                                        return (
                                            <tr key={inv.id} className="hover:bg-[#f5f5f5]/60">
                                                <td className="px-5 py-3.5">
                                                    <div className="font-bold text-[#101828]">
                                                        {inv.periodLabel}
                                                    </div>
                                                    <div className="text-[11px] font-mono text-[#8a8a8a]">
                                                        {inv.invoiceNumber || `INV-${inv.id}`}
                                                    </div>
                                                </td>
                                                <td className="px-5 py-3.5 font-bold text-[#101828]">
                                                    {formatCompanyMoney(getInvoiceAmount(inv), getInvoiceCurrency(inv))}
                                                </td>
                                                <td className="px-5 py-3.5 text-[#364153]">
                                                    {formatPlatformDate(inv.dueDate)}
                                                </td>
                                                <td className="px-5 py-3.5">
                                                    {isPaid ? (
                                                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold uppercase">
                                                            PAID
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold uppercase">
                                                            {inv.status || "PENDING"}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-5 py-3.5 text-[#4a5565]">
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
                                                            {inv.paidAt && (
                                                                <div className="text-[10px] text-[#8a8a8a]">
                                                                    {formatPlatformDate(inv.paidAt)}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[#8a8a8a]">—</span>
                                                    )}
                                                </td>
                                                <td className="px-5 py-3.5 text-right">
                                                    {!isPaid ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => setPayInvoiceTarget(inv)}
                                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                                                        >
                                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                                            <span>Record Payment</span>
                                                        </button>
                                                    ) : (
                                                        <span className="text-emerald-700 font-semibold">
                                                            Settled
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
            )}

            {/* ── TAB 4: Danger Zone ──────────────────────────────────────────── */}
            {activeTab === "danger" && (
                <div className="space-y-4">
                    {isFlagship && (
                        <div className="rounded-lg border border-[#1f1f1f] bg-[#1f1f1f] text-white p-4 flex items-start gap-3">
                            <Lock className="w-5 h-5 text-[#e42b0c] shrink-0 mt-0.5" />
                            <div className="text-xs">
                                <div className="font-bold text-sm">
                                    Flagship Tenant Protection Enabled (Tenant #3)
                                </div>
                                <p className="text-[#d4d4d4] mt-0.5">
                                    This flagship production tenant is hardware-locked against accidental suspension, soft-deletion, or permanent purge.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Soft Delete / Restore Card */}
                    <div className="bg-white border border-red-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <h3 className="text-sm font-bold text-[#101828]">
                                {isDeleted
                                    ? "Restore Company from Trash"
                                    : "Soft-Delete Company (Move to Trash)"}
                            </h3>
                            <p className="text-xs text-[#4a5565] mt-0.5 max-w-xl">
                                {isDeleted
                                    ? `Moved to Trash on ${formatPlatformDate(tenant.deletedAt)}. Restoring re-enables the workspace with all data intact.`
                                    : "Immediately revokes all active user logins and hides the company from active operations while preserving data in Trash for recovery or export."}
                            </p>
                        </div>

                        {isDeleted ? (
                            <button
                                type="button"
                                disabled={actionLoading}
                                onClick={handleRestore}
                                className="px-4 py-2 rounded-lg bg-[#1f1f1f] hover:bg-black text-white text-xs font-semibold cursor-pointer"
                            >
                                Restore Workspace
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={isFlagship || actionLoading}
                                onClick={() => setTrashModalOpen(true)}
                                className="px-4 py-2 rounded-lg bg-[#dc2626] hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                            >
                                Move to Trash
                            </button>
                        )}
                    </div>

                    {/* Permanent Purge Card */}
                    <div className="bg-white border border-red-300 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-[#dc2626]">
                                    Permanent Irreversible Purge
                                </h3>
                                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold uppercase">
                                    Requires Live TOTP
                                </span>
                            </div>
                            <p className="text-xs text-[#4a5565] mt-1 max-w-xl">
                                Permanently wipes all database records, users, quotations, work orders, invoices, and uploaded files for this tenant.{" "}
                                {!isDeleted && (
                                    <strong className="text-[#101828]">
                                        Company must be moved to Trash before permanent purge is unlocked.
                                    </strong>
                                )}
                            </p>
                        </div>

                        <button
                            type="button"
                            disabled={!isDeleted || isFlagship || actionLoading}
                            onClick={() => {
                                setPurgeConfirmName("");
                                setPurgeTotpCode("");
                                setPurgeModalOpen(true);
                            }}
                            className="px-4 py-2 rounded-lg bg-[#dc2626] hover:bg-red-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
                        >
                            Permanently Purge Company...
                        </button>
                    </div>
                </div>
            )}

            {/* ── MODAL: Suspend Company ──────────────────────────────────────── */}
            {suspendModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSuspendConfirm}
                        className="bg-white border border-[#e5e7eb] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-[#101828]">
                                Suspend {tenant.companyName}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setSuspendModalOpen(false)}
                                className="text-[#8a8a8a] hover:text-[#101828]"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <p className="text-xs text-[#4a5565]">
                            All active tenant users will be signed out immediately and blocked from signing in until reactivated.
                        </p>
                        <div>
                            <label className="block text-xs font-semibold text-[#364153] mb-1">
                                Suspension Reason (Recorded in Audit Log) *
                            </label>
                            <textarea
                                required
                                rows={3}
                                value={suspendReason}
                                onChange={(e) => setSuspendReason(e.target.value)}
                                placeholder="e.g. Overdue subscription invoice INV-104 past grace period"
                                className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs focus:outline-none focus:border-[#e42b0c]"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setSuspendModalOpen(false)}
                                className="px-4 py-2 rounded-lg border border-[#e5e7eb] text-xs font-semibold text-[#364153]"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={actionLoading}
                                className="px-4 py-2 rounded-lg bg-[#dc2626] hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                            >
                                {actionLoading ? "Suspending..." : "Confirm Suspension"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── MODAL: Move to Trash (Soft-Delete) ──────────────────────────── */}
            {trashModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSoftDeleteConfirm}
                        className="bg-white border border-[#e5e7eb] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-[#dc2626]">
                                Move {tenant.companyName} to Trash
                            </h3>
                            <button
                                type="button"
                                onClick={() => setTrashModalOpen(false)}
                                className="text-[#8a8a8a] hover:text-[#101828]"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <p className="text-xs text-[#4a5565]">
                            This soft-deletes the workspace and terminates all active sessions. You can still restore it from the Trash tab later.
                        </p>
                        <div>
                            <label className="block text-xs font-semibold text-[#364153] mb-1">
                                Reason (Optional)
                            </label>
                            <input
                                type="text"
                                value={trashReason}
                                onChange={(e) => setTrashReason(e.target.value)}
                                placeholder="e.g. Subscription cancelled by client"
                                className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs focus:outline-none focus:border-[#e42b0c]"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setTrashModalOpen(false)}
                                className="px-4 py-2 rounded-lg border border-[#e5e7eb] text-xs font-semibold text-[#364153]"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={actionLoading}
                                className="px-4 py-2 rounded-lg bg-[#dc2626] hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                            >
                                {actionLoading ? "Moving to Trash..." : "Move to Trash"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── MODAL: Permanent Purge (Exact Name + TOTP) ──────────────────── */}
            {purgeModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                    <form
                        onSubmit={handlePurgeConfirm}
                        className="bg-white border-2 border-[#dc2626] rounded-lg max-w-md w-full p-6 space-y-4 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 text-[#dc2626]">
                                <AlertTriangle className="w-5 h-5" />
                                <h3 className="text-base font-bold">Permanent Company Purge</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPurgeModalOpen(false)}
                                className="text-[#8a8a8a] hover:text-[#101828]"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-900 leading-relaxed">
                            <strong>WARNING:</strong> This action permanently destroys all data for{" "}
                            <strong>{tenant.companyName}</strong> and cannot be undone. Consider clicking{" "}
                            <strong>Export .zip</strong> first.
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-[#364153] mb-1">
                                Type <code className="font-bold text-[#101828]">{tenant.companyName}</code> to confirm *
                            </label>
                            <input
                                type="text"
                                required
                                value={purgeConfirmName}
                                onChange={(e) => setPurgeConfirmName(e.target.value)}
                                placeholder={tenant.companyName}
                                className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#dc2626]"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-[#364153] mb-1">
                                Live 6-Digit Authenticator TOTP Code *
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={8}
                                required
                                value={purgeTotpCode}
                                onChange={(e) => setPurgeTotpCode(e.target.value.replace(/[^0-9]/g, ""))}
                                placeholder="000000"
                                className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-center font-mono text-base font-bold tracking-[0.3em] focus:outline-none focus:border-[#dc2626]"
                            />
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setPurgeModalOpen(false)}
                                className="px-4 py-2 rounded-lg border border-[#e5e7eb] text-xs font-semibold text-[#364153]"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={
                                    actionLoading ||
                                    purgeConfirmName !== tenant.companyName ||
                                    purgeTotpCode.length < 6
                                }
                                className="px-4 py-2 rounded-lg bg-[#dc2626] hover:bg-red-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                            >
                                {actionLoading ? "Purging..." : "Permanently Purge Data"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── MODAL: Add User ─────────────────────────────────────────────── */}
            {addUserModalOpen && (
                <AddTenantUserModal
                    tenantId={tenant.id}
                    companyName={tenant.companyName}
                    onClose={() => setAddUserModalOpen(false)}
                    onCreated={() => {
                        setAddUserModalOpen(false);
                        loadUsers();
                        loadTenant();
                    }}
                />
            )}

            {/* ── MODAL: Reset User Password ──────────────────────────────────── */}
            {resetPwdUser && (
                <ResetUserPasswordModal
                    tenantId={tenant.id}
                    user={resetPwdUser}
                    onClose={() => setResetPwdUser(null)}
                />
            )}

            {/* ── MODAL: Audited Impersonation ────────────────────────────────── */}
            {impersonateTarget && (
                <ImpersonateUserModal
                    tenant={tenant}
                    user={impersonateTarget}
                    onClose={() => setImpersonateTarget(null)}
                />
            )}

            {/* ── MODAL: Create Invoice ───────────────────────────────────────── */}
            {createInvoiceOpen && (
                <CreateCompanyInvoiceModal
                    tenantId={tenant.id}
                    companyName={tenant.companyName}
                    defaultAmountPkr={getTenantFee(tenant)}
                    defaultCurrency={tenantDisplayCurrency}
                    onClose={() => setCreateInvoiceOpen(false)}
                    onCreated={() => {
                        setCreateInvoiceOpen(false);
                        loadInvoices();
                    }}
                />
            )}

            {/* ── MODAL: Record PKR Payment ───────────────────────────────────── */}
            {payInvoiceTarget && (
                <RecordPaymentModal
                    invoice={payInvoiceTarget}
                    companyName={tenant.companyName}
                    onClose={() => setPayInvoiceTarget(null)}
                    onPaid={() => {
                        setPayInvoiceTarget(null);
                        loadInvoices();
                        loadTenant();
                    }}
                />
            )}
        </div>
    );
};

// ── Sub-Modals ───────────────────────────────────────────────────────────────

const AddTenantUserModal: React.FC<{
    tenantId: number;
    companyName: string;
    onClose: () => void;
    onCreated: () => void;
}> = ({ tenantId, companyName, onClose, onCreated }) => {
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [role, setRole] = useState("Engineer");
    const [designation, setDesignation] = useState("");
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            await platformApi.createTenantUser(tenantId, {
                fullName: fullName.trim(),
                email: email.trim(),
                password,
                role,
                designation: designation.trim() || undefined,
            });
            toast.success(`Added ${fullName} to ${companyName}.`);
            onCreated();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to create user."));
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
                    <h3 className="text-base font-bold text-[#101828]">
                        Add User · {companyName}
                    </h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Full Name *</label>
                    <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Usman Tariq"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>
                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Email *</label>
                    <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="usman@company.pk"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Role *</label>
                        <select
                            value={role}
                            onChange={(e) => setRole(e.target.value)}
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                        >
                            {TENANT_ROLES.map((r) => (
                                <option key={r} value={r}>
                                    {r}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Designation</label>
                        <input
                            type="text"
                            value={designation}
                            onChange={(e) => setDesignation(e.target.value)}
                            placeholder="Senior Engineer"
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                        />
                    </div>
                </div>
                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Temporary Password *</label>
                    <input
                        type="text"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg border border-[#e5e7eb] font-semibold text-[#364153]"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                    >
                        {saving ? "Creating..." : "Create User"}
                    </button>
                </div>
            </form>
        </div>
    );
};

const ResetUserPasswordModal: React.FC<{
    tenantId: number;
    user: PlatformTenantUserDto;
    onClose: () => void;
}> = ({ tenantId, user, onClose }) => {
    const [newPassword, setNewPassword] = useState("");
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            await platformApi.resetTenantUserPassword(tenantId, user.id, newPassword);
            toast.success(`Password reset for ${user.email}. Active sessions revoked.`);
            onClose();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to reset password."));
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
                    <h3 className="text-base font-bold text-[#101828]">Reset User Password</h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <p className="text-[#4a5565]">
                    Set a new password for <strong className="text-[#101828]">{user.fullName}</strong> ({user.email}).
                </p>
                <div>
                    <label className="block font-semibold text-[#364153] mb-1">New Password *</label>
                    <input
                        type="text"
                        required
                        minLength={8}
                        autoFocus
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Enter strong new password"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>
                <div className="flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg border border-[#e5e7eb] font-semibold text-[#364153]"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                    >
                        {saving ? "Updating..." : "Reset Password"}
                    </button>
                </div>
            </form>
        </div>
    );
};

const ImpersonateUserModal: React.FC<{
    tenant: PlatformTenantDetail;
    user: PlatformTenantUserDto;
    onClose: () => void;
}> = ({ tenant, user, onClose }) => {
    const [readOnly, setReadOnly] = useState(true); // Default ON (Recommended)
    const [reason, setReason] = useState("");
    const [launching, setLaunching] = useState(false);

    const handleLaunch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!reason.trim()) {
            toast.error("A support reason is mandatory for audited impersonation.");
            return;
        }
        setLaunching(true);
        try {
            const res = await platformApi.impersonateTenantUser(tenant.id, {
                userId: user.id,
                reason: reason.trim(),
                readOnly,
            });
            clearTrialCache();
            setImpersonationSession({
                ...res,
                companyName: tenant.companyName,
            });
            // Navigate cleanly so AuthContext initializes the tenant impersonation token
            window.location.href = "/dashboard";
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to start support impersonation session."));
            setLaunching(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
            <form
                onSubmit={handleLaunch}
                className="bg-white border border-[#e5e7eb] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl text-xs"
            >
                <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#101828]">
                        Start Audited Support Session
                    </h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] p-3">
                    <div className="font-bold text-[#101828] text-sm">{user.fullName}</div>
                    <div className="text-[#4a5565]">
                        {user.email} · {tenant.companyName}
                    </div>
                </div>

                {/* Read-Only Mode Toggle (Default ON) */}
                <label
                    className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 cursor-pointer select-none ${
                        readOnly
                            ? "border-emerald-300 bg-emerald-50/60"
                            : "border-amber-300 bg-amber-50/70"
                    }`}
                >
                    <div>
                        <div className="font-bold text-[#101828] flex items-center gap-1.5">
                            <span>Read-Only Mode (Recommended)</span>
                        </div>
                        <p className="text-[11px] text-[#4a5565] mt-0.5 leading-relaxed">
                            {readOnly
                                ? "Safe inspection mode: blocks all write/delete API calls while allowing full UI visibility."
                                : "Full Write Access enabled: mutations are permitted and permanently logged against your platform identity."}
                        </p>
                    </div>
                    <input
                        type="checkbox"
                        checked={readOnly}
                        onChange={(e) => setReadOnly(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#e42b0c]"
                    />
                </label>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">
                        Mandatory Support Reason (Recorded in Audit Log) *
                    </label>
                    <textarea
                        required
                        rows={3}
                        autoFocus
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Investigating BOQ PDF export layout reported by CEO on WhatsApp"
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
                        disabled={launching || !reason.trim()}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                        {launching ? (
                            <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Launching Workspace...
                            </>
                        ) : (
                            <>
                                <Eye className="w-3.5 h-3.5" />
                                Enter Workspace ({readOnly ? "Read-Only" : "Full Access"})
                            </>
                        )}
                    </button>
                </div>
            </form>
        </div>
    );
};

export const CreateCompanyInvoiceModal: React.FC<{
    tenantId: number;
    companyName: string;
    defaultAmountPkr: number;
    defaultCurrency?: string;
    onClose: () => void;
    onCreated: () => void;
}> = ({ tenantId, companyName, defaultAmountPkr, defaultCurrency = "PKR", onClose, onCreated }) => {
    const now = new Date();
    const defaultPeriod = now.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const defaultDue = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

    const [periodLabel, setPeriodLabel] = useState(defaultPeriod);
    const [currency, setCurrency] = useState(defaultCurrency || "PKR");
    const [amountPkr, setAmountPkr] = useState(defaultAmountPkr || (defaultCurrency === "USD" ? 399 : 30000));
    const [dueDate, setDueDate] = useState(defaultDue);
    const [notes, setNotes] = useState("");
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const amt = Number(amountPkr) || 0;
            await platformApi.createInvoice({
                tenantId,
                periodLabel: periodLabel.trim(),
                currency,
                amount: amt,
                amountPkr: amt,
                dueDate: new Date(`${dueDate}T23:59:59Z`).toISOString(),
                notes: notes.trim() || undefined,
            });
            toast.success(`Issued ${currency} invoice for ${companyName}.`);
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
                    <h3 className="text-base font-bold text-[#101828]">
                        Create Subscription Invoice · {companyName}
                    </h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">Billing Period Label *</label>
                    <input
                        type="text"
                        required
                        value={periodLabel}
                        onChange={(e) => setPeriodLabel(e.target.value)}
                        placeholder="e.g. May 2026 Subscription"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>

                <div className="grid grid-cols-3 gap-3">
                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">Currency *</label>
                        <select
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value)}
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
                        <label className="block font-semibold text-[#364153] mb-1">Amount ({currency}) *</label>
                        <input
                            type="number"
                            required
                            min={1}
                            value={amountPkr}
                            onChange={(e) => setAmountPkr(Number(e.target.value))}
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
                    <label className="block font-semibold text-[#364153] mb-1">Notes (Optional)</label>
                    <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Bank details or commercial remarks..."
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
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                    >
                        {saving ? "Issuing..." : `Issue ${currency} Invoice`}
                    </button>
                </div>
            </form>
        </div>
    );
};

export const RecordPaymentModal: React.FC<{
    invoice: PlatformInvoiceDto;
    companyName?: string | null;
    onClose: () => void;
    onPaid: () => void;
}> = ({ invoice, companyName, onClose, onPaid }) => {
    const invCur = getInvoiceCurrency(invoice);
    const [paymentMethod, setPaymentMethod] = useState<string>(invCur === "PKR" ? "Raast" : "Stripe");
    const [paymentReference, setPaymentReference] = useState("");
    const [shouldExtend, setShouldExtend] = useState(true);
    const [extendDays, setExtendDays] = useState(30);
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!paymentReference.trim()) {
            toast.error("Enter a transaction / cheque reference number.");
            return;
        }
        setSaving(true);
        try {
            await platformApi.markInvoicePaid(invoice.id, {
                paymentMethod,
                paymentReference: paymentReference.trim(),
                extendDays: shouldExtend ? Number(extendDays) || 30 : 0,
            });
            toast.success("Payment recorded & subscription updated.");
            onPaid();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to record payment."));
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
                    <h3 className="text-base font-bold text-[#101828]">Record Payment</h3>
                    <button type="button" onClick={onClose} className="text-[#8a8a8a] hover:text-[#101828]">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] p-3 flex items-center justify-between">
                    <div>
                        <div className="font-bold text-[#101828]">
                            {companyName || invoice.companyName || invoice.tenantName || `Tenant #${invoice.tenantId}`}
                        </div>
                        <div className="text-[#676767]">{invoice.periodLabel}</div>
                    </div>
                    <div className="text-base font-extrabold text-[#101828]">
                        {formatCompanyMoney(getInvoiceAmount(invoice), invCur)}
                    </div>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">
                        Payment Channel *
                    </label>
                    <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                    >
                        {PAYMENT_METHODS.map((pm) => (
                            <option key={pm.value} value={pm.value}>
                                {pm.label}
                            </option>
                        ))}
                    </select>
                </div>

                <div>
                    <label className="block font-semibold text-[#364153] mb-1">
                        Transaction / IBFT / Cheque Reference *
                    </label>
                    <input
                        type="text"
                        required
                        autoFocus
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="e.g. RAAST-994820184 or Meezan Cheque #441209"
                        className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#e42b0c]"
                    />
                </div>

                <div className="rounded-lg border border-[#e5e7eb] bg-[#f5f5f5] p-3 space-y-2">
                    <label className="flex items-center justify-between cursor-pointer select-none">
                        <span className="font-semibold text-[#101828]">
                            Extend Company Subscription Expiry
                        </span>
                        <input
                            type="checkbox"
                            checked={shouldExtend}
                            onChange={(e) => setShouldExtend(e.target.checked)}
                            className="w-4 h-4 accent-[#e42b0c]"
                        />
                    </label>

                    {shouldExtend && (
                        <div className="flex items-center gap-2 pt-1">
                            <input
                                type="number"
                                min={1}
                                max={1825}
                                value={extendDays}
                                onChange={(e) => setExtendDays(Number(e.target.value))}
                                className="w-24 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-sm font-bold text-[#101828]"
                            />
                            <span className="text-[#4a5565]">days (+30 days standard monthly renewal)</span>
                        </div>
                    )}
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
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold cursor-pointer"
                    >
                        {saving ? "Recording..." : "Mark Paid"}
                    </button>
                </div>
            </form>
        </div>
    );
};
