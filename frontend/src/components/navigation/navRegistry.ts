import {
    Home,
    Activity,
    Users,
    MapPin,
    Target,
    Calendar,
    FileText,
    FileSignature,
    Receipt,
    Briefcase,
    Wrench,
    FolderTree,
    Building2,
    Box,
    DollarSign,
    Wallet,
    RotateCcw,
    ShieldAlert,
    AlertCircle,
    Calculator,
    CreditCard,
    Package,
    Warehouse,
    ClipboardList,
    CheckSquare,
    ShoppingCart,
    Car,
    Settings,
    RefreshCw,
    Plus,
    Sparkles,
    type LucideIcon,
} from "lucide-react";
import { PlanFeature } from "../../types/auth";

export type CounterKey =
    | "pendingArfs"
    | "pendingArfExceptions"
    | "pendingQuotations"
    | "pendingExpenses"
    | "openWorkOrders"
    | "pendingProcurements";

export type WorkspaceCounters = Partial<Record<CounterKey, number>>;

export interface NavAccessAuth {
    hasRole: (allowedRoles: string[]) => boolean;
    hasCapability: (cap: string | string[]) => boolean;
    hasFeature: (feature: PlanFeature) => boolean;
    isModuleEnabled: (moduleKey?: string) => boolean;
}

export interface NavItemConfig {
    id: string;
    label: string;
    href: string;
    icon: LucideIcon;
    groupId: string;
    groupLabel: string;
    paths?: string[];
    allowedRoles?: string[];
    requiredCapabilities?: string[];
    requiredFeature?: PlanFeature;
    requiredModule?: string;
    counterKey?: CounterKey;
    keywords?: string[];
}

export interface NavGroupConfig {
    id: string;
    label: string;
    icon: LucideIcon;
    items: NavItemConfig[];
}

export interface QuickActionConfig {
    id: string;
    label: string;
    description: string;
    icon: LucideIcon;
    href?: string;
    customEvent?: string;
    shortcutHint?: string;
    allowedRoles?: string[];
    requiredCapabilities?: string[];
    requiredFeature?: PlanFeature;
    requiredModule?: string;
    keywords?: string[];
}

export const RECENT_PAGES_STORAGE_KEY = "fzp_recent_pages";
export const FAVORITE_PAGES_STORAGE_KEY = "fzp_favorite_pages";
export const SIDEBAR_COLLAPSED_STORAGE_KEY = "fzp_sidebar_collapsed";
export const SIDEBAR_GROUPS_STORAGE_KEY = "fzp_sidebar_groups";
const MAX_RECENT_PAGES = 6;

const makeGroup = (
    id: string,
    label: string,
    icon: LucideIcon,
    items: Omit<NavItemConfig, "groupId" | "groupLabel">[]
): NavGroupConfig => ({
    id,
    label,
    icon,
    items: items.map((item) => ({
        ...item,
        groupId: id,
        groupLabel: label,
    })),
});

export const NAV_GROUPS: NavGroupConfig[] = [
    makeGroup("overview", "Overview", Home, [
        {
            id: "dashboard",
            label: "Dashboard",
            href: "/dashboard",
            icon: Home,
            keywords: ["home", "analytics", "metrics", "command center", "kpi"],
        },
        {
            id: "activity-monitoring",
            label: "Activity Monitoring",
            href: "/activity-monitoring",
            icon: Activity,
            allowedRoles: ["CEO", "Project Director"],
            keywords: ["live", "sessions", "tracking", "user activity", "monitoring"],
        },
    ]),

    makeGroup("crm_sales", "CRM & Sales", Users, [
        {
            id: "customers",
            label: "Clients (CRM)",
            href: "/customers",
            paths: ["/customers"],
            icon: Users,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "crm",
            keywords: ["customers", "clients", "prospects", "crm", "contacts", "accounts"],
        },
        {
            id: "sites",
            label: "Sites & Locations",
            href: "/sites",
            paths: ["/sites"],
            icon: MapPin,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "crm",
            keywords: ["sites", "locations", "branches", "buildings", "facilities"],
        },
        {
            id: "sales-leads",
            label: "Sales Leads",
            href: "/sales/leads",
            paths: ["/sales/leads", "/sales/visit"],
            icon: Target,
            allowedRoles: ["CEO", "Project Director", "Salesman", "Engineer", "Worker", "Technician"],
            requiredModule: "crm",
            keywords: ["leads", "sales management", "prospecting", "site visits", "opportunities"],
        },
        {
            id: "my-sales-dashboard",
            label: "My Sales Dashboard",
            href: "/sales/my-dashboard",
            icon: MapPin,
            allowedRoles: ["CEO", "Project Director", "Salesman", "Estimation"],
            requiredModule: "crm",
            keywords: ["salesman", "targets", "my dashboard", "quota"],
        },
        {
            id: "salesman-calendar",
            label: "Salesman Calendar",
            href: "/sales/calendar",
            icon: Calendar,
            allowedRoles: ["CEO", "Project Director", "Salesman", "Estimation", "Engineer", "Worker", "Technician"],
            requiredModule: "crm",
            keywords: ["calendar", "meetings", "appointments", "schedule", "visits"],
        },
        {
            id: "salesmen-activity",
            label: "Salesmen Activity",
            href: "/sales/activity",
            icon: Activity,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "crm",
            keywords: ["sales activity", "salesmen", "field logs", "performance"],
        },
    ]),

    makeGroup("estimations_billing", "Estimations & Billing", FileText, [
        {
            id: "quotations",
            label: "Quotations",
            href: "/quotations",
            paths: ["/quotations", "/quotations/new", "/quotations/edit", "/quotations/revise"],
            icon: FileText,
            allowedRoles: ["CEO", "Project Director", "Engineer", "Estimation"],
            requiredCapabilities: ["quotations.approve"],
            requiredModule: "quotations",
            counterKey: "pendingQuotations",
            keywords: ["quotes", "proposals", "estimates", "sales quotes", "pricing"],
        },
        {
            id: "boq-portal",
            label: "BOQ / Drawings Portal",
            href: "/sales/boq-portal",
            icon: FileText,
            allowedRoles: ["CEO", "Project Director", "Estimation"],
            requiredModule: "quotations",
            keywords: ["boq", "bill of quantities", "drawings", "takeoff", "estimations"],
        },
        {
            id: "supply-quotations",
            label: "Supply Quotations",
            href: "/supply-quotations",
            paths: ["/supply-quotations", "/supply-quotations/new", "/supply-quotations/edit"],
            icon: FileText,
            requiredCapabilities: ["supply_quotations.access"],
            requiredModule: "quotations",
            keywords: ["supply quotes", "material quotes", "trading"],
        },
        {
            id: "sales-invoices",
            label: "Sales Invoices",
            href: "/sales-invoices",
            paths: ["/sales-invoices", "/sales-invoices/new", "/sales-invoices/edit"],
            icon: Receipt,
            requiredCapabilities: ["supply_quotations.access"],
            requiredModule: "finance_arf",
            keywords: ["sales billing", "tax invoice", "supply invoice"],
        },
        {
            id: "service-invoices",
            label: "Service Invoices",
            href: "/invoices",
            paths: ["/invoices"],
            icon: Receipt,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "finance_arf",
            keywords: ["invoices", "billing", "receivables", "payments"],
        },
        {
            id: "contracts",
            label: "Contracts & AMCs",
            href: "/contracts",
            paths: ["/contracts"],
            icon: FileSignature,
            allowedRoles: ["CEO", "Project Director", "Engineer"],
            requiredModule: "quotations",
            keywords: ["amc", "annual maintenance", "agreements", "sla", "contracts"],
        },
        {
            id: "estimator-activity",
            label: "Estimator Activity",
            href: "/dashboard/estimator-activity",
            icon: Activity,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "quotations",
            keywords: ["estimators", "activity", "turnaround", "quotes throughput"],
        },
    ]),

    makeGroup("field_operations", "Field Operations", Briefcase, [
        {
            id: "work-orders",
            label: "Dispatch (Work Orders)",
            href: "/work-orders",
            paths: ["/work-orders"],
            icon: Briefcase,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "work_orders",
            counterKey: "openWorkOrders",
            keywords: ["dispatch", "work orders", "jobs", "scheduling", "technicians"],
        },
        {
            id: "my-jobs",
            label: "My Jobs",
            href: "/my-jobs",
            paths: ["/my-jobs", "/job"],
            icon: Wrench,
            allowedRoles: ["CEO", "Project Director", "Engineer", "Worker", "Technician"],
            requiredModule: "work_orders",
            keywords: ["assigned jobs", "field service", "tasks", "execution"],
        },
        {
            id: "projects",
            label: "Projects",
            href: "/projects",
            paths: ["/projects"],
            icon: FolderTree,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "project_docs",
            keywords: ["projects", "sites", "deployments", "milestones"],
        },
        {
            id: "project-documents",
            label: "Project Documents",
            href: "/project-documents",
            paths: ["/project-documents"],
            icon: FileSignature,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "project_docs",
            keywords: ["dpr", "daily progress", "incidents", "handover", "toolbox talk", "mom", "spot check"],
        },
        {
            id: "offices",
            label: "Offices",
            href: "/offices",
            paths: ["/offices"],
            icon: Building2,
            allowedRoles: ["CEO", "Project Director"],
            keywords: ["branches", "regional offices", "headquarters"],
        },
        {
            id: "assets",
            label: "Assets",
            href: "/assets",
            paths: ["/assets"],
            icon: Box,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "work_orders",
            keywords: ["equipment", "installed base", "extinguishers", "serial numbers"],
        },
    ]),

    makeGroup("finance_accounts", "Finance & Accounts", Wallet, [
        {
            id: "amount-request",
            label: "Amount Request (ARF)",
            href: "/amount-request",
            paths: ["/amount-request"],
            icon: DollarSign,
            requiredModule: "finance_arf",
            keywords: ["arf", "advance", "petty cash", "fund request", "amount request form"],
        },
        {
            id: "arf-dashboard",
            label: "ARF Dashboard",
            href: "/accounts/arf-dashboard",
            paths: ["/accounts/arf-dashboard"],
            icon: Wallet,
            allowedRoles: ["CEO", "Accounts Head", "Project Director"],
            requiredCapabilities: ["accounts.access"],
            requiredModule: "finance_arf",
            counterKey: "pendingArfs",
            keywords: ["accounts arf", "disbursements", "fund approvals", "payouts"],
        },
        {
            id: "arf-returns",
            label: "ARF Returns",
            href: "/arf-returns",
            paths: ["/arf-returns"],
            icon: RotateCcw,
            requiredModule: "finance_arf",
            keywords: ["refund", "balance return", "unused cash", "settlement"],
        },
        {
            id: "arf-exceptions",
            label: "ARF Exceptions",
            href: "/arf-exceptions",
            paths: ["/arf-exceptions"],
            icon: ShieldAlert,
            requiredCapabilities: ["ceo.override"],
            requiredModule: "finance_arf",
            counterKey: "pendingArfExceptions",
            keywords: ["override", "ceo exception", "limit block", "unsettled arf"],
        },
        {
            id: "expenses",
            label: "Expenses",
            href: "/expenses",
            paths: ["/expenses", "/expenses/new", "/expenses/edit"],
            icon: Receipt,
            requiredModule: "finance_arf",
            counterKey: "pendingExpenses",
            keywords: ["receipts", "vouchers", "reimbursements", "spend"],
        },
        {
            id: "pending-arf-expenses",
            label: "Pending Expense Uploads",
            href: "/expenses/pending-arf",
            paths: ["/expenses/pending-arf"],
            icon: AlertCircle,
            requiredModule: "finance_arf",
            keywords: ["missing receipts", "unsettled", "pending uploads", "arf bills"],
        },
        {
            id: "expense-auditor",
            label: "Expense Auditor",
            href: "/accounts/expense-auditor",
            paths: ["/accounts/expense-auditor"],
            icon: Calculator,
            allowedRoles: ["CEO", "Accounts Head", "Project Director"],
            requiredCapabilities: ["accounts.access"],
            requiredModule: "finance_arf",
            keywords: ["audit bills", "verify expenses", "accounting review"],
        },
        {
            id: "manage-cheques",
            label: "Manage Cheques",
            href: "/accounts/manage-cheques",
            paths: ["/accounts/manage-cheques"],
            icon: CreditCard,
            allowedRoles: ["CEO", "Accounts Head"],
            requiredCapabilities: ["accounts.release_payment"],
            requiredModule: "finance_arf",
            keywords: ["cheques", "pdc", "bank payments", "release payment"],
        },
    ]),

    makeGroup("inventory_store", "Inventory & Store", Package, [
        {
            id: "products",
            label: "Products & Catalog",
            href: "/products",
            paths: ["/products"],
            icon: Package,
            allowedRoles: ["CEO", "Project Director", "Estimation", "Procurement Head"],
            requiredCapabilities: ["products.manage"],
            requiredModule: "inventory_store",
            keywords: ["catalog", "items", "services", "sku", "price list", "lifeco", "fike"],
        },
        {
            id: "categories",
            label: "Categories",
            href: "/categories",
            paths: ["/categories"],
            icon: FolderTree,
            allowedRoles: ["CEO", "Project Director", "Estimation", "Procurement Head"],
            requiredCapabilities: ["products.manage"],
            requiredModule: "inventory_store",
            keywords: ["product groups", "taxonomy", "item categories"],
        },
        {
            id: "warehouse-stock",
            label: "Warehouse Stock",
            href: "/inventory",
            paths: ["/inventory"],
            icon: Warehouse,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "inventory_store",
            keywords: ["warehouses", "stock levels", "transfers", "reorder"],
        },
        {
            id: "store-tools",
            label: "Tools Inventory",
            href: "/store/tools",
            paths: ["/store/tools"],
            icon: Wrench,
            allowedRoles: ["CEO", "Procurement Executive"],
            requiredModule: "inventory_store",
            keywords: ["tools", "drills", "ladders", "equipment store"],
        },
        {
            id: "store-inventory",
            label: "Site Inventory",
            href: "/store/inventory",
            paths: ["/store/inventory"],
            icon: Warehouse,
            allowedRoles: ["CEO", "Procurement Executive"],
            requiredModule: "inventory_store",
            keywords: ["site stock", "consumables", "materials"],
        },
        {
            id: "store-logs",
            label: "Daily Store Logs",
            href: "/store/logs",
            paths: ["/store/logs", "/store/logs/new", "/store/logs/checkin"],
            icon: ClipboardList,
            allowedRoles: ["CEO", "Procurement Executive"],
            requiredModule: "inventory_store",
            keywords: ["check out", "check in", "tool issue", "daily logs"],
        },
    ]),

    makeGroup("procurement", "Procurement", ShoppingCart, [
        {
            id: "requisitions-hub",
            label: "Requisitions Hub",
            href: "/procurement-flow/dashboard",
            paths: ["/procurement-flow/dashboard", "/procurement-flow/create"],
            icon: ClipboardList,
            allowedRoles: [
                "CEO",
                "Project Director",
                "Site Supervisor",
                "Regional Head",
                "Procurement Head",
                "Procurement Executive",
            ],
            requiredModule: "procurement",
            keywords: ["material requisition", "pr", "procurement dashboard", "site requests"],
        },
        {
            id: "procurement-add-site",
            label: "Add Site",
            href: "/procurement-flow/add-site",
            paths: ["/procurement-flow/add-site"],
            icon: Building2,
            allowedRoles: [
                "CEO",
                "Project Director",
                "Regional Head",
                "Procurement Head",
                "Site Supervisor",
                "Procurement Executive",
            ],
            requiredModule: "procurement",
            keywords: ["procurement site", "new project site"],
        },
        {
            id: "regional-approvals",
            label: "Regional Approvals",
            href: "/procurement-flow/regional-approvals",
            paths: ["/procurement-flow/regional-approvals"],
            icon: ShieldAlert,
            allowedRoles: ["CEO", "Project Director", "Regional Head"],
            requiredModule: "procurement",
            keywords: ["regional head", "stage 1 approval", "pr approval"],
        },
        {
            id: "pd-pending-approvals",
            label: "PD Pending Approvals",
            href: "/procurement-flow/pending-approvals",
            paths: ["/procurement-flow/pending-approvals"],
            icon: ShieldAlert,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "procurement",
            counterKey: "pendingProcurements",
            keywords: ["project director approval", "pending approvals", "requisition signoff"],
        },
        {
            id: "approved-pd",
            label: "Approved (PD)",
            href: "/procurement-flow/approved",
            paths: ["/procurement-flow/approved"],
            icon: CheckSquare,
            allowedRoles: ["Procurement Head"],
            requiredModule: "procurement",
            keywords: ["approved requisitions", "assign executive"],
        },
        {
            id: "pending-procurements",
            label: "Pending Procurements",
            href: "/procurement-flow/pending-procurements",
            paths: ["/procurement-flow/pending-procurements"],
            icon: Activity,
            allowedRoles: ["Procurement Executive"],
            requiredModule: "procurement",
            counterKey: "pendingProcurements",
            keywords: ["pending buying", "fulfillment", "sourcing"],
        },
        {
            id: "completed-procurements",
            label: "Completed Procurements",
            href: "/procurement-flow/completed-procurements",
            paths: ["/procurement-flow/completed-procurements"],
            icon: CheckSquare,
            allowedRoles: ["Procurement Executive"],
            requiredModule: "procurement",
            keywords: ["delivered", "closed procurements", "history"],
        },
        {
            id: "purchase-orders",
            label: "Purchase Orders",
            href: "/procurement",
            paths: ["/procurement"],
            icon: ShoppingCart,
            allowedRoles: ["CEO", "Project Director"],
            requiredModule: "procurement",
            keywords: ["po", "purchase orders", "supplier orders"],
        },
        {
            id: "vendors-database",
            label: "Vendors Database",
            href: "/procurement-flow/vendors",
            paths: ["/procurement-flow/vendors"],
            icon: Building2,
            allowedRoles: ["CEO", "Project Director", "Procurement Head", "Procurement Executive"],
            requiredModule: "procurement",
            keywords: ["suppliers", "vendors", "payees"],
        },
    ]),

    makeGroup("hr_governance_settings", "HR, Governance & Settings", Settings, [
        {
            id: "employees",
            label: "Employees",
            href: "/hr/employees",
            paths: ["/hr/employees", "/hr/employees/new", "/hr/employees/edit"],
            icon: Users,
            allowedRoles: ["CEO", "Project Director", "Site Supervisor", "Accounts Head"],
            requiredModule: "hr_payroll",
            keywords: ["staff", "employee info form", "onboarding", "personnel", "workers"],
        },
        {
            id: "payroll",
            label: "HR & Payroll",
            href: "/payroll",
            paths: ["/payroll"],
            icon: DollarSign,
            allowedRoles: ["CEO", "Project Director"],
            requiredFeature: PlanFeature.HrPayroll,
            requiredModule: "hr_payroll",
            keywords: ["salary", "wages", "payslips", "attendance"],
        },
        {
            id: "enterprise-hrm",
            label: "Enterprise HRM & Finance",
            href: "/hr/enterprise-hrm",
            paths: ["/hr/enterprise-hrm"],
            icon: DollarSign,
            allowedRoles: ["CEO", "Project Director", "Accounts Head", "Accounts Assistant", "Admin", "Manager"],
            requiredModule: "hr_payroll",
            keywords: ["hrm", "payroll", "statutory", "eobi", "journal", "voucher", "enterprise", "integration", "loans", "advances", "settlement"],
        },
        {
            id: "application-forms",
            label: "Application Forms",
            href: "/application-forms",
            paths: ["/application-forms", "/application-forms/new"],
            icon: FileText,
            requiredModule: "hr_payroll",
            keywords: ["leave", "hr request", "application form"],
        },
        {
            id: "vehicle-travel-forms",
            label: "Vehicle Travel Forms",
            href: "/vehicle-travel-forms",
            paths: ["/vehicle-travel-forms", "/vehicle-travel-forms/new"],
            icon: Car,
            requiredModule: "hr_payroll",
            keywords: ["fleet", "mileage", "trip log", "vehicle"],
        },
        {
            id: "checklists",
            label: "Checklist Builder",
            href: "/checklists",
            paths: ["/checklists"],
            icon: ClipboardList,
            allowedRoles: ["CEO", "Project Director"],
            requiredFeature: PlanFeature.ChecklistFormBuilder,
            requiredModule: "compliance",
            keywords: ["inspection forms", "qa", "safety checklist", "templates"],
        },
        {
            id: "company-settings",
            label: "Company Settings",
            href: "/settings/company",
            paths: ["/settings/company"],
            icon: Settings,
            allowedRoles: ["CEO", "Project Director"],
            requiredCapabilities: ["settings.manage"],
            keywords: ["branding", "logo", "letterhead", "permissions", "capabilities", "company profile"],
        },
        {
            id: "users",
            label: "Users & Roles",
            href: "/users",
            paths: ["/users"],
            icon: ShieldAlert,
            allowedRoles: ["CEO", "Project Director"],
            keywords: ["accounts", "access control", "team members", "roles"],
        },
        {
            id: "audit-logs",
            label: "Audit Logs",
            href: "/audit-logs",
            paths: ["/audit-logs"],
            icon: Activity,
            allowedRoles: ["CEO", "Project Director"],
            requiredFeature: PlanFeature.AuditLogs,
            requiredModule: "compliance",
            keywords: ["security", "compliance", "history", "change log"],
        },
        {
            id: "sync-dashboard",
            label: "Sync Dashboard",
            href: "/sync-dashboard",
            paths: ["/sync-dashboard"],
            icon: RefreshCw,
            allowedRoles: ["CEO", "Project Director"],
            requiredFeature: PlanFeature.OfflineSync,
            keywords: ["offline", "outbox", "pwa", "synchronization"],
        },
        {
            id: "subscription-plans",
            label: "Billing & Plans",
            href: "/subscription/plans",
            paths: ["/subscription/plans"],
            icon: CreditCard,
            allowedRoles: ["CEO", "Project Director"],
            keywords: ["plan", "upgrade", "stripe", "subscription", "license"],
        },
    ]),
];

export const ALL_NAV_ITEMS: NavItemConfig[] = NAV_GROUPS.flatMap((g) => g.items);

export const QUICK_ACTIONS: QuickActionConfig[] = [
    {
        id: "qa-new-quotation",
        label: "+ New Quotation",
        description: "Draft a new commercial or service quotation",
        icon: Plus,
        href: "/quotations/new",
        allowedRoles: ["CEO", "Project Director", "Engineer", "Estimation"],
        requiredCapabilities: ["quotations.approve"],
        requiredModule: "quotations",
        keywords: ["create quote", "new estimate", "proposal"],
    },
    {
        id: "qa-new-arf",
        label: "+ New Amount Request (ARF)",
        description: "Submit an advance or operational fund request",
        icon: DollarSign,
        href: "/amount-request",
        requiredModule: "finance_arf",
        keywords: ["create arf", "request money", "cash advance"],
    },
    {
        id: "qa-new-expense",
        label: "+ New Expense",
        description: "Upload voucher receipt and log expenditure",
        icon: Receipt,
        href: "/expenses/new",
        requiredModule: "finance_arf",
        keywords: ["add expense", "upload bill", "reimbursement"],
    },
    {
        id: "qa-new-work-order",
        label: "+ New Work Order",
        description: "Dispatch field technicians to a customer site",
        icon: Briefcase,
        href: "/work-orders",
        allowedRoles: ["CEO", "Project Director"],
        requiredModule: "work_orders",
        keywords: ["dispatch job", "assign technician"],
    },
    {
        id: "qa-new-employee",
        label: "+ New Employee",
        description: "Onboard personnel record into HR registry",
        icon: Users,
        href: "/hr/employees/new",
        allowedRoles: ["CEO", "Project Director", "Site Supervisor", "Accounts Head"],
        requiredModule: "hr_payroll",
        keywords: ["add staff", "employee form", "hire"],
    },
    {
        id: "qa-enterprise-hrm",
        label: "Enterprise HRM & Finance",
        description: "Payroll, loans and advances posted straight into finance",
        icon: DollarSign,
        href: "/hr/enterprise-hrm",
        allowedRoles: ["CEO", "Project Director", "Accounts Head", "Accounts Assistant", "Admin", "Manager"],
        requiredModule: "hr_payroll",
        keywords: ["hrm", "payroll", "journal voucher", "enterprise"],
    },
    {
        id: "qa-company-settings",
        label: "Company Branding & Permissions",
        description: "Configure letterhead, taxes, and role capabilities",
        icon: Settings,
        href: "/settings/company",
        allowedRoles: ["CEO", "Project Director"],
        requiredCapabilities: ["settings.manage"],
        keywords: ["settings", "logo", "permissions", "roles"],
    },
    {
        id: "qa-zen-ai",
        label: "Open Zen AI Copilot",
        description: "Query live ERP metrics, quotations, and operational insights",
        icon: Sparkles,
        customEvent: "fzp:open-zen-ai",
        shortcutHint: "Ctrl J",
        requiredModule: "ai_copilot",
        keywords: ["ai", "zen", "assistant", "copilot", "ask"],
    },
];

/**
 * Checks whether a navigation item or quick action is visible to the current user
 * based on tenant module enablement, allowedRoles, and requiredCapabilities (OR-semantics).
 * Note: PlanFeature-gated items remain visible in Sidebar/CommandPalette with a lock icon
 * so admins can discover and upgrade, matching existing Sidebar behavior.
 */
export function isNavEntryVisible(
    entry: {
        allowedRoles?: string[];
        requiredCapabilities?: string[];
        requiredModule?: string;
    },
    auth: Pick<NavAccessAuth, "hasRole" | "hasCapability" | "isModuleEnabled">
): boolean {
    if (entry.requiredModule && !auth.isModuleEnabled(entry.requiredModule)) {
        return false;
    }

    const hasRestrictions = Boolean(
        (entry.allowedRoles && entry.allowedRoles.length > 0) ||
            (entry.requiredCapabilities && entry.requiredCapabilities.length > 0)
    );

    if (!hasRestrictions) return true;

    const isRoleAllowed = Boolean(
        entry.allowedRoles && entry.allowedRoles.length > 0 && auth.hasRole(entry.allowedRoles)
    );
    const isCapAllowed = Boolean(
        entry.requiredCapabilities &&
            entry.requiredCapabilities.length > 0 &&
            auth.hasCapability(entry.requiredCapabilities)
    );

    return isRoleAllowed || isCapAllowed;
}

/**
 * Preserves the Site Supervisor redirect rule: Site Supervisors without higher HR roles
 * land directly on `/hr/employees/new`.
 */
export function resolveNavItemHref(
    item: Pick<NavItemConfig, "id" | "href">,
    auth: Pick<NavAccessAuth, "hasRole">
): string {
    if (
        item.id === "employees" &&
        auth.hasRole(["Site Supervisor"]) &&
        !auth.hasRole(["CEO", "Project Director", "Accounts Head"])
    ) {
        return "/hr/employees/new";
    }
    return item.href;
}

/**
 * Determines whether a nav item matches the active location pathname.
 */
export function isNavItemActive(item: NavItemConfig, pathname: string, resolvedHref?: string): boolean {
    const targetHref = resolvedHref || item.href;
    if (pathname === targetHref || pathname === item.href) return true;

    // Special disambiguation so `/expenses/pending-arf` doesn't highlight `/expenses`
    if (item.id === "expenses" && pathname.startsWith("/expenses/pending-arf")) {
        return false;
    }

    if (item.paths && item.paths.length > 0) {
        return item.paths.some((p) => {
            if (pathname === p) return true;
            // Prefix match for edit/detail routes like `/quotations/edit/12` or `/job/45`
            if (p !== "/" && pathname.startsWith(`${p}/`)) return true;
            return false;
        });
    }

    return false;
}

export function findNavContextByPath(pathname: string): { group: NavGroupConfig; item: NavItemConfig } | null {
    // Pass 1: exact match
    for (const group of NAV_GROUPS) {
        for (const item of group.items) {
            if (item.href === pathname) {
                return { group, item };
            }
        }
    }
    // Pass 2: active path pattern match
    for (const group of NAV_GROUPS) {
        for (const item of group.items) {
            if (isNavItemActive(item, pathname)) {
                return { group, item };
            }
        }
    }
    return null;
}

export function getVisibleNavGroups(auth: NavAccessAuth): NavGroupConfig[] {
    return NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => isNavEntryVisible(item, auth)),
    })).filter((group) => group.items.length > 0);
}

export function getVisibleQuickActions(auth: NavAccessAuth): QuickActionConfig[] {
    return QUICK_ACTIONS.filter((qa) => {
        if (!isNavEntryVisible(qa, auth)) return false;
        if (qa.requiredFeature && !auth.hasFeature(qa.requiredFeature)) return false;
        return true;
    });
}

// ── Recent Pages (localStorage: fzp_recent_pages, max 6) ────────────────────
export function getRecentPageHrefs(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = localStorage.getItem(RECENT_PAGES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((entry) => (typeof entry === "string" ? entry : entry?.href))
            .filter((href): href is string => typeof href === "string" && href.startsWith("/"))
            .slice(0, MAX_RECENT_PAGES);
    } catch {
        return [];
    }
}

export function recordRecentPage(pathname: string): void {
    if (typeof window === "undefined") return;
    const match = findNavContextByPath(pathname);
    if (!match) return;
    const canonicalHref = match.item.href;
    try {
        const existing = getRecentPageHrefs().filter((h) => h !== canonicalHref);
        const updated = [canonicalHref, ...existing].slice(0, MAX_RECENT_PAGES);
        localStorage.setItem(RECENT_PAGES_STORAGE_KEY, JSON.stringify(updated));
    } catch {
        // Ignore storage quota errors
    }
}

export function getRecentNavItems(auth: NavAccessAuth): NavItemConfig[] {
    const hrefs = getRecentPageHrefs();
    const visibleMap = new Map<string, NavItemConfig>();
    for (const item of ALL_NAV_ITEMS) {
        if (isNavEntryVisible(item, auth)) {
            visibleMap.set(item.href, item);
        }
    }
    return hrefs.map((h) => visibleMap.get(h)).filter((item): item is NavItemConfig => Boolean(item));
}

// ── Pinned Favorites (localStorage: fzp_favorite_pages) ─────────────────────
export function getFavoritePageHrefs(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = localStorage.getItem(FAVORITE_PAGES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((h): h is string => typeof h === "string" && h.startsWith("/"));
    } catch {
        return [];
    }
}

export function toggleFavoritePage(href: string): string[] {
    const current = getFavoritePageHrefs();
    const updated = current.includes(href) ? current.filter((h) => h !== href) : [...current, href];
    try {
        localStorage.setItem(FAVORITE_PAGES_STORAGE_KEY, JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent("fzp:favorites-changed", { detail: updated }));
    } catch {
        // Ignore storage quota errors
    }
    return updated;
}

/**
 * Normalizes `/api/company/counters` payload regardless of flat or nested wrapper.
 */
export function normalizeWorkspaceCounters(raw: any): WorkspaceCounters {
    if (!raw || typeof raw !== "object") return {};
    const src = raw.counters && typeof raw.counters === "object" ? raw.counters : raw;
    const keys: CounterKey[] = [
        "pendingArfs",
        "pendingArfExceptions",
        "pendingQuotations",
        "pendingExpenses",
        "openWorkOrders",
        "pendingProcurements",
    ];
    const out: WorkspaceCounters = {};
    for (const k of keys) {
        const val = Number(src[k]);
        if (Number.isFinite(val) && val > 0) {
            out[k] = val;
        }
    }
    return out;
}

/**
 * Fast multi-token fuzzy matcher for Command Palette and Sidebar menu filter.
 */
export function matchesFuzzyQuery(
    query: string,
    fields: (string | undefined)[],
    keywords?: string[]
): boolean {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return true;
    const haystack = [...fields.filter(Boolean), ...(keywords || [])].join(" ").toLowerCase();
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return tokens.every((tok) => haystack.includes(tok));
}
