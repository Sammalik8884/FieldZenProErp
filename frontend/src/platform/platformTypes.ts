export interface PlatformModuleInfo {
    key: string;
    title: string;
    description: string;
    category: string;
}

export const PLATFORM_MODULES: PlatformModuleInfo[] = [
    {
        key: "crm",
        title: "CRM & Sales Pipeline",
        description: "Leads, client accounts, site locations, salesman activity & calendar.",
        category: "Growth",
    },
    {
        key: "quotations",
        title: "Quotations, BOQ & Contracts",
        description: "Sales quotes, supply quotations, BOQ drawings portal, and AMC contracts.",
        category: "Growth",
    },
    {
        key: "work_orders",
        title: "Work Orders & Field Dispatch",
        description: "Field service jobs, technician execution, dispatch scheduling & assets.",
        category: "Operations",
    },
    {
        key: "finance_arf",
        title: "Finance, Invoicing & ARF",
        description: "Amount Request Forms (ARF), expenses, cheques, auditor & sales invoices.",
        category: "Finance",
    },
    {
        key: "inventory_store",
        title: "Inventory & Store Operations",
        description: "Product catalog, warehouses, tools check-in/out & daily store logs.",
        category: "Operations",
    },
    {
        key: "procurement",
        title: "Procurement & Approvals",
        description: "Site requisitions, regional/PD approval workflows, vendors & purchase orders.",
        category: "Operations",
    },
    {
        key: "hr_payroll",
        title: "HR, Employees & Payroll",
        description: "Employee records, payroll runs, application forms & vehicle travel forms.",
        category: "People",
    },
    {
        key: "project_docs",
        title: "Projects & Documentation",
        description: "Project tracking, DPRs, technical handovers, spot checks & site documents.",
        category: "Operations",
    },
    {
        key: "compliance",
        title: "Compliance & Safety",
        description: "Custom checklist builder, toolbox talks, training records & audit logs.",
        category: "Governance",
    },
    {
        key: "ai_copilot",
        title: "AI Field Copilot",
        description: "AI-assisted BOQ analysis, smart estimation & automated summaries.",
        category: "Intelligence",
    },
];

export const ALL_MODULE_KEYS = PLATFORM_MODULES.map((m) => m.key);

export interface PlanTierPreset {
    tier: "Starter" | "Growth" | "Enterprise" | "Custom";
    label: string;
    monthlyFeePkr: number;
    maxUsers: number;
    maxSessionsPerUser: number;
    aiMonthlyQuota: number;
    defaultModules: string[];
    tagline: string;
}

export const PLAN_TIER_PRESETS: PlanTierPreset[] = [
    {
        tier: "Starter",
        label: "Starter",
        monthlyFeePkr: 15000,
        maxUsers: 10,
        maxSessionsPerUser: 2,
        aiMonthlyQuota: 100,
        defaultModules: ["crm", "quotations", "work_orders", "finance_arf"],
        tagline: "PKR 15,000 / mo · Up to 10 users",
    },
    {
        tier: "Growth",
        label: "Growth",
        monthlyFeePkr: 30000,
        maxUsers: 30,
        maxSessionsPerUser: 3,
        aiMonthlyQuota: 500,
        defaultModules: [
            "crm",
            "quotations",
            "work_orders",
            "finance_arf",
            "inventory_store",
            "procurement",
            "project_docs",
        ],
        tagline: "PKR 30,000 / mo · Up to 30 users",
    },
    {
        tier: "Enterprise",
        label: "Enterprise",
        monthlyFeePkr: 65000,
        maxUsers: 100,
        maxSessionsPerUser: 5,
        aiMonthlyQuota: 2500,
        defaultModules: ALL_MODULE_KEYS,
        tagline: "PKR 65,000 / mo · Full 10-module suite",
    },
    {
        tier: "Custom",
        label: "Custom",
        monthlyFeePkr: 45000,
        maxUsers: 50,
        maxSessionsPerUser: 3,
        aiMonthlyQuota: 1000,
        defaultModules: ALL_MODULE_KEYS,
        tagline: "Negotiated PKR fee & custom quotas",
    },
];

export const PAYMENT_METHODS = [
    { value: "Raast", label: "Raast Instant Transfer" },
    { value: "BankTransfer", label: "Bank Transfer (IBFT / RTGS)" },
    { value: "JazzCash", label: "JazzCash" },
    { value: "Easypaisa", label: "Easypaisa" },
    { value: "Cheque", label: "Crossed Cheque / Pay Order" },
    { value: "Cash", label: "Cash Receipt" },
] as const;

export const TENANT_ROLES = [
    "CEO",
    "Project Director",
    "Accounts Head",
    "Engineer",
    "Estimation",
    "Salesman",
    "Procurement Head",
    "Procurement Executive",
    "Regional Head",
    "Site Supervisor",
    "Technician",
    "Worker",
    "Customer",
];

export const PAKISTAN_CITIES = [
    "Karachi",
    "Lahore",
    "Islamabad",
    "Rawalpindi",
    "Faisalabad",
    "Multan",
    "Peshawar",
    "Quetta",
    "Sialkot",
    "Gujranwala",
    "Hyderabad",
    "Sukkur",
    "Abbottabad",
    "Gwadar",
];

// ── Auth DTOs ────────────────────────────────────────────────────────────────
export type PlatformLoginResponse =
    | {
          status: "enroll_totp";
          enrollmentToken: string;
          secretBase32: string;
          otpauthUri: string;
          email: string;
      }
    | {
          status: "require_totp";
          challengeToken: string;
          email: string;
      };

export interface PlatformConfirmTotpResponse {
    token: string;
    email: string;
    expiresInSeconds: number;
    recoveryCodes: string[];
}

export interface PlatformVerifyTotpResponse {
    token: string;
    email: string;
    expiresInSeconds: number;
}

export interface PlatformOwnerMeDto {
    email: string;
    lastLoginAt?: string | null;
    totpConfirmedAt?: string | null;
}

// ── Tenants DTOs ─────────────────────────────────────────────────────────────
export interface PlatformTenantSummary {
    id: number;
    companyName: string;
    slug?: string;
    planTier: string;
    monthlyFeePkr: number;
    billingCycle: string;
    isActive: boolean;
    createdAt: string;
    subscriptionExpiresAt?: string | null;
    suspendedAt?: string | null;
    suspensionReason?: string | null;
    deletedAt?: string | null;
    maxUsers: number;
    maxSessionsPerUser: number;
    aiMonthlyQuota: number;
    autoSuspendOnOverdue: boolean;
    activeUsersCount: number;
    totalUsersCount: number;
    contactEmail?: string | null;
    contactPhone?: string | null;
    city?: string | null;
    ntnNumber?: string | null;
    enabledModules: string[];
}

export interface PlatformTenantDetail extends PlatformTenantSummary {
    notes?: string | null;
    quotationsCount?: number;
    workOrdersCount?: number;
    invoicesCount?: number;
    arfsCount?: number;
    expensesCount?: number;
    settings?: Record<string, any> | null;
}

export interface PlatformPagedTenants {
    items: PlatformTenantSummary[];
    totalCount: number;
    page: number;
    pageSize: number;
}

export interface CreatePlatformTenantPayload {
    companyName: string;
    legalName?: string;
    ntnNumber?: string;
    strnNumber?: string;
    city?: string;
    contactPhone?: string;
    planTier: string;
    monthlyFeePkr: number;
    billingCycle: string;
    subscriptionDays: number;
    maxUsers: number;
    maxSessionsPerUser: number;
    aiMonthlyQuota: number;
    enabledModules: string[];
    adminFullName: string;
    adminEmail: string;
    adminPassword: string;
}

export interface UpdatePlatformTenantPayload {
    companyName: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
    city?: string | null;
    ntnNumber?: string | null;
    notes?: string | null;
    planTier: string;
    monthlyFeePkr: number;
    billingCycle: string;
    subscriptionExpiresAt?: string | null;
    maxUsers: number;
    maxSessionsPerUser: number;
    aiMonthlyQuota: number;
    autoSuspendOnOverdue: boolean;
    enabledModules: string[];
}

export interface PlatformTenantUserDto {
    id: string;
    email: string;
    fullName: string;
    designation?: string | null;
    isActive: boolean;
    roles: string[];
}

export interface PlatformImpersonateResponse {
    token: string;
    expiresInSeconds: number;
    readOnly: boolean;
    impersonatedBy: string;
    user: any;
}

// ── Overview, Billing, Announcements & Audit DTOs ────────────────────────────
export interface PlatformAuditLogDto {
    id: number | string;
    actorEmail?: string;
    ownerEmail?: string;
    performedBy?: string;
    action: string;
    tenantId?: number | null;
    companyName?: string | null;
    tenantName?: string | null;
    targetUserId?: string | null;
    targetEmail?: string | null;
    details?: string | null;
    reason?: string | null;
    metadataJson?: string | null;
    ipAddress?: string | null;
    createdAt?: string;
    timestamp?: string;
}

export interface PlatformOverviewDto {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    suspendedCompanies: number;
    deletedCompanies: number;
    expiringSoonCompanies: number;
    totalActiveUsers: number;
    mrrPkr: number;
    collectedThisMonthPkr: number;
    overdueInvoicesCount: number;
    recentAudit: PlatformAuditLogDto[];
    expiringTenants: PlatformTenantSummary[];
}

export interface PlatformInvoiceDto {
    id: number;
    tenantId: number;
    companyName?: string | null;
    tenantName?: string | null;
    invoiceNumber?: string | null;
    periodLabel: string;
    amountPkr: number;
    dueDate: string;
    status: string;
    paidAt?: string | null;
    paymentMethod?: string | null;
    paymentReference?: string | null;
    notes?: string | null;
    createdAt?: string;
}

export interface PlatformAnnouncementDto {
    id: number;
    title: string;
    message: string;
    severity: string;
    isActive?: boolean;
    expiresAt?: string | null;
    createdAt: string;
    createdBy?: string | null;
}

// ── Formatting Helpers ───────────────────────────────────────────────────────
export const formatPkr = (amount?: number | null): string => {
    const val = typeof amount === "number" && !Number.isNaN(amount) ? amount : 0;
    return `PKR ${val.toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
};

export const formatPlatformDate = (iso?: string | null): string => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-PK", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

export const formatPlatformDateTime = (iso?: string | null): string => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("en-PK", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

export const getDaysUntil = (iso?: string | null): number | null => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const diffMs = d.getTime() - Date.now();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
};

export const getTenantStatusMeta = (t: {
    isActive: boolean;
    deletedAt?: string | null;
    suspendedAt?: string | null;
    subscriptionExpiresAt?: string | null;
}): {
    code: "TRASH" | "SUSPENDED" | "EXPIRING" | "EXPIRED" | "ACTIVE";
    label: string;
    badgeClass: string;
} => {
    if (t.deletedAt) {
        return {
            code: "TRASH",
            label: "TRASH",
            badgeClass: "bg-red-100 text-red-800 border-red-200",
        };
    }
    if (!t.isActive || t.suspendedAt) {
        return {
            code: "SUSPENDED",
            label: "SUSPENDED",
            badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
        };
    }
    const days = getDaysUntil(t.subscriptionExpiresAt);
    if (days !== null && days < 0) {
        return {
            code: "EXPIRED",
            label: "EXPIRED",
            badgeClass: "bg-red-50 text-red-700 border-red-200",
        };
    }
    if (days !== null && days <= 7) {
        return {
            code: "EXPIRING",
            label: `EXPIRING (${days}d)`,
            badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        };
    }
    return {
        code: "ACTIVE",
        label: "ACTIVE",
        badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    };
};
