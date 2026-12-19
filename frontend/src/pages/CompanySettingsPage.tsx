import React, { useState, useEffect, useMemo } from "react";
import {
    Building2,
    Percent,
    ShieldCheck,
    Save,
    Loader2,
    Hash,
    Landmark,
    FileSignature,
    UserCheck,
    Mail,
    Check,
    X,
    RefreshCw,
    Plus,
    Globe
} from "lucide-react";
import { toast } from "react-hot-toast";
import { apiClient } from "../services/apiClient";
import { authService } from "../services/authService";
import { useAuth } from "../auth/AuthContext";
import {
    COUNTRY_OPTIONS,
    CURRENCY_OPTIONS,
    TIMEZONE_OPTIONS,
    CountryCode,
    getCountryProfile,
    normalizeCountryCode
} from "../utils/countryProfile";

export interface WorkflowRulesDto {
    ceoEmails: string[];
    directorEmails: string[];
    accountsNotifyEmails: string[];
    estimationLeadEmails: string[];
    submitterApproverMap: Record<string, string>;
}

export interface TenantSettingsDto {
    tenantId?: number;
    legalName: string;
    displayName: string;
    tagline: string;
    ntnNumber: string;
    strnNumber: string;
    phone: string;
    secondaryPhone: string;
    supportEmail: string;
    website: string;
    headOfficeAddress: string;
    regionalOfficesJson: string;
    logoUrl: string;
    headerImageUrl: string;
    footerImageUrl: string;
    stampUrl: string;
    useLegacyStaticLetterhead: boolean;
    signatoryName: string;
    signatoryTitle: string;
    signatoryPhone: string;
    signatoryEmail: string;
    estimationSignatoryName: string;
    estimationSignatoryTitle: string;
    estimationSignatoryPhone: string;
    estimationSignatoryEmail: string;
    invoiceIssuerName: string;
    invoiceIssuerEmail: string;
    primaryBankName: string;
    primaryBankAccountTitle: string;
    primaryBankIban: string;
    secondaryBankName: string;
    secondaryBankAccountTitle: string;
    secondaryBankIban: string;
    monthlyReportEmails: string;
    countryCode: string;
    currency: string;
    timeZone: string;
    defaultGstPercent: number;
    defaultProvincialTaxPercent: number;
    defaultIncomeTaxPercent: number;
    quotationPrefix: string;
    invoicePrefix: string;
    employeePrefix: string;
    arfPrefix: string;
    poPrefix: string;
    workOrderPrefix: string;
    workflowRules: WorkflowRulesDto;
}

export interface UserCapabilityOverrideDto {
    userId: string;
    email: string;
    fullName: string;
    capability: string;
    isGranted: boolean;
}

export interface CompanyPermissionsDto {
    allCapabilities: string[];
    roleCapabilities: Record<string, string[]>;
    userOverrides: UserCapabilityOverrideDto[];
}

const CAPABILITY_META: Record<string, { label: string; description: string }> = {
    "ceo.override": {
        label: "CEO Override & Final Approval",
        description: "Final ARF/Application/Vehicle approvals, ARF Exceptions, and post-submit expense edits"
    },
    "director.approve": {
        label: "Director Stage-1 Approval",
        description: "Stage-1 approval on Amount Request Forms, Application Forms, and Vehicle Travel Forms"
    },
    "accounts.access": {
        label: "Accounts Module Access",
        description: "Access ARF Dashboard, Expense Auditor, ARF Returns, and finance notifications"
    },
    "accounts.release_payment": {
        label: "Release Payments & Cheques",
        description: "Disburse ARF funds, edit payment records, and manage company cheques"
    },
    "quotations.approve": {
        label: "Approve Quotations & Assign BOQs",
        description: "Approve pending estimation quotes and assign BOQ/Drawings leads to estimators"
    },
    "supply_quotations.access": {
        label: "Supply Quotations & Sales Invoices",
        description: "Create and manage Supply Quotations and Sales Tax Invoices"
    },
    "products.manage": {
        label: "Products Catalog Management",
        description: "Manage product catalog items, pricing, and item categories"
    },
    "sales.team_view": {
        label: "Sales Team & Call Lead Access",
        description: "Register leads by call and bypass mandatory site photo checkouts"
    },
    "settings.manage": {
        label: "Company Settings & Permissions",
        description: "Configure company identity, tax defaults, capability matrix, and workflow routing"
    }
};

const DEFAULT_CAPABILITIES = Object.keys(CAPABILITY_META);

const STANDARD_MATRIX_ROLES = [
    "Project Director",
    "Accounts Head",
    "Accounts Assistant",
    "Estimation",
    "Salesman",
    "Procurement Head",
    "Procurement Executive",
    "Regional Head",
    "Site Supervisor",
    "Engineer"
];

const EMPTY_SETTINGS: TenantSettingsDto = {
    legalName: "",
    displayName: "",
    tagline: "",
    ntnNumber: "",
    strnNumber: "",
    phone: "",
    secondaryPhone: "",
    supportEmail: "",
    website: "",
    headOfficeAddress: "",
    regionalOfficesJson: "[]",
    logoUrl: "",
    headerImageUrl: "",
    footerImageUrl: "",
    stampUrl: "",
    useLegacyStaticLetterhead: false,
    signatoryName: "",
    signatoryTitle: "",
    signatoryPhone: "",
    signatoryEmail: "",
    estimationSignatoryName: "",
    estimationSignatoryTitle: "",
    estimationSignatoryPhone: "",
    estimationSignatoryEmail: "",
    invoiceIssuerName: "",
    invoiceIssuerEmail: "",
    primaryBankName: "",
    primaryBankAccountTitle: "",
    primaryBankIban: "",
    secondaryBankName: "",
    secondaryBankAccountTitle: "",
    secondaryBankIban: "",
    monthlyReportEmails: "",
    countryCode: "PK",
    currency: "PKR",
    timeZone: "Asia/Karachi",
    defaultGstPercent: 18,
    defaultProvincialTaxPercent: 15,
    defaultIncomeTaxPercent: 0,
    quotationPrefix: "QTN",
    invoicePrefix: "INV",
    employeePrefix: "EMP",
    arfPrefix: "ARF",
    poPrefix: "PO",
    workOrderPrefix: "WO",
    workflowRules: {
        ceoEmails: [],
        directorEmails: [],
        accountsNotifyEmails: [],
        estimationLeadEmails: [],
        submitterApproverMap: {}
    }
};

type SettingsTab = "branding" | "taxes" | "capabilities";

const parseEmailList = (raw: string): string[] =>
    raw
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.length > 0);

export const CompanySettingsPage: React.FC = () => {
    const { refreshCompanyMe } = useAuth();
    const [activeTab, setActiveTab] = useState<SettingsTab>("branding");
    const [loading, setLoading] = useState<boolean>(true);
    const [saving, setSaving] = useState<boolean>(false);

    const [settings, setSettings] = useState<TenantSettingsDto>(EMPTY_SETTINGS);
    const [permissions, setPermissions] = useState<CompanyPermissionsDto>({
        allCapabilities: DEFAULT_CAPABILITIES,
        roleCapabilities: {},
        userOverrides: []
    });
    const [tenantUsers, setTenantUsers] = useState<any[]>([]);
    const [availableRoles, setAvailableRoles] = useState<string[]>(STANDARD_MATRIX_ROLES);

    // Comma-separated inputs for workflow notification lists
    const [ceoEmailsInput, setCeoEmailsInput] = useState<string>("");
    const [directorEmailsInput, setDirectorEmailsInput] = useState<string>("");
    const [accountsEmailsInput, setAccountsEmailsInput] = useState<string>("");
    const [estimationEmailsInput, setEstimationEmailsInput] = useState<string>("");

    // Role cell loading tracking
    const [togglingCell, setTogglingCell] = useState<string | null>(null);

    // User override form state
    const [selectedUserId, setSelectedUserId] = useState<string>("");
    const [selectedOverrideCap, setSelectedOverrideCap] = useState<string>(DEFAULT_CAPABILITIES[0]);
    const [selectedOverrideGrant, setSelectedOverrideGrant] = useState<boolean>(true);
    const [savingUserOverride, setSavingUserOverride] = useState<boolean>(false);

    const loadAll = async () => {
        setLoading(true);
        try {
            const [settingsRes, permsRes, usersRes, rolesRes] = await Promise.all([
                apiClient.get<TenantSettingsDto>("/company/settings"),
                apiClient.get<CompanyPermissionsDto>("/company/permissions").catch(() => ({
                    data: {
                        allCapabilities: DEFAULT_CAPABILITIES,
                        roleCapabilities: {},
                        userOverrides: []
                    } as CompanyPermissionsDto
                })),
                authService.getUsers().catch(() => []),
                authService.getRoles().catch(() => [])
            ]);

            const s = settingsRes.data;
            const mergedWorkflow: WorkflowRulesDto = {
                ceoEmails: s?.workflowRules?.ceoEmails ?? [],
                directorEmails: s?.workflowRules?.directorEmails ?? [],
                accountsNotifyEmails: s?.workflowRules?.accountsNotifyEmails ?? [],
                estimationLeadEmails: s?.workflowRules?.estimationLeadEmails ?? [],
                submitterApproverMap: s?.workflowRules?.submitterApproverMap ?? {}
            };

            const normalizedSettings: TenantSettingsDto = {
                ...EMPTY_SETTINGS,
                ...s,
                legalName: s?.legalName ?? "",
                displayName: s?.displayName ?? "",
                tagline: s?.tagline ?? "",
                ntnNumber: s?.ntnNumber ?? "",
                strnNumber: s?.strnNumber ?? "",
                phone: s?.phone ?? "",
                secondaryPhone: s?.secondaryPhone ?? "",
                supportEmail: s?.supportEmail ?? "",
                website: s?.website ?? "",
                headOfficeAddress: s?.headOfficeAddress ?? "",
                regionalOfficesJson: s?.regionalOfficesJson ?? "[]",
                logoUrl: s?.logoUrl ?? "",
                headerImageUrl: s?.headerImageUrl ?? "",
                footerImageUrl: s?.footerImageUrl ?? "",
                stampUrl: s?.stampUrl ?? "",
                useLegacyStaticLetterhead: Boolean(s?.useLegacyStaticLetterhead),
                signatoryName: s?.signatoryName ?? "",
                signatoryTitle: s?.signatoryTitle ?? "",
                signatoryPhone: s?.signatoryPhone ?? "",
                signatoryEmail: s?.signatoryEmail ?? "",
                estimationSignatoryName: s?.estimationSignatoryName ?? "",
                estimationSignatoryTitle: s?.estimationSignatoryTitle ?? "",
                estimationSignatoryPhone: s?.estimationSignatoryPhone ?? "",
                estimationSignatoryEmail: s?.estimationSignatoryEmail ?? "",
                invoiceIssuerName: s?.invoiceIssuerName ?? "",
                invoiceIssuerEmail: s?.invoiceIssuerEmail ?? "",
                primaryBankName: s?.primaryBankName ?? "",
                primaryBankAccountTitle: s?.primaryBankAccountTitle ?? "",
                primaryBankIban: s?.primaryBankIban ?? "",
                secondaryBankName: s?.secondaryBankName ?? "",
                secondaryBankAccountTitle: s?.secondaryBankAccountTitle ?? "",
                secondaryBankIban: s?.secondaryBankIban ?? "",
                monthlyReportEmails: s?.monthlyReportEmails ?? "",
                countryCode: normalizeCountryCode(s?.countryCode),
                currency: s?.currency || getCountryProfile(s?.countryCode).defaultCurrency,
                timeZone: s?.timeZone || "Asia/Karachi",
                defaultGstPercent: typeof s?.defaultGstPercent === "number" ? s.defaultGstPercent : 18,
                defaultProvincialTaxPercent:
                    typeof s?.defaultProvincialTaxPercent === "number" ? s.defaultProvincialTaxPercent : 15,
                defaultIncomeTaxPercent:
                    typeof s?.defaultIncomeTaxPercent === "number" ? s.defaultIncomeTaxPercent : 0,
                quotationPrefix: s?.quotationPrefix ?? "QTN",
                invoicePrefix: s?.invoicePrefix ?? "INV",
                employeePrefix: s?.employeePrefix ?? "EMP",
                arfPrefix: s?.arfPrefix ?? "ARF",
                poPrefix: s?.poPrefix ?? "PO",
                workOrderPrefix: s?.workOrderPrefix ?? "WO",
                workflowRules: mergedWorkflow
            };

            setSettings(normalizedSettings);
            setCeoEmailsInput(mergedWorkflow.ceoEmails.join(", "));
            setDirectorEmailsInput(mergedWorkflow.directorEmails.join(", "));
            setAccountsEmailsInput(mergedWorkflow.accountsNotifyEmails.join(", "));
            setEstimationEmailsInput(mergedWorkflow.estimationLeadEmails.join(", "));

            const p = permsRes.data;
            const mergedCaps = Array.from(
                new Set([...DEFAULT_CAPABILITIES, ...(p?.allCapabilities ?? [])])
            );
            setPermissions({
                allCapabilities: mergedCaps,
                roleCapabilities: p?.roleCapabilities ?? {},
                userOverrides: p?.userOverrides ?? []
            });

            setTenantUsers(Array.isArray(usersRes) ? usersRes : []);

            // Build clean role list excluding Customer / CEO (CEO has implicit full access)
            const roleKeysFromPerms = Object.keys(p?.roleCapabilities ?? {});
            const combinedRoles = Array.from(
                new Set([...STANDARD_MATRIX_ROLES, ...roleKeysFromPerms, ...(Array.isArray(rolesRes) ? rolesRes : [])])
            ).filter((r) => r && r !== "Customer" && r !== "Client" && r !== "Customers" && r !== "CEO" && r !== "Admin");

            if (combinedRoles.length > 0) {
                setAvailableRoles(combinedRoles);
            }
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to load company settings.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    const updateField = <K extends keyof TenantSettingsDto>(field: K, value: TenantSettingsDto[K]) => {
        setSettings((prev) => ({ ...prev, [field]: value }));
    };

    const profile = useMemo(() => getCountryProfile(settings.countryCode), [settings.countryCode]);

    const currencyOptions = useMemo(
        () =>
            CURRENCY_OPTIONS.some((o) => o.value === settings.currency) || !settings.currency
                ? CURRENCY_OPTIONS
                : [...CURRENCY_OPTIONS, { value: settings.currency, label: settings.currency }],
        [settings.currency]
    );

    const timeZoneOptions = useMemo(
        () =>
            TIMEZONE_OPTIONS.some((o) => o.value === settings.timeZone) || !settings.timeZone
                ? TIMEZONE_OPTIONS
                : [...TIMEZONE_OPTIONS, { value: settings.timeZone, label: settings.timeZone }],
        [settings.timeZone]
    );

    // Switching country re-seeds currency / time zone / tax % only when they still equal the previous profile's defaults.
    const handleCountryChange = (nextCode: CountryCode) => {
        setSettings((prev) => {
            const prevProfile = getCountryProfile(prev.countryCode);
            const nextProfile = getCountryProfile(nextCode);
            return {
                ...prev,
                countryCode: nextProfile.code,
                currency: prev.currency === prevProfile.defaultCurrency ? nextProfile.defaultCurrency : prev.currency,
                timeZone: prev.timeZone === prevProfile.defaultTimeZone ? nextProfile.defaultTimeZone : prev.timeZone,
                defaultGstPercent:
                    prev.defaultGstPercent === prevProfile.defaultPrimaryTaxPercent
                        ? nextProfile.defaultPrimaryTaxPercent
                        : prev.defaultGstPercent,
                defaultProvincialTaxPercent:
                    prev.defaultProvincialTaxPercent === prevProfile.defaultSecondaryTaxPercent
                        ? nextProfile.defaultSecondaryTaxPercent
                        : prev.defaultProvincialTaxPercent
            };
        });
    };

    const handleSaveSettings = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setSaving(true);
        try {
            const payload: TenantSettingsDto = {
                ...settings,
                workflowRules: {
                    ...settings.workflowRules,
                    ceoEmails: parseEmailList(ceoEmailsInput),
                    directorEmails: parseEmailList(directorEmailsInput),
                    accountsNotifyEmails: parseEmailList(accountsEmailsInput),
                    estimationLeadEmails: parseEmailList(estimationEmailsInput)
                }
            };
            const res = await apiClient.put<TenantSettingsDto>("/company/settings", payload);
            if (res.data) {
                setSettings((prev) => ({
                    ...prev,
                    ...res.data,
                    workflowRules: res.data.workflowRules ?? payload.workflowRules
                }));
            }
            await refreshCompanyMe();
            toast.success("Company settings saved.");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to save company settings.");
        } finally {
            setSaving(false);
        }
    };

    const handleToggleRoleCapability = async (roleName: string, capability: string, currentlyGranted: boolean) => {
        const cellKey = `${roleName}::${capability}`;
        if (togglingCell === cellKey) return;

        const nextGranted = !currentlyGranted;
        setTogglingCell(cellKey);

        // Optimistic update
        setPermissions((prev) => {
            const currentRoleCaps = prev.roleCapabilities[roleName] ?? [];
            const nextRoleCaps = nextGranted
                ? Array.from(new Set([...currentRoleCaps, capability]))
                : currentRoleCaps.filter((c) => c !== capability);
            return {
                ...prev,
                roleCapabilities: {
                    ...prev.roleCapabilities,
                    [roleName]: nextRoleCaps
                }
            };
        });

        try {
            await apiClient.put("/company/permissions/role", {
                roleName,
                capability,
                isGranted: nextGranted
            });
            await refreshCompanyMe();
            toast.success(`${nextGranted ? "Granted" : "Revoked"} ${capability} for ${roleName}`);
        } catch (err: any) {
            // Rollback
            setPermissions((prev) => {
                const currentRoleCaps = prev.roleCapabilities[roleName] ?? [];
                const rolledBack = currentlyGranted
                    ? Array.from(new Set([...currentRoleCaps, capability]))
                    : currentRoleCaps.filter((c) => c !== capability);
                return {
                    ...prev,
                    roleCapabilities: {
                        ...prev.roleCapabilities,
                        [roleName]: rolledBack
                    }
                };
            });
            toast.error(err?.response?.data?.error || "Failed to update role capability.");
        } finally {
            setTogglingCell(null);
        }
    };

    const handleSaveUserOverride = async (userId: string, capability: string, isGranted: boolean) => {
        if (!userId || !capability) {
            toast.error("Select both a user and a capability.");
            return;
        }
        setSavingUserOverride(true);
        try {
            await apiClient.put("/company/permissions/user", {
                userId,
                capability,
                isGranted
            });

            const targetUser = tenantUsers.find((u) => u.id === userId);
            setPermissions((prev) => {
                const existingIdx = prev.userOverrides.findIndex(
                    (o) => o.userId === userId && o.capability === capability
                );
                const nextOverride: UserCapabilityOverrideDto = {
                    userId,
                    email: targetUser?.email ?? prev.userOverrides[existingIdx]?.email ?? "",
                    fullName: targetUser?.fullName ?? prev.userOverrides[existingIdx]?.fullName ?? "User",
                    capability,
                    isGranted
                };
                const nextList = [...prev.userOverrides];
                if (existingIdx >= 0) {
                    nextList[existingIdx] = nextOverride;
                } else {
                    nextList.unshift(nextOverride);
                }
                return { ...prev, userOverrides: nextList };
            });

            await refreshCompanyMe();
            toast.success(`User override saved (${isGranted ? "Granted" : "Revoked"}).`);
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to update user capability override.");
        } finally {
            setSavingUserOverride(false);
        }
    };

    const activeTenantUsers = useMemo(
        () => tenantUsers.filter((u) => u.isActive !== false),
        [tenantUsers]
    );

    const inputClass =
        "w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/30 focus:border-[#e42b0c] transition-colors";
    const labelClass = "block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5";
    const sectionCardClass = "bg-card border border-border rounded-lg p-6 shadow-xs";

    if (loading) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                <p className="text-sm font-medium">Loading company configuration...</p>
            </div>
        );
    }

    return (
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-6 animate-in fade-in duration-300">
            {/* Orderful Command Deck Header */}
            <div className="bg-card border border-border rounded-lg p-6 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 rounded-lg border border-border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <Building2 className="h-3.5 w-3.5 text-[#e42b0c]" />
                        <span>Tenant Workspace Configuration</span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                        {settings.displayName || settings.legalName || "Company Settings"}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Manage corporate identity, tax & numbering defaults, role capabilities, and workflow routing.
                    </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                    <button
                        type="button"
                        onClick={loadAll}
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-lg border border-border bg-background hover:bg-secondary px-3.5 py-2.5 text-sm font-medium text-foreground transition-colors"
                        title="Reload from server"
                    >
                        <RefreshCw className="h-4 w-4" />
                        <span className="hidden sm:inline">Refresh</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSaveSettings()}
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white px-5 py-2.5 text-sm font-semibold tracking-wide shadow-xs transition-all disabled:opacity-60"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        <span>{saving ? "Saving..." : "Save Settings"}</span>
                    </button>
                </div>
            </div>

            {/* Navigation Tabs */}
            <div className="bg-card border border-border rounded-lg p-1.5 flex flex-wrap gap-1.5 shadow-xs">
                <button
                    type="button"
                    onClick={() => setActiveTab("branding")}
                    className={`flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                        activeTab === "branding"
                            ? "bg-[#e42b0c] text-white shadow-xs"
                            : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                    }`}
                >
                    <Building2 className="h-4 w-4" />
                    <span>1. Branding & Legal Identity</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("taxes")}
                    className={`flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                        activeTab === "taxes"
                            ? "bg-[#e42b0c] text-white shadow-xs"
                            : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                    }`}
                >
                    <Percent className="h-4 w-4" />
                    <span>2. Taxes & Document Numbering</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("capabilities")}
                    className={`flex-1 min-w-[220px] inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                        activeTab === "capabilities"
                            ? "bg-[#e42b0c] text-white shadow-xs"
                            : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                    }`}
                >
                    <ShieldCheck className="h-4 w-4" />
                    <span>3. Capabilities & Workflow Routing</span>
                </button>
            </div>

            {/* TAB 1: BRANDING & LEGAL IDENTITY */}
            {activeTab === "branding" && (
                <form onSubmit={handleSaveSettings} className="space-y-6">
                    {/* Corporate & Legal Profile */}
                    <div className={sectionCardClass}>
                        <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                            <Globe className="h-5 w-5 text-[#e42b0c]" />
                            <div>
                                <h2 className="text-base font-bold text-foreground">Corporate & Tax Identity</h2>
                                <p className="text-xs text-muted-foreground">
                                    Displayed on quotations, invoices, PDF headers, and the workspace sidebar.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                            <div className="md:col-span-2 lg:col-span-3">
                                <label className={labelClass} htmlFor="settings-country">Country &amp; Tax Profile</label>
                                <select
                                    id="settings-country"
                                    data-testid="settings-country-select"
                                    value={settings.countryCode}
                                    onChange={(e) => handleCountryChange(e.target.value as CountryCode)}
                                    className={inputClass}
                                >
                                    {COUNTRY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                                <p className="mt-1.5 text-xs text-muted-foreground">
                                    Drives tax terminology ({profile.primaryTaxName} / {profile.secondaryTaxName}), currency, time zone and default rates.
                                </p>
                            </div>
                            <div>
                                <label className={labelClass}>Display Name</label>
                                <input
                                    type="text"
                                    value={settings.displayName}
                                    onChange={(e) => updateField("displayName", e.target.value)}
                                    placeholder="Acme Engineering"
                                    className={inputClass}
                                />
                            </div>
                            <div className="lg:col-span-2">
                                <label className={labelClass}>Legal Registered Name</label>
                                <input
                                    type="text"
                                    value={settings.legalName}
                                    onChange={(e) => updateField("legalName", e.target.value)}
                                    placeholder="Acme Engineering (Pvt.) Limited"
                                    className={inputClass}
                                />
                            </div>
                            <div className="md:col-span-2 lg:col-span-3">
                                <label className={labelClass}>Company Tagline</label>
                                <input
                                    type="text"
                                    value={settings.tagline}
                                    onChange={(e) => updateField("tagline", e.target.value)}
                                    placeholder="Industrial MEP, HVAC & Infrastructure Solutions"
                                    className={inputClass}
                                />
                            </div>

                            <div>
                                <label className={labelClass}>{profile.primaryTaxIdLabel}</label>
                                <input
                                    type="text"
                                    value={settings.ntnNumber}
                                    onChange={(e) => updateField("ntnNumber", e.target.value)}
                                    placeholder={`Enter ${profile.primaryTaxIdShort}`}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>{profile.secondaryTaxIdLabel}</label>
                                <input
                                    type="text"
                                    value={settings.strnNumber}
                                    onChange={(e) => updateField("strnNumber", e.target.value)}
                                    placeholder={`Enter ${profile.secondaryTaxIdShort}`}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Logo URL (Optional)</label>
                                <input
                                    type="text"
                                    value={settings.logoUrl}
                                    onChange={(e) => updateField("logoUrl", e.target.value)}
                                    placeholder="https://..."
                                    className={inputClass}
                                />
                            </div>

                            <div>
                                <label className={labelClass}>Primary Phone</label>
                                <input
                                    type="text"
                                    value={settings.phone}
                                    onChange={(e) => updateField("phone", e.target.value)}
                                    placeholder={profile.phonePlaceholder}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Secondary Phone</label>
                                <input
                                    type="text"
                                    value={settings.secondaryPhone}
                                    onChange={(e) => updateField("secondaryPhone", e.target.value)}
                                    placeholder={profile.phonePlaceholder}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Support / Info Email</label>
                                <input
                                    type="email"
                                    value={settings.supportEmail}
                                    onChange={(e) => updateField("supportEmail", e.target.value)}
                                    placeholder="info@company.com"
                                    className={inputClass}
                                />
                            </div>

                            <div>
                                <label className={labelClass}>Website</label>
                                <input
                                    type="text"
                                    value={settings.website}
                                    onChange={(e) => updateField("website", e.target.value)}
                                    placeholder="https://www.company.com"
                                    className={inputClass}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className={labelClass}>Head Office Address</label>
                                <input
                                    type="text"
                                    value={settings.headOfficeAddress}
                                    onChange={(e) => updateField("headOfficeAddress", e.target.value)}
                                    placeholder="Suite 402, Business Plaza, Main Boulevard..."
                                    className={inputClass}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Authorized Signatories */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className={sectionCardClass}>
                            <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                                <FileSignature className="h-5 w-5 text-[#e42b0c]" />
                                <div>
                                    <h2 className="text-base font-bold text-foreground">Executive / Supply Signatory</h2>
                                    <p className="text-xs text-muted-foreground">
                                        Printed on commercial documents, supply quotations, and official letters.
                                    </p>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelClass}>Signatory Name</label>
                                    <input
                                        type="text"
                                        value={settings.signatoryName}
                                        onChange={(e) => updateField("signatoryName", e.target.value)}
                                        placeholder="Full Name"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Signatory Title</label>
                                    <input
                                        type="text"
                                        value={settings.signatoryTitle}
                                        onChange={(e) => updateField("signatoryTitle", e.target.value)}
                                        placeholder="Chief Executive Officer"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Signatory Phone</label>
                                    <input
                                        type="text"
                                        value={settings.signatoryPhone}
                                        onChange={(e) => updateField("signatoryPhone", e.target.value)}
                                        placeholder="+92 300 0000000"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Signatory Email</label>
                                    <input
                                        type="email"
                                        value={settings.signatoryEmail}
                                        onChange={(e) => updateField("signatoryEmail", e.target.value)}
                                        placeholder="ceo@company.com"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Invoice Issuer Name</label>
                                    <input
                                        type="text"
                                        value={settings.invoiceIssuerName}
                                        onChange={(e) => updateField("invoiceIssuerName", e.target.value)}
                                        placeholder="Billing Officer Name"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Invoice Issuer Email</label>
                                    <input
                                        type="email"
                                        value={settings.invoiceIssuerEmail}
                                        onChange={(e) => updateField("invoiceIssuerEmail", e.target.value)}
                                        placeholder="billing@company.com"
                                        className={inputClass}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className={sectionCardClass}>
                            <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                                <FileSignature className="h-5 w-5 text-[#e42b0c]" />
                                <div>
                                    <h2 className="text-base font-bold text-foreground">Estimation Signatory</h2>
                                    <p className="text-xs text-muted-foreground">
                                        Printed on engineering & BOQ estimation quotation PDFs.
                                    </p>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelClass}>Estimation Signatory Name</label>
                                    <input
                                        type="text"
                                        value={settings.estimationSignatoryName}
                                        onChange={(e) => updateField("estimationSignatoryName", e.target.value)}
                                        placeholder="Head of Estimation"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Estimation Title</label>
                                    <input
                                        type="text"
                                        value={settings.estimationSignatoryTitle}
                                        onChange={(e) => updateField("estimationSignatoryTitle", e.target.value)}
                                        placeholder="Estimation Manager"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Estimation Phone</label>
                                    <input
                                        type="text"
                                        value={settings.estimationSignatoryPhone}
                                        onChange={(e) => updateField("estimationSignatoryPhone", e.target.value)}
                                        placeholder="+92 300 0000000"
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Estimation Email</label>
                                    <input
                                        type="email"
                                        value={settings.estimationSignatoryEmail}
                                        onChange={(e) => updateField("estimationSignatoryEmail", e.target.value)}
                                        placeholder="estimation@company.com"
                                        className={inputClass}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bank Accounts */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className={sectionCardClass}>
                            <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                                <Landmark className="h-5 w-5 text-[#e42b0c]" />
                                <div>
                                    <h2 className="text-base font-bold text-foreground">Primary Bank Account</h2>
                                    <p className="text-xs text-muted-foreground">
                                        Default remittance instructions shown on invoices.
                                    </p>
                                </div>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className={labelClass}>Account Title</label>
                                    <input
                                        type="text"
                                        value={settings.primaryBankAccountTitle}
                                        onChange={(e) => updateField("primaryBankAccountTitle", e.target.value)}
                                        placeholder="Acme Engineering (Pvt.) Limited"
                                        className={inputClass}
                                    />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className={labelClass}>Bank Name</label>
                                        <input
                                            type="text"
                                            value={settings.primaryBankName}
                                            onChange={(e) => updateField("primaryBankName", e.target.value)}
                                            placeholder="Meezan Bank / HBL"
                                            className={inputClass}
                                        />
                                    </div>
                                    <div>
                                        <label className={labelClass}>IBAN / Account Number</label>
                                        <input
                                            type="text"
                                            value={settings.primaryBankIban}
                                            onChange={(e) => updateField("primaryBankIban", e.target.value)}
                                            placeholder="PK00MEZN0000000000000000"
                                            className={`${inputClass} font-mono text-xs`}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className={sectionCardClass}>
                            <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                                <Landmark className="h-5 w-5 text-muted-foreground" />
                                <div>
                                    <h2 className="text-base font-bold text-foreground">Secondary Bank Account</h2>
                                    <p className="text-xs text-muted-foreground">
                                        Optional alternate corporate bank account.
                                    </p>
                                </div>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className={labelClass}>Account Title</label>
                                    <input
                                        type="text"
                                        value={settings.secondaryBankAccountTitle}
                                        onChange={(e) => updateField("secondaryBankAccountTitle", e.target.value)}
                                        placeholder="Optional secondary account title"
                                        className={inputClass}
                                    />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className={labelClass}>Bank Name</label>
                                        <input
                                            type="text"
                                            value={settings.secondaryBankName}
                                            onChange={(e) => updateField("secondaryBankName", e.target.value)}
                                            placeholder="Alternate Bank"
                                            className={inputClass}
                                        />
                                    </div>
                                    <div>
                                        <label className={labelClass}>IBAN / Account Number</label>
                                        <input
                                            type="text"
                                            value={settings.secondaryBankIban}
                                            onChange={(e) => updateField("secondaryBankIban", e.target.value)}
                                            placeholder="PK00..."
                                            className={`${inputClass} font-mono text-xs`}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white px-6 py-2.5 text-sm font-semibold shadow-xs transition-all disabled:opacity-60"
                        >
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            <span>{saving ? "Saving..." : "Save Branding & Identity"}</span>
                        </button>
                    </div>
                </form>
            )}

            {/* TAB 2: TAXES & DOCUMENT NUMBERING */}
            {activeTab === "taxes" && (
                <form onSubmit={handleSaveSettings} className="space-y-6">
                    <div className={sectionCardClass}>
                        <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                            <Percent className="h-5 w-5 text-[#e42b0c]" />
                            <div>
                                <h2 className="text-base font-bold text-foreground">Locale & Default Tax Rates</h2>
                                <p className="text-xs text-muted-foreground">
                                    Prefilled automatically when drafting new quotations and sales tax invoices.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
                            <div>
                                <label className={labelClass}>Default Currency</label>
                                <select
                                    data-testid="settings-currency-select"
                                    value={settings.currency}
                                    onChange={(e) => updateField("currency", e.target.value)}
                                    className={inputClass}
                                >
                                    {currencyOptions.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className={labelClass}>Time Zone</label>
                                <select
                                    value={settings.timeZone}
                                    onChange={(e) => updateField("timeZone", e.target.value)}
                                    className={inputClass}
                                >
                                    {timeZoneOptions.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className={labelClass}>Default {profile.primaryTaxName} (%)</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={settings.defaultGstPercent}
                                    onChange={(e) => updateField("defaultGstPercent", Number(e.target.value))}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>{profile.secondaryTaxName} (%)</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={settings.defaultProvincialTaxPercent}
                                    onChange={(e) => updateField("defaultProvincialTaxPercent", Number(e.target.value))}
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Income Tax (%)</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={settings.defaultIncomeTaxPercent}
                                    onChange={(e) => updateField("defaultIncomeTaxPercent", Number(e.target.value))}
                                    className={inputClass}
                                />
                            </div>
                        </div>
                    </div>

                    <div className={sectionCardClass}>
                        <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                            <Hash className="h-5 w-5 text-[#e42b0c]" />
                            <div>
                                <h2 className="text-base font-bold text-foreground">Document Numbering Prefixes</h2>
                                <p className="text-xs text-muted-foreground">
                                    Standardize reference codes generated across quotations, invoices, HR, finance, and operations.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                            {([
                                { key: "quotationPrefix", label: "Quotation Prefix", sample: "0042" },
                                { key: "invoicePrefix", label: "Sales Invoice Prefix", sample: "0108" },
                                { key: "employeePrefix", label: "Employee ID Prefix", sample: "0015" },
                                { key: "arfPrefix", label: "Amount Request (ARF) Prefix", sample: "0391" },
                                { key: "poPrefix", label: "Purchase Order (PO) Prefix", sample: "0084" },
                                { key: "workOrderPrefix", label: "Work Order (WO) Prefix", sample: "0219" }
                            ] as const).map(({ key, label, sample }) => {
                                const val = settings[key] || "";
                                return (
                                    <div key={key} className="p-4 rounded-lg border border-border bg-secondary/20 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                {label}
                                            </label>
                                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-card border border-border text-foreground">
                                                {val ? `${val}-${sample}` : sample}
                                            </span>
                                        </div>
                                        <input
                                            type="text"
                                            value={val}
                                            onChange={(e) => updateField(key, e.target.value.toUpperCase().trim())}
                                            placeholder="PREFIX"
                                            className={`${inputClass} font-mono uppercase`}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white px-6 py-2.5 text-sm font-semibold shadow-xs transition-all disabled:opacity-60"
                        >
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            <span>{saving ? "Saving..." : "Save Taxes & Prefixes"}</span>
                        </button>
                    </div>
                </form>
            )}

            {/* TAB 3: CAPABILITIES & WORKFLOW ROUTING */}
            {activeTab === "capabilities" && (
                <div className="space-y-6">
                    {/* Role x Capability Matrix */}
                    <div className={sectionCardClass}>
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 mb-5 border-b border-border">
                            <div className="flex items-center gap-2.5">
                                <ShieldCheck className="h-5 w-5 text-[#e42b0c]" />
                                <div>
                                    <h2 className="text-base font-bold text-foreground">Role × Capability Access Matrix</h2>
                                    <p className="text-xs text-muted-foreground">
                                        Toggle capabilities per role. Changes apply immediately across routes and approval actions.
                                    </p>
                                </div>
                            </div>
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-1 text-xs font-medium text-muted-foreground">
                                <Check className="h-3.5 w-3.5 text-[#e42b0c]" />
                                CEO role holds all capabilities automatically
                            </span>
                        </div>

                        <div className="overflow-x-auto border border-border rounded-lg">
                            <table className="w-full text-left text-sm border-collapse">
                                <thead>
                                    <tr className="bg-secondary/40 border-b border-border">
                                        <th className="p-3.5 font-semibold text-foreground min-w-[260px] sticky left-0 bg-card z-10 border-r border-border">
                                            Capability
                                        </th>
                                        {availableRoles.map((role) => (
                                            <th
                                                key={role}
                                                className="p-3 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground min-w-[115px]"
                                            >
                                                {role}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {permissions.allCapabilities.map((capKey) => {
                                        const meta = CAPABILITY_META[capKey];
                                        return (
                                            <tr key={capKey} className="hover:bg-secondary/20 transition-colors">
                                                <td className="p-3.5 sticky left-0 bg-card z-10 border-r border-border">
                                                    <div className="font-semibold text-foreground text-sm">
                                                        {meta?.label || capKey}
                                                    </div>
                                                    {meta?.description && (
                                                        <div className="text-xs text-muted-foreground mt-0.5">
                                                            {meta.description}
                                                        </div>
                                                    )}
                                                    <div className="font-mono text-[11px] text-muted-foreground/80 mt-1">
                                                        {capKey}
                                                    </div>
                                                </td>
                                                {availableRoles.map((role) => {
                                                    const granted = (permissions.roleCapabilities[role] ?? []).includes(capKey);
                                                    const cellKey = `${role}::${capKey}`;
                                                    const isBusy = togglingCell === cellKey;
                                                    return (
                                                        <td key={cellKey} className="p-3 text-center align-middle">
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => handleToggleRoleCapability(role, capKey, granted)}
                                                                aria-pressed={granted}
                                                                title={`${granted ? "Revoke" : "Grant"} ${capKey} for ${role}`}
                                                                className={`inline-flex h-8 w-12 items-center rounded-lg p-1 transition-colors focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/40 ${
                                                                    granted
                                                                        ? "bg-[#e42b0c] justify-end"
                                                                        : "bg-secondary border border-border justify-start"
                                                                } ${isBusy ? "opacity-50 cursor-wait" : "cursor-pointer"}`}
                                                            >
                                                                <span className="h-6 w-5 rounded-[5px] bg-white shadow-xs flex items-center justify-center">
                                                                    {isBusy ? (
                                                                        <Loader2 className="h-3 w-3 animate-spin text-[#101828]" />
                                                                    ) : granted ? (
                                                                        <Check className="h-3 w-3 text-[#e42b0c]" />
                                                                    ) : (
                                                                        <X className="h-3 w-3 text-slate-400" />
                                                                    )}
                                                                </span>
                                                            </button>
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Per-User Capability Overrides */}
                    <div className={sectionCardClass}>
                        <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                            <UserCheck className="h-5 w-5 text-[#e42b0c]" />
                            <div>
                                <h2 className="text-base font-bold text-foreground">Per-User Capability Overrides</h2>
                                <p className="text-xs text-muted-foreground">
                                    Explicitly grant or deny a specific capability to an individual user without changing their role.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end mb-6 p-4 rounded-lg bg-secondary/20 border border-border">
                            <div className="md:col-span-4">
                                <label className={labelClass}>Team Member</label>
                                <select
                                    value={selectedUserId}
                                    onChange={(e) => setSelectedUserId(e.target.value)}
                                    className={inputClass}
                                >
                                    <option value="">-- Select User --</option>
                                    {activeTenantUsers.map((u) => (
                                        <option key={u.id} value={u.id}>
                                            {u.fullName || u.email} ({u.email})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="md:col-span-4">
                                <label className={labelClass}>Capability</label>
                                <select
                                    value={selectedOverrideCap}
                                    onChange={(e) => setSelectedOverrideCap(e.target.value)}
                                    className={inputClass}
                                >
                                    {permissions.allCapabilities.map((cap) => (
                                        <option key={cap} value={cap}>
                                            {CAPABILITY_META[cap]?.label || cap} ({cap})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="md:col-span-2">
                                <label className={labelClass}>Override Action</label>
                                <select
                                    value={selectedOverrideGrant ? "grant" : "deny"}
                                    onChange={(e) => setSelectedOverrideGrant(e.target.value === "grant")}
                                    className={inputClass}
                                >
                                    <option value="grant">Grant Access</option>
                                    <option value="deny">Revoke / Deny</option>
                                </select>
                            </div>
                            <div className="md:col-span-2">
                                <button
                                    type="button"
                                    disabled={savingUserOverride || !selectedUserId}
                                    onClick={() =>
                                        handleSaveUserOverride(selectedUserId, selectedOverrideCap, selectedOverrideGrant)
                                    }
                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50"
                                >
                                    {savingUserOverride ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <Plus className="h-4 w-4" />
                                    )}
                                    <span>Apply</span>
                                </button>
                            </div>
                        </div>

                        {permissions.userOverrides.length === 0 ? (
                            <div className="text-center py-8 rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                                No individual user capability overrides configured. All users inherit permissions from their assigned roles.
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-border rounded-lg">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-secondary/40 border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                        <tr>
                                            <th className="p-3.5 font-semibold">User</th>
                                            <th className="p-3.5 font-semibold">Capability</th>
                                            <th className="p-3.5 font-semibold">Override State</th>
                                            <th className="p-3.5 font-semibold text-right">Toggle</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {permissions.userOverrides.map((ov) => (
                                            <tr key={`${ov.userId}-${ov.capability}`} className="hover:bg-secondary/20">
                                                <td className="p-3.5">
                                                    <div className="font-semibold text-foreground">{ov.fullName || "User"}</div>
                                                    <div className="text-xs text-muted-foreground">{ov.email}</div>
                                                </td>
                                                <td className="p-3.5">
                                                    <div className="font-medium text-foreground">
                                                        {CAPABILITY_META[ov.capability]?.label || ov.capability}
                                                    </div>
                                                    <div className="font-mono text-xs text-muted-foreground">{ov.capability}</div>
                                                </td>
                                                <td className="p-3.5">
                                                    {ov.isGranted ? (
                                                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                                            <Check className="h-3.5 w-3.5" />
                                                            Granted
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 rounded-lg bg-red-500/10 border border-red-500/30 px-2.5 py-1 text-xs font-semibold text-red-600 dark:text-red-400">
                                                            <X className="h-3.5 w-3.5" />
                                                            Revoked
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="p-3.5 text-right">
                                                    <button
                                                        type="button"
                                                        disabled={savingUserOverride}
                                                        onClick={() =>
                                                            handleSaveUserOverride(ov.userId, ov.capability, !ov.isGranted)
                                                        }
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background hover:bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground transition-colors"
                                                    >
                                                        Switch to {ov.isGranted ? "Revoke" : "Grant"}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* Workflow Notification Routing */}
                    <form onSubmit={handleSaveSettings} className={sectionCardClass}>
                        <div className="flex items-center gap-2.5 pb-4 mb-5 border-b border-border">
                            <Mail className="h-5 w-5 text-[#e42b0c]" />
                            <div>
                                <h2 className="text-base font-bold text-foreground">Workflow Notification Routing</h2>
                                <p className="text-xs text-muted-foreground">
                                    Optional comma-separated notification email recipients for approval stages and monthly summaries.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div>
                                <label className={labelClass}>Director / Stage-1 Approver Emails</label>
                                <input
                                    type="text"
                                    value={directorEmailsInput}
                                    onChange={(e) => setDirectorEmailsInput(e.target.value)}
                                    placeholder="director@company.com, ops@company.com"
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>CEO / Final Approver Emails</label>
                                <input
                                    type="text"
                                    value={ceoEmailsInput}
                                    onChange={(e) => setCeoEmailsInput(e.target.value)}
                                    placeholder="ceo@company.com"
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Accounts Notification Emails</label>
                                <input
                                    type="text"
                                    value={accountsEmailsInput}
                                    onChange={(e) => setAccountsEmailsInput(e.target.value)}
                                    placeholder="accounts@company.com, finance@company.com"
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Estimation Lead Notification Emails</label>
                                <input
                                    type="text"
                                    value={estimationEmailsInput}
                                    onChange={(e) => setEstimationEmailsInput(e.target.value)}
                                    placeholder="estimation.lead@company.com"
                                    className={inputClass}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className={labelClass}>Monthly Executive Report Recipients</label>
                                <input
                                    type="text"
                                    value={settings.monthlyReportEmails}
                                    onChange={(e) => updateField("monthlyReportEmails", e.target.value)}
                                    placeholder="ceo@company.com, finance@company.com"
                                    className={inputClass}
                                />
                            </div>
                        </div>

                        <div className="flex justify-end mt-6 pt-4 border-t border-border">
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white px-6 py-2.5 text-sm font-semibold shadow-xs transition-all disabled:opacity-60"
                            >
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                <span>{saving ? "Saving..." : "Save Workflow Routing"}</span>
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default CompanySettingsPage;
