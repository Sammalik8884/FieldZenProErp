import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useMemo, useState } from "react";
import {
    Home, Users, MapPin, LogOut, FileText, FolderTree, Package, Receipt,
    Building2,
    ShieldAlert, X, Box, DollarSign, FileSignature, ClipboardList,
    Activity, Lock, Target, Car, Wallet, Calculator, CheckSquare, Warehouse,
    ShoppingCart, Wrench, Briefcase, RefreshCw, CreditCard, Calendar, AlertCircle, Settings
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { PlanFeature } from "../types/auth";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

type SidebarItem = {
    label: string;
    href?: string;
    icon?: any;
    paths?: string[];
    allowedRoles?: string[];
    requiredCapabilities?: string[];
    requiredModule?: string;
    isHeader?: boolean;
    requiredFeature?: PlanFeature;
    isDropdown?: boolean;
    subItems?: { label: string; action: string; icon: any }[];
};

const SIDEBAR_ITEMS: SidebarItem[] = [
    { label: "Employee Info Form", href: "/hr/employees", paths: ["/hr/employees", "/hr/employees/new", "/hr/employees/edit"], icon: Users, allowedRoles: ["CEO", "Project Director", "Site Supervisor", "Accounts Head"], requiredModule: "hr_payroll" },
    { label: "Dashboard", href: "/dashboard", icon: Home },
    { label: "ARF Exceptions", href: "/arf-exceptions", icon: ShieldAlert, requiredCapabilities: ["ceo.override"], requiredModule: "finance_arf" },
    { label: "Amount Request Form", href: "/amount-request", icon: DollarSign, requiredModule: "finance_arf" },

    { label: "Expenses", href: "/expenses", icon: Receipt, requiredModule: "finance_arf" },
    { label: "Pending Expense Uploads", href: "/expenses/pending-arf", paths: ["/expenses/pending-arf"], icon: AlertCircle, requiredModule: "finance_arf" },
    { label: "Offices", href: "/offices", icon: Building2, allowedRoles: ["CEO", "Project Director"] },
    { label: "Projects", href: "/projects", icon: FolderTree, allowedRoles: ["CEO", "Project Director"], requiredModule: "project_docs" },
    {
        label: "Project Documents",
        href: "/project-documents",
        icon: FileSignature,
        allowedRoles: ["CEO", "Project Director"],
        requiredModule: "project_docs",
    },

    { label: "Store Management", isHeader: true, allowedRoles: ["CEO", "Procurement Executive"] },
    { label: "Tools Inventory", href: "/store/tools", paths: ["/store/tools"], icon: Package, allowedRoles: ["CEO", "Procurement Executive"], requiredModule: "inventory_store" },
    { label: "Site Inventory", href: "/store/inventory", paths: ["/store/inventory"], icon: Warehouse, allowedRoles: ["CEO", "Procurement Executive"], requiredModule: "inventory_store" },
    { label: "Daily Store Logs", href: "/store/logs", paths: ["/store/logs", "/store/logs/new"], icon: ClipboardList, allowedRoles: ["CEO", "Procurement Executive"], requiredModule: "inventory_store" },

    { label: "Sales & Leads", isHeader: true, allowedRoles: ["CEO", "Project Director", "Salesman", "Estimation", "Engineer", "Worker", "Technician"] },
    { label: "Sales Management", href: "/sales/leads", icon: Target, allowedRoles: ["CEO", "Project Director", "Salesman", "Engineer", "Worker", "Technician"], requiredModule: "crm" },
    { label: "BOQ / Drawings Portal", href: "/sales/boq-portal", icon: FileText, allowedRoles: ["CEO", "Project Director", "Estimation"], requiredModule: "quotations" },
    { label: "Activity (Salesmen)", href: "/sales/activity", icon: Activity, allowedRoles: ["CEO", "Project Director"], requiredModule: "crm" },
    { label: "Activity (Estimators)", href: "/dashboard/estimator-activity", icon: Activity, allowedRoles: ["CEO", "Project Director"], requiredModule: "quotations" },
    { label: "My Sales Dashboard", href: "/sales/my-dashboard", icon: MapPin, allowedRoles: ["CEO", "Project Director", "Salesman", "Estimation"], requiredModule: "crm" },
    { label: "Salesman Calendar", href: "/sales/calendar", icon: Calendar, allowedRoles: ["CEO", "Project Director", "Salesman", "Estimation", "Engineer", "Worker", "Technician"], requiredModule: "crm" },

    { label: "Foundation", isHeader: true },
    { label: "Users & Roles", href: "/users", icon: ShieldAlert, allowedRoles: ["CEO", "Project Director"] },
    { label: "Application Forms", href: "/application-forms", paths: ["/application-forms", "/application-forms/new"], icon: FileText, requiredModule: "hr_payroll" },
    { label: "Vehicle Travel Forms", href: "/vehicle-travel-forms", paths: ["/vehicle-travel-forms", "/vehicle-travel-forms/new"], icon: Car, requiredModule: "hr_payroll" },

    { label: "CRM & Assets", isHeader: true, allowedRoles: ["CEO", "Project Director"] },
    { label: "Clients (CRM)", href: "/customers", icon: Users, paths: ["/customers", "/sites"], allowedRoles: ["CEO", "Project Director"], requiredModule: "crm" },
    { label: "Assets", href: "/assets", icon: Box, allowedRoles: ["CEO", "Project Director"], requiredModule: "work_orders" },

    { label: "Inventory", isHeader: true, allowedRoles: ["CEO", "Project Director", "Estimation", "Procurement Head"], requiredCapabilities: ["products.manage"] },
    { label: "Products", href: "/products", icon: Package, paths: ["/products", "/categories"], allowedRoles: ["CEO", "Project Director", "Estimation", "Procurement Head"], requiredCapabilities: ["products.manage"], requiredModule: "inventory_store" },
    { label: "Procurement (POs)", href: "/procurement", icon: ShoppingCart, allowedRoles: ["CEO", "Project Director"], requiredModule: "procurement" },
    { label: "Inventory", href: "/inventory", icon: FolderTree, allowedRoles: ["CEO", "Project Director"], requiredModule: "inventory_store" },

    { label: "Procurement Requirements", isHeader: true, allowedRoles: ["CEO", "Project Director", "Site Supervisor", "Regional Head", "Procurement Head", "Procurement Executive"] },
    { label: "Dashboard", href: "/procurement-flow/dashboard", icon: ClipboardList, allowedRoles: ["CEO", "Project Director", "Site Supervisor", "Regional Head", "Procurement Head", "Procurement Executive"], requiredModule: "procurement" },
    { label: "Add Site", href: "/procurement-flow/add-site", icon: Building2, allowedRoles: ["CEO", "Project Director", "Regional Head", "Procurement Head", "Site Supervisor", "Procurement Executive"], requiredModule: "procurement" },
    { label: "Regional Approvals", href: "/procurement-flow/regional-approvals", icon: ShieldAlert, allowedRoles: ["CEO", "Project Director", "Regional Head"], requiredModule: "procurement" },
    { label: "Pending Approvals", href: "/procurement-flow/pending-approvals", icon: ShieldAlert, allowedRoles: ["CEO", "Project Director"], requiredModule: "procurement" },
    { label: "Approved (PD)", href: "/procurement-flow/approved", icon: CheckSquare, allowedRoles: ["Procurement Head"], requiredModule: "procurement" },
    { label: "Pending Procurements", href: "/procurement-flow/pending-procurements", icon: Activity, allowedRoles: ["Procurement Executive"], requiredModule: "procurement" },
    { label: "Completed Procurements", href: "/procurement-flow/completed-procurements", icon: CheckSquare, allowedRoles: ["Procurement Executive"], requiredModule: "procurement" },
    { label: "Vendors Database", href: "/procurement-flow/vendors", icon: Building2, allowedRoles: ["CEO", "Project Director", "Procurement Head", "Procurement Executive"], requiredModule: "procurement" },

    { label: "Operations & Jobs", isHeader: true, allowedRoles: ["CEO", "Project Director", "Engineer", "Worker", "Technician", "Estimation"], requiredCapabilities: ["supply_quotations.access"] },
    { label: "Sales & Quotes", href: "/quotations", icon: FileText, paths: ["/quotations", "/quotations/new", "/quotations/edit"], allowedRoles: ["CEO", "Project Director", "Engineer", "Estimation"], requiredModule: "quotations" },
    {
        label: "Supply Quotations",
        href: "/supply-quotations",
        icon: FileText,
        paths: ["/supply-quotations", "/supply-quotations/new", "/supply-quotations/edit"],
        requiredCapabilities: ["supply_quotations.access"],
        requiredModule: "quotations",
    },
    {
        label: "Sales Invoices",
        href: "/sales-invoices",
        icon: FileText,
        paths: ["/sales-invoices", "/sales-invoices/new", "/sales-invoices/edit"],
        requiredCapabilities: ["supply_quotations.access"],
        requiredModule: "finance_arf",
    },
    { label: "Contracts & AMCs", href: "/contracts", icon: FileSignature, allowedRoles: ["CEO", "Project Director", "Engineer"], requiredModule: "quotations" },
    { label: "Dispatch (Jobs)", href: "/work-orders", icon: Briefcase, allowedRoles: ["CEO", "Project Director"], requiredModule: "work_orders" },
    { label: "My Jobs", href: "/my-jobs", icon: Wrench, paths: ["/my-jobs", "/job/:id"], allowedRoles: ["CEO", "Project Director", "Engineer", "Worker", "Technician"], requiredModule: "work_orders" },
    { label: "Checklist Form Builder", href: "/checklists", icon: ClipboardList, allowedRoles: ["CEO", "Project Director"], requiredFeature: PlanFeature.ChecklistFormBuilder, requiredModule: "compliance" },

    { label: "Financials", isHeader: true, allowedRoles: ["CEO", "Project Director"] },
    { label: "Invoices", href: "/invoices", icon: Receipt, allowedRoles: ["CEO", "Project Director"], requiredModule: "finance_arf" },
    { label: "HR & Payroll", href: "/payroll", icon: DollarSign, allowedRoles: ["CEO", "Project Director"], requiredFeature: PlanFeature.HrPayroll, requiredModule: "hr_payroll" },

    { label: "Accounts Module", isHeader: true, allowedRoles: ["CEO", "Accounts Head", "Project Director"], requiredCapabilities: ["accounts.access", "accounts.release_payment"] },
    { label: "ARF Dashboard", href: "/accounts/arf-dashboard", icon: Wallet, allowedRoles: ["CEO", "Accounts Head", "Project Director"], requiredCapabilities: ["accounts.access"], requiredModule: "finance_arf" },
    { label: "Manage Cheques", href: "/accounts/manage-cheques", icon: CreditCard, allowedRoles: ["CEO", "Accounts Head"], requiredCapabilities: ["accounts.release_payment"], requiredModule: "finance_arf" },
    { label: "Expense Auditor", href: "/accounts/expense-auditor", icon: Calculator, allowedRoles: ["CEO", "Accounts Head", "Project Director"], requiredCapabilities: ["accounts.access"], requiredModule: "finance_arf" },

    { label: "System", isHeader: true, allowedRoles: ["CEO", "Project Director"], requiredCapabilities: ["settings.manage"] },
    { label: "Company Settings", href: "/settings/company", paths: ["/settings/company"], icon: Settings, allowedRoles: ["CEO", "Project Director"], requiredCapabilities: ["settings.manage"] },
    { label: "Activity Monitoring", href: "/activity-monitoring", icon: Activity, allowedRoles: ["CEO", "Project Director"] },
    { label: "Audit Logs", href: "/audit-logs", icon: Activity, allowedRoles: ["CEO", "Project Director"], requiredFeature: PlanFeature.AuditLogs, requiredModule: "compliance" },
    { label: "Sync Dashboard", href: "/sync-dashboard", icon: RefreshCw, allowedRoles: ["CEO", "Project Director"], requiredFeature: PlanFeature.OfflineSync },
    { label: "Billing & Plans", href: "/subscription/plans", icon: CreditCard, allowedRoles: ["CEO", "Project Director"] },
];

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

export const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
    const { logout, user, hasRole, hasCapability, hasFeature, isModuleEnabled } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [openDropdowns, setOpenDropdowns] = useState<Record<string, boolean>>({});

    const brandName = user?.companyName?.trim() || "FieldZenPro";
    const brandInitials = user?.companyName?.trim()
        ? user.companyName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "FZ"
        : "FZ";

    const toggleDropdown = (label: string) => {
        setOpenDropdowns((prev: Record<string, boolean>) => ({ ...prev, [label]: !prev[label] }));
    };

    const visibleSidebarItems = useMemo(() => {
        // Pass 1: filter items by role, capability, and tenant enabledModules
        const filtered = SIDEBAR_ITEMS.filter((item) => {
            if (!item.isHeader && item.requiredModule && !isModuleEnabled(item.requiredModule)) {
                return false;
            }
            const hasRestrictions = Boolean(
                (item.allowedRoles && item.allowedRoles.length > 0) ||
                (item.requiredCapabilities && item.requiredCapabilities.length > 0)
            );
            const isRoleAllowed = Boolean(item.allowedRoles && item.allowedRoles.length > 0 && hasRole(item.allowedRoles));
            const isCapAllowed = Boolean(item.requiredCapabilities && item.requiredCapabilities.length > 0 && hasCapability(item.requiredCapabilities));

            if (hasRestrictions && !isRoleAllowed && !isCapAllowed) {
                return false;
            }
            return true;
        });

        // Pass 2: drop any header that has no visible non-header items following it before the next header
        return filtered.filter((item, idx) => {
            if (!item.isHeader) return true;
            for (let j = idx + 1; j < filtered.length; j++) {
                if (filtered[j].isHeader) return false;
                return true;
            }
            return false;
        });
    }, [user, hasRole, hasCapability, isModuleEnabled]);

    return (
        <div className={cn(
            "fixed md:relative inset-y-0 left-0 z-50 flex flex-col bg-card border-r border-border text-foreground w-64 transition-all duration-300 ease-in-out h-full elevation-2 shrink-0",
            isOpen ? "translate-x-0 md:ml-0" : "-translate-x-full md:-ml-64"
        )}>
            <div className="p-4 sm:p-5 flex justify-between items-center border-b border-border">
                <div className="flex items-center space-x-3 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-black text-sm tracking-tighter shadow-sm shrink-0">
                        {brandInitials}
                    </div>
                    <div className="flex items-baseline min-w-0">
                        <span className="text-lg font-bold tracking-tight text-foreground truncate" title={brandName}>
                            {brandName}
                        </span>
                        <span className="text-primary font-bold text-lg ml-0.5 shrink-0">*</span>
                    </div>
                </div>
                <button onClick={onClose} className="md:hidden p-2 text-muted-foreground hover:bg-secondary rounded-lg transition-colors">
                    <X className="h-5 w-5" />
                </button>
            </div>

            <nav className="flex-1 px-2 py-3 space-y-0.5 relative overflow-y-auto custom-scrollbar">

                {visibleSidebarItems.map((item, index) => {
                    if (item.isHeader) {
                        return (
                            <div key={`header-${item.label}-${index}`} className="px-4 pt-5 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                                {item.label}
                            </div>
                        );
                    }

                    let href = item.href as string;
                    if (item.label === "Employee Info Form" && hasRole(["Site Supervisor"]) && !hasRole(["CEO", "Project Director", "Accounts Head"])) {
                        href = "/hr/employees/new";
                    }
                    const isActive = location.pathname === href || item.paths?.includes(location.pathname);
                    const isLocked = item.requiredFeature ? !hasFeature(item.requiredFeature) : false;

                    return (
                        <div key={href} className="space-y-1">
                            {isLocked ? (
                                <button
                                    onClick={() => {
                                        if (isOpen && window.innerWidth < 768) onClose();
                                        navigate("/subscription/plans");
                                    }}
                                    className="w-full flex items-center justify-between space-x-3 px-4 py-3 rounded-lg transition-all duration-300 relative overflow-hidden group font-medium text-sm text-muted-foreground/50 hover:bg-secondary/20 hover:text-muted-foreground"
                                    title="Upgrade to Pro to unlock this feature"
                                >
                                    <div className="flex items-center space-x-3">
                                        <item.icon className="h-5 w-5 opacity-50" />
                                        <span>{item.label}</span>
                                    </div>
                                    <div className="bg-background/80 p-1 rounded backdrop-blur-sm border border-border/50">
                                        <Lock className="h-3 w-3 text-amber-500/70" />
                                    </div>
                                </button>
                            ) : item.isDropdown ? (
                                <button
                                    onClick={(e) => {
                                        e.preventDefault();
                                        toggleDropdown(item.label);
                                    }}
                                    className={cn(
                                        "w-full flex items-center justify-between space-x-3 px-4 py-2.5 rounded-lg transition-all duration-200 relative overflow-hidden group font-medium text-sm",
                                        openDropdowns[item.label]
                                            ? "bg-primary/10 text-primary font-semibold"
                                             : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                                    )}
                                >
                                    <div className="flex items-center space-x-3">
                                        <item.icon className="h-5 w-5" />
                                        <span>{item.label}</span>
                                    </div>
                                </button>
                            ) : (
                                <NavLink
                                    to={href}
                                    onClick={() => { if (isOpen && window.innerWidth < 768) onClose(); }}
                                    className={cn(
                                        "flex items-center justify-between space-x-3 px-4 py-2.5 rounded-lg transition-all duration-200 relative overflow-hidden group font-medium text-sm",
                                        isActive
                                            ? "bg-primary/10 text-primary font-semibold"
                                            : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                                    )}
                                >
                                    <div className="flex items-center space-x-3">
                                        <item.icon className="h-5 w-5" />
                                        <span>{item.label}</span>
                                    </div>
                                </NavLink>
                            )}

                            {/* Custom SubItems Dropdown */}
                            {!isLocked && item.isDropdown && openDropdowns[item.label] && item.subItems && (
                                <div className="pl-12 flex flex-col space-y-1 mt-1 animate-in slide-in-from-top-2 duration-200">
                                    {item.subItems.map((sub, idx) => (
                                        <button
                                            key={idx}
                                            onClick={() => {
                                                window.dispatchEvent(new CustomEvent(sub.action));
                                                if (isOpen && window.innerWidth < 768) onClose();
                                            }}
                                            className="text-xs py-2 px-2 rounded-md transition-colors flex items-center space-x-2 text-muted-foreground hover:text-foreground hover:bg-secondary/50 text-left w-full"
                                        >
                                            <sub.icon className="h-3 w-3" />
                                            <span>{sub.label}</span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Submenu for Products / Catalog */}
                            {!isLocked && item.label === "Products" && isActive && (
                                <div className="pl-12 flex flex-col space-y-1 mt-1 animate-in slide-in-from-top-2 duration-200">
                                    <NavLink
                                        to="/products"
                                        className={({ isActive }) => cn(
                                            "text-xs py-2 px-2 rounded-md transition-colors flex items-center space-x-2",
                                            isActive ? "text-primary font-medium bg-primary/5" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                                        )}
                                    >
                                        <Package className="h-3 w-3" />
                                        <span>Items & Services</span>
                                    </NavLink>
                                    <NavLink
                                        to="/categories"
                                        className={({ isActive }) => cn(
                                            "text-xs py-2 px-2 rounded-md transition-colors flex items-center space-x-2",
                                            isActive ? "text-primary font-medium bg-primary/5" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                                        )}
                                    >
                                        <FolderTree className="h-3 w-3" />
                                        <span>Categories</span>
                                    </NavLink>
                                </div>
                            )}
                            {/* Submenu for CRM */}
                            {!isLocked && item.label === "Clients (CRM)" && isActive && (
                                <div className="pl-12 flex flex-col space-y-1 mt-1 animate-in slide-in-from-top-2 duration-200">
                                    <NavLink
                                        to="/customers"
                                        className={({ isActive }) => cn(
                                            "text-xs py-2 px-2 rounded-md transition-colors",
                                            isActive ? "text-primary font-medium bg-primary/5" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                                        )}
                                    >
                                        Client List
                                    </NavLink>
                                    <NavLink
                                        to="/sites"
                                        className={({ isActive }) => cn(
                                            "text-xs py-2 px-2 rounded-md transition-colors flex items-center space-x-2",
                                            isActive ? "text-primary font-medium bg-primary/5" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                                        )}
                                    >
                                        <MapPin className="h-3 w-3" />
                                        <span>Sites & Locations</span>
                                    </NavLink>
                                </div>
                            )}
                        </div>
                    );
                })}
            </nav>

            <div className="p-4 border-t border-border">
                <div className="flex items-center space-x-3 mb-3 px-1">
                    <div className="h-9 w-9 rounded-full bg-primary flex items-center justify-center shadow-sm">
                        <span className="text-primary-foreground font-semibold text-sm">
                            {user?.fullName?.[0] || 'U'}
                        </span>
                    </div>
                    <div className="flex flex-col min-w-0">
                        <span className="text-sm font-semibold truncate">{user?.fullName || 'User'}</span>
                        <span className="text-xs text-muted-foreground truncate">{user?.email}</span>
                    </div>
                </div>

                <button
                    onClick={logout}
                    className="w-full flex items-center justify-center space-x-2 px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/5 transition-all duration-200 text-sm font-medium"
                >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                </button>
            </div>
        </div>
    );
};
