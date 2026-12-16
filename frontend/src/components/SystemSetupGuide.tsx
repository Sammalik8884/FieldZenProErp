import { useState, useEffect } from "react";
import {
    Users,
    LayoutGrid,
    Building2,
    Wallet,
    Box,
    FileText,
    LayoutDashboard,
    Truck,
    Briefcase,
    FileCheck,
    CheckCircle2,
    ChevronRight,
    AlertCircle,
    PlayCircle,
    X,
    Compass,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

const phases = [
    {
        id: 1,
        title: "Foundation",
        description: "Configure core users, roles, taxonomy, and warehouse locations.",
        icon: <Users className="h-4 w-4" />,
        steps: [
            { name: "Users & Roles", path: "/users", description: "Create Managers, Admins, and Field Technicians.", icon: <Users className="h-4 w-4" /> },
            { name: "Categories", path: "/categories", description: "Define groups for assets, products, and checklists.", icon: <LayoutGrid className="h-4 w-4" /> },
            { name: "Vendors", path: "/procurement-flow/vendors", description: "Register approved suppliers for procurement.", icon: <Truck className="h-4 w-4" /> },
            { name: "Warehouses", path: "/inventory", description: "Establish storage locations for stock.", icon: <Building2 className="h-4 w-4" /> },
        ],
    },
    {
        id: 2,
        title: "CRM & Assets",
        description: "Build your client directory, sites, and physical asset registry.",
        icon: <Building2 className="h-4 w-4" />,
        steps: [
            { name: "Customers", path: "/customers", description: "Add client companies and primary contacts.", icon: <Briefcase className="h-4 w-4" /> },
            { name: "Sites", path: "/sites", description: "Link physical locations/buildings to Customers.", icon: <Building2 className="h-4 w-4" /> },
            { name: "Assets", path: "/assets", description: "Log installed equipment to customer Sites.", icon: <Box className="h-4 w-4" /> },
        ],
    },
    {
        id: 3,
        title: "Inventory",
        description: "Manage internal stock and commercial item catalog.",
        icon: <Box className="h-4 w-4" />,
        steps: [
            { name: "Products", path: "/products", description: "Add items and services to your catalog.", icon: <Box className="h-4 w-4" /> },
            { name: "Purchase Orders", path: "/procurement", description: "Order products from Vendors into Warehouses.", icon: <FileText className="h-4 w-4" /> },
            { name: "Stock & Transfers", path: "/inventory", description: "Track and transfer stock across Warehouses.", icon: <PlayCircle className="h-4 w-4" /> },
        ],
    },
    {
        id: 4,
        title: "Operations & Jobs",
        description: "Issue quotes, manage AMC contracts, and dispatch field work.",
        icon: <Briefcase className="h-4 w-4" />,
        steps: [
            { name: "Quotations", path: "/quotations", description: "Quote products & services to Customers/Sites.", icon: <FileText className="h-4 w-4" /> },
            { name: "Contracts", path: "/contracts", description: "Setup recurring maintenance agreements.", icon: <FileCheck className="h-4 w-4" /> },
            { name: "Work Orders", path: "/work-orders", description: "Dispatch jobs to field technicians.", icon: <LayoutDashboard className="h-4 w-4" /> },
            { name: "Checklists", path: "/checklists", description: "Create inspection standards for field jobs.", icon: <CheckCircle2 className="h-4 w-4" /> },
        ],
    },
    {
        id: 5,
        title: "Financials",
        description: "Invoice customers and run technician payroll.",
        icon: <Wallet className="h-4 w-4" />,
        steps: [
            { name: "Invoices", path: "/invoices", description: "Generate bills from completed Work Orders or Quotes.", icon: <FileText className="h-4 w-4" /> },
            { name: "ARF & Expenses", path: "/amount-request", description: "Manage operational fund requests and vouchers.", icon: <Wallet className="h-4 w-4" /> },
            { name: "Payroll", path: "/payroll", description: "Process payroll for field and office personnel.", icon: <Wallet className="h-4 w-4" /> },
        ],
    },
];

export const SystemSetupGuide = () => {
    const { hasRole, user } = useAuth();
    const [activePhase, setActivePhase] = useState(1);
    const [isVisible, setIsVisible] = useState(true);

    useEffect(() => {
        const hasSeen = localStorage.getItem("hasSeenSetupGuide");
        if (hasSeen === "true") {
            setIsVisible(false);
        }
    }, []);

    if ((user && !hasRole(["CEO"])) || !isVisible) {
        return null;
    }

    const handleDismiss = () => {
        localStorage.setItem("hasSeenSetupGuide", "true");
        setIsVisible(false);
    };

    const currentPhase = phases.find((p) => p.id === activePhase) || phases[0];

    return (
        <div className="orderful-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border bg-background/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground flex items-center gap-1.5">
                        <Compass className="h-3.5 w-3.5 text-primary" />
                        <span>WORKSPACE ONBOARDING</span>
                    </div>
                    <h2 className="text-base font-bold tracking-[-0.015em] text-foreground mt-0.5">
                        System Setup Dependency Chain
                    </h2>
                </div>
                <button
                    type="button"
                    onClick={handleDismiss}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors self-start sm:self-auto"
                    title="Dismiss guide permanently"
                >
                    <span>Dismiss Guide</span>
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>

            <div className="flex flex-col md:flex-row">
                {/* Phase Rail */}
                <div className="md:w-72 border-b md:border-b-0 md:border-r border-border p-3 space-y-1 bg-background/30">
                    {phases.map((phase) => {
                        const isActive = activePhase === phase.id;
                        return (
                            <button
                                key={phase.id}
                                type="button"
                                onClick={() => setActivePhase(phase.id)}
                                className={`relative w-full flex items-start gap-3 p-3 rounded-lg text-left transition-colors ${
                                    isActive
                                        ? "bg-[#101828]/[0.05] dark:bg-white/[0.08] text-foreground"
                                        : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                                }`}
                            >
                                {isActive && (
                                    <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[#e42b0c]" />
                                )}
                                <div className="h-7 w-7 rounded-lg bg-card border border-border flex items-center justify-center shrink-0 mt-0.5">
                                    {phase.icon}
                                </div>
                                <div className="min-w-0">
                                    <div className="text-xs font-bold">
                                        Phase {phase.id}: {phase.title}
                                    </div>
                                    <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                                        {phase.description}
                                    </p>
                                </div>
                            </button>
                        );
                    })}

                    <div className="mt-3 p-3 rounded-lg bg-background border border-border text-[11px] text-muted-foreground flex gap-2">
                        <AlertCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <p>
                            Create base entities (e.g. Customers) before dependent records (e.g. Sites) so lookup dropdowns populate cleanly.
                        </p>
                    </div>
                </div>

                {/* Phase Steps */}
                <div className="flex-1 p-5 bg-card">
                    <div className="mb-4 pb-3 border-b border-border flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-bold text-foreground">
                                Phase {currentPhase.id}: {currentPhase.title}
                            </h3>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                {currentPhase.description}
                            </p>
                        </div>
                        <span className="text-[11px] font-semibold text-muted-foreground">
                            {currentPhase.steps.length} steps
                        </span>
                    </div>

                    <div className="grid gap-2.5">
                        {currentPhase.steps.map((step, idx) => (
                            <div
                                key={idx}
                                className="flex items-center justify-between gap-3 p-3 rounded-lg bg-background/60 border border-border hover:border-input transition-colors"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="h-8 w-8 rounded-lg bg-card border border-border flex items-center justify-center text-foreground shrink-0">
                                        {step.icon}
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="text-xs font-bold text-foreground truncate">
                                            {idx + 1}. {step.name}
                                        </h4>
                                        <p className="text-xs text-muted-foreground truncate">
                                            {step.description}
                                        </p>
                                    </div>
                                </div>

                                <Link
                                    to={step.path}
                                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors shrink-0"
                                >
                                    <span>Open</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Link>
                            </div>
                        ))}
                    </div>

                    {activePhase < phases.length && (
                        <div className="mt-4 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setActivePhase((p) => p + 1)}
                                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-secondary hover:bg-secondary/80 text-xs font-semibold text-foreground transition-colors"
                            >
                                <span>Next: Phase {activePhase + 1}</span>
                                <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
