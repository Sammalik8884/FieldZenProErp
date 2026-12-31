import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import toast from "react-hot-toast";
import {
    X,
    Send,
    Plus,
    Trash2,
    Check,
    Loader2,
    FileSpreadsheet,
    Upload,
    ArrowRight,
    ArrowUpRight,
    AlertTriangle,
    MessageSquare,
    History,
    ShieldCheck,
    FileText,
    Sparkles,
    Minus,
    Maximize2,
    Minimize2,
    PanelRight,
    Mic,
    MicOff,
    Copy,
    Paperclip,
    Search,
    ChevronDown,
    Building2,
} from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { isImpersonationReadOnly } from "../../services/apiClient";
import { customerService } from "../../services/customerService";
import { siteService } from "../../services/siteService";
import { CustomerDto } from "../../types/customer";
import { SiteDto } from "../../types/site";
import {
    zenAiService,
    ZenAiStatusDto,
    ZenConversationSummaryDto,
    ZenMessageDto,
    ZenActionProposalDto,
    BoqQuoteResultDto,
    formatConfidencePercent,
    getMatchSourceMeta,
} from "../../services/zenAiService";

export type ZenDrawerTab = "chat" | "boq";
type ZenWindowMode = "minimized" | "compact" | "docked" | "expanded";

export interface OpenZenAiEventDetail {
    tab?: ZenDrawerTab;
    open?: boolean;
    toggle?: boolean;
}

const MODE_STORAGE_KEY = "fzp_zen_window_mode_v1";
const WIDTH_STORAGE_KEY = "fzp_zen_window_width_v1";

function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractErrorMessage(err: any, fallback: string): string {
    const data = err?.response?.data;
    if (!data) return err?.message || fallback;
    if (typeof data === "string") return data;
    return data.error || data.Error || data.message || data.Message || data.title || fallback;
}

function formatActionLabel(actionType?: string): string {
    switch ((actionType || "").toUpperCase()) {
        case "CREATE_CUSTOMER":
            return "New Client";
        case "CREATE_SALES_LEAD":
            return "New Sales Lead";
        case "SCHEDULE_SALES_MEETING":
            return "Calendar Meeting";
        case "CREATE_QUOTATION_DRAFT":
        case "CREATE_DRAFT_QUOTATION":
            return "Draft Quotation";
        case "CREATE_WORK_ORDER":
            return "New Work Order";
        case "CREATE_ARF":
        case "CREATE_ARF_DRAFT":
            return "ARF Request";
        case "UPDATE_AI_QUOTA":
            return "AI Limit Settings";
        default:
            return (actionType || "Action")
                .replace(/_/g, " ")
                .toLowerCase()
                .replace(/\b\w/g, (c) => c.toUpperCase());
    }
}

function extractProposalUnmatchedItems(proposal?: ZenActionProposalDto | null): string[] {
    if (!proposal) return [];
    const fromPayload = Array.isArray(proposal.payload?.unmatchedItems)
        ? proposal.payload.unmatchedItems
        : [];
    const fromResult = Array.isArray(proposal.result?.unmatchedItems)
        ? proposal.result!.unmatchedItems!
        : [];
    const source = fromResult.length > 0 ? fromResult : fromPayload;
    return source.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
}

function sanitizeAssistantContent(text?: string): string {
    if (!text) return "";
    return text
        .replace(/`?(?:get_company_overview|query_[a-z0-9_]+|propose_[a-z0-9_]+)`?/gi, "")
        .replace(/^\s*([-*_]\s*){3,}$/gm, "")
        .replace(/^(#{1,6}\s*)[\p{Extended_Pictographic}\uFE0F\u200D\s]+/gmu, "$1")
        .replace(/ {2,}/g, " ")
        .trim();
}

function stripMarkdownForClipboard(text?: string): string {
    const clean = sanitizeAssistantContent(text);
    if (!clean) return "";
    return clean
        .replace(/\*{2,3}([^*\n]+(?:\n(?!\s*(?:[*#•\-]|\d+[.)]|$))[^*\n]+)?)\*{2,3}/g, "$1")
        .replace(/^#{1,6}\s*/gm, "")
        .replace(/^\s*[\*\-]\s+/gm, "• ")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/(\d\s*)\*(\s*\d)/g, "$1\u0000$2")
        .replace(/\*/g, "")
        .replace(/\u0000/g, "*")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function renderProposalPayloadEntries(payload: any): Array<{ key: string; value: string }> {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
    const entries: Array<{ key: string; value: string }> = [];
    for (const [rawKey, rawVal] of Object.entries(payload)) {
        if (rawVal === null || rawVal === undefined || rawVal === "") continue;
        if (typeof rawVal === "string" || typeof rawVal === "number" || typeof rawVal === "boolean") {
            const label = rawKey
                .replace(/([A-Z])/g, " $1")
                .replace(/^./, (s) => s.toUpperCase())
                .trim();
            entries.push({
                key: label,
                value: typeof rawVal === "number" ? rawVal.toLocaleString() : String(rawVal),
            });
        }
        if (entries.length >= 6) break;
    }
    return entries;
}

interface StarterCard {
    label: string;
    prompt: string;
    tag: string;
}

const ZenCopilotDrawer: React.FC = () => {
    const navigate = useNavigate();
    const { user, countryProfile, hasCapability } = useAuth();

    const userRoles = user?.roles || [];
    const isCeoOnly =
        userRoles.includes("CEO") ||
        userRoles.includes("Admin") ||
        hasCapability("ceo.override");
    const isCeoOrDirector =
        isCeoOnly ||
        userRoles.includes("Project Director") ||
        hasCapability("director.approve");
    const isEstimationOrEngineer =
        userRoles.includes("Estimation") || userRoles.includes("Engineer");
    const isSalesman = userRoles.includes("Salesman");
    const isAccounts =
        userRoles.includes("Accounts Head") ||
        userRoles.includes("Accounts Assistant") ||
        hasCapability("accounts.access");
    const isProcurement =
        userRoles.includes("Procurement Head") || userRoles.includes("Procurement Executive");

    const canUseBoqToQuote =
        isCeoOrDirector || isEstimationOrEngineer || isSalesman || hasCapability("quotations.approve");

    const firstName = useMemo(() => {
        const raw = (user?.fullName || user?.email || "").trim();
        if (!raw) return "there";
        return raw.split(/[\s@]+/)[0] || "there";
    }, [user]);

    const friendlyRoleLabel = useMemo(() => {
        if (isCeoOnly) return "CEO · All ERP Modules & Team Analytics";
        if (isCeoOrDirector) return "Director · Operations, Quotes & Finance";
        if (isSalesman && !isEstimationOrEngineer) return "Salesman · Your Pipeline & Quotes";
        if (isEstimationOrEngineer) return "Estimator · BOQ & Quotations";
        if (isAccounts) return "Accounts · Invoices, Cheques & ARFs";
        if (isProcurement) return "Procurement · POs & Inventory";
        return "Field & Operations · Assigned Work";
    }, [isCeoOrDirector, isSalesman, isEstimationOrEngineer, isAccounts, isProcurement]);

    const starterCards = useMemo<StarterCard[]>(() => {
        const sampleCity = countryProfile.sampleCities[0] || "Head Office";
        if (isCeoOnly) {
            return [
                {
                    tag: "Team Performance",
                    label: "Best performing workers (last 6 months)",
                    prompt: "Which worker performed the best work in the last 6 months across all modules?",
                },
                {
                    tag: "Approvals & Cash",
                    label: "Pending ARFs, cheques & approvals",
                    prompt: "Summarize pending ARFs, cheques, and approvals",
                },
                {
                    tag: "Finance & POs",
                    label: "Tax invoices, POs & supply quotes",
                    prompt: "Show tax sales invoices, supply quotations, and procurement purchase orders",
                },
                {
                    tag: "Projects & HR",
                    label: "DPR site execution, HR & audit pulse",
                    prompt: "Summarize active project DPRs, HR payroll status, and recent audit activity",
                },
            ];
        }
        if (isCeoOrDirector) {
            return [
                {
                    tag: "Approvals & Cash",
                    label: "Pending ARFs, cheques & approvals",
                    prompt: "Summarize pending ARFs, cheques, and approvals",
                },
                {
                    tag: "Sales & Quotes",
                    label: "Latest quotations & top items",
                    prompt: "Show our latest quotations and top quoted items",
                },
                {
                    tag: "Finance & POs",
                    label: "Tax invoices & purchase orders",
                    prompt: "Show tax sales invoices and procurement purchase orders",
                },
                {
                    tag: "Quick Create",
                    label: `Add a new client in ${sampleCity}`,
                    prompt: `Propose a new client record for ${sampleCity}`,
                },
            ];
        }
        if (isSalesman && !isEstimationOrEngineer) {
            return [
                {
                    tag: "Sales Portal",
                    label: "My leads, site visits & calendar",
                    prompt: "Summarize my sales dashboard, recent site visits, and upcoming calendar meetings",
                },
                {
                    tag: "Quotations & Rates",
                    label: "My quotations & catalog prices",
                    prompt: "Show my quotation pipeline and check catalog item prices",
                },
                {
                    tag: "ARFs & Forms",
                    label: "My ARFs, returns, expenses & travel",
                    prompt: "Summarize my ARFs, pending expense receipt uploads, and vehicle travel forms",
                },
                {
                    tag: "Quick Create",
                    label: `Log a new sales lead in ${sampleCity}`,
                    prompt: `Create a new sales lead for a prospect in ${sampleCity}`,
                },
            ];
        }
        if (isEstimationOrEngineer) {
            return [
                {
                    tag: "BOQ Queue",
                    label: "BOQ leads waiting for quotation",
                    prompt: "Show BOQ leads awaiting quotation",
                },
                {
                    tag: "Past Rates",
                    label: "Search historical item prices",
                    prompt: "Search quotations and historical line-item prices",
                },
                {
                    tag: "Stock & Catalog",
                    label: "Check catalog & warehouse stock",
                    prompt: "Search product catalog and warehouse stock",
                },
                {
                    tag: "Expenses",
                    label: "My pending ARFs & expenses",
                    prompt: "Summarize my pending ARFs and expenses",
                },
            ];
        }
        if (isAccounts) {
            return [
                {
                    tag: "Payables",
                    label: "Pending ARFs & expense claims",
                    prompt: "Summarize pending ARFs and expense submissions",
                },
                {
                    tag: "Treasury",
                    label: "Cheque ledger & bank balances",
                    prompt: "Check cheque ledger and remaining treasury balances",
                },
                {
                    tag: "Receivables",
                    label: "Recent tax sales invoices",
                    prompt: "Show recent tax sales invoices",
                },
                {
                    tag: "Quick Create",
                    label: "Draft a new ARF advance",
                    prompt: "Propose a new ARF operational advance",
                },
            ];
        }
        if (isProcurement) {
            return [
                {
                    tag: "Purchasing",
                    label: "Requisitions & purchase orders",
                    prompt: "Show procurement requisitions and purchase orders",
                },
                {
                    tag: "Inventory",
                    label: "Low-stock warehouse alerts",
                    prompt: "Check warehouse low-stock inventory alerts",
                },
                {
                    tag: "Catalog",
                    label: "Search catalog items & codes",
                    prompt: "Search product catalog items and codes",
                },
                {
                    tag: "Expenses",
                    label: "My pending ARFs & expenses",
                    prompt: "Summarize my pending ARFs and expenses",
                },
            ];
        }
        return [
            {
                tag: "My Jobs",
                label: "Check my assigned work orders",
                prompt: "Check my assigned work orders",
            },
            {
                tag: "Tools & Stock",
                label: "Check warehouse tools & stock",
                prompt: "Check warehouse inventory and store tools",
            },
            {
                tag: "Expenses",
                label: "My pending ARFs & expenses",
                prompt: "Summarize my pending ARFs and expenses",
            },
            {
                tag: "Quick Create",
                label: "Request an ARF advance",
                prompt: "Propose a new ARF operational advance",
            },
        ];
    }, [countryProfile, isCeoOrDirector, isSalesman, isEstimationOrEngineer, isAccounts, isProcurement]);

    // Window & Layout State (Minimizable, Resizable, Dockable, Expandable!)
    const [isOpen, setIsOpen] = useState(false);
    const [windowMode, setWindowMode] = useState<ZenWindowMode>(() => {
        try {
            const saved = localStorage.getItem(MODE_STORAGE_KEY) as ZenWindowMode | null;
            if (saved === "compact" || saved === "docked" || saved === "expanded") return saved;
        } catch {
            // ignore
        }
        return "compact";
    });
    const [lastRestoredMode, setLastRestoredMode] = useState<"compact" | "docked">(() => {
        try {
            const saved = localStorage.getItem(MODE_STORAGE_KEY);
            if (saved === "docked") return "docked";
        } catch {
            // ignore
        }
        return "compact";
    });
    const [customWidth, setCustomWidth] = useState<number>(() => {
        try {
            const w = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
            if (w >= 380 && w <= 980) return w;
        } catch {
            // ignore
        }
        return 460;
    });
    const [isResizing, setIsResizing] = useState(false);
    const [hasUnreadWhileMinimized, setHasUnreadWhileMinimized] = useState(false);
    const [activeTab, setActiveTab] = useState<ZenDrawerTab>("chat");

    // Status & Quota
    const [status, setStatus] = useState<ZenAiStatusDto | null>(null);
    const [remainingQuota, setRemainingQuota] = useState<number | null>(null);
    const [usedQuota, setUsedQuota] = useState<number | null>(null);

    // Chat & Conversations State
    const [conversations, setConversations] = useState<ZenConversationSummaryDto[]>([]);
    const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
    const [activeConversationTitle, setActiveConversationTitle] = useState<string | null>(null);
    const [messages, setMessages] = useState<ZenMessageDto[]>([]);
    const [chatInput, setChatInput] = useState("");
    const [isSendingChat, setIsSendingChat] = useState(false);
    const [isLoadingConversation, setIsLoadingConversation] = useState(false);
    const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
    const [unconfiguredNotice, setUnconfiguredNotice] = useState<string | null>(null);
    const [processingProposalId, setProcessingProposalId] = useState<number | null>(null);
    const [listening, setListening] = useState(false);
    const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);

    // BOQ -> Quote State
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [sites, setSites] = useState<SiteDto[]>([]);
    const [customersLoaded, setCustomersLoaded] = useState(false);
    const [isLoadingCustomers, setIsLoadingCustomers] = useState(false);
    const [useCustomClientName, setUseCustomClientName] = useState(false);
    const [selectedCustomerId, setSelectedCustomerId] = useState<number | "">("");
    const [selectedSiteId, setSelectedSiteId] = useState<number | "">("");
    const [customCustomerName, setCustomCustomerName] = useState("");
    const [clientSearchQuery, setClientSearchQuery] = useState("");
    const [showClientDropdown, setShowClientDropdown] = useState(false);
    const [newClientPhone, setNewClientPhone] = useState("");
    const [newClientEmail, setNewClientEmail] = useState("");
    const [newClientAddress, setNewClientAddress] = useState("");
    const [isCreatingCompany, setIsCreatingCompany] = useState(false);
    const [quoteHeadline, setQuoteHeadline] = useState("");
    const [projectCode, setProjectCode] = useState("FPS");
    const [boqInputMode, setBoqInputMode] = useState<"file" | "text">("file");
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const [boqText, setBoqText] = useState("");
    const [isGeneratingBoq, setIsGeneratingBoq] = useState(false);
    const [boqError, setBoqError] = useState<{ message: string; isVisionKeyMissing?: boolean } | null>(null);
    const [boqResult, setBoqResult] = useState<BoqQuoteResultDto | null>(null);

    const historyDropdownRef = useRef<HTMLDivElement>(null);
    const clientDropdownRef = useRef<HTMLDivElement>(null);
    const clientSearchInputRef = useRef<HTMLInputElement>(null);
    const loadingCustomersRef = useRef(false);
    const chatEndRef = useRef<HTMLDivElement>(null);
    const composerRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const boqResultRef = useRef<HTMLDivElement>(null);
    const windowModeRef = useRef<ZenWindowMode>(windowMode);

    useEffect(() => {
        windowModeRef.current = windowMode;
        if (windowMode !== "minimized") {
            setHasUnreadWhileMinimized(false);
            try {
                localStorage.setItem(MODE_STORAGE_KEY, windowMode);
            } catch {
                // ignore
            }
        }
        if (windowMode === "compact" || windowMode === "docked") {
            setLastRestoredMode(windowMode);
        }
    }, [windowMode]);

    const readOnly = isImpersonationReadOnly();

    // Auto-grow chat textarea smoothly between 1 and 5 lines
    useEffect(() => {
        const el = composerRef.current;
        if (!el) return;
        el.style.height = "auto";
        const nextHeight = Math.min(Math.max(el.scrollHeight, 38), 132);
        el.style.height = `${nextHeight}px`;
    }, [chatInput, isOpen, windowMode, activeTab]);

    // Interactive mouse drag-to-resize on desktop
    useEffect(() => {
        if (!isResizing) return;
        const onMouseMove = (e: MouseEvent) => {
            const margin = windowMode === "compact" ? 16 : 0;
            const newW = Math.min(980, Math.max(380, window.innerWidth - e.clientX - margin));
            setCustomWidth(newW);
        };
        const onMouseUp = () => {
            setIsResizing(false);
            try {
                localStorage.setItem(WIDTH_STORAGE_KEY, String(customWidth));
            } catch {
                // ignore
            }
        };
        document.body.style.userSelect = "none";
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
        return () => {
            document.body.style.userSelect = "";
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
        };
    }, [isResizing, customWidth, windowMode]);

    // Global custom event & Escape listeners (Ctrl+J is dispatched as fzp:open-zen-ai)
    useEffect(() => {
        (window as any).__fzpZenReady = true;
        const pending = (window as any).__fzpPendingZenOpen as OpenZenAiEventDetail | undefined;
        if (pending) {
            delete (window as any).__fzpPendingZenOpen;
            if (pending.tab === "boq" || pending.tab === "chat") {
                setActiveTab(pending.tab);
            }
            if (windowModeRef.current === "minimized") {
                setWindowMode(lastRestoredMode);
            }
            setIsOpen(true);
        }

        const handleOpenEvent = (event: Event) => {
            const custom = event as CustomEvent<OpenZenAiEventDetail | undefined>;
            const detail = custom.detail;
            if (detail?.tab === "boq" || detail?.tab === "chat") {
                setActiveTab(detail.tab);
                if (windowModeRef.current === "minimized") {
                    setWindowMode(lastRestoredMode);
                }
                setIsOpen(true);
            } else if (detail?.open) {
                if (windowModeRef.current === "minimized") {
                    setWindowMode(lastRestoredMode);
                }
                setIsOpen(true);
            } else {
                setIsOpen((prev) => {
                    if (!prev) {
                        if (windowModeRef.current === "minimized") {
                            setWindowMode(lastRestoredMode);
                        }
                        return true;
                    }
                    if (windowModeRef.current === "minimized") {
                        setWindowMode(lastRestoredMode);
                        return true;
                    }
                    return false;
                });
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen && windowModeRef.current !== "minimized") {
                if (showHistoryDropdown) {
                    e.preventDefault();
                    setShowHistoryDropdown(false);
                } else if (windowModeRef.current === "expanded") {
                    e.preventDefault();
                    setWindowMode(lastRestoredMode);
                }
            }
        };

        window.addEventListener("fzp:open-zen-ai", handleOpenEvent);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            (window as any).__fzpZenReady = false;
            window.removeEventListener("fzp:open-zen-ai", handleOpenEvent);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen, showHistoryDropdown, lastRestoredMode]);

    // Close history dropdown on outside click
    useEffect(() => {
        if (!showHistoryDropdown) return;
        const onMouseDown = (e: MouseEvent) => {
            if (historyDropdownRef.current && !historyDropdownRef.current.contains(e.target as Node)) {
                setShowHistoryDropdown(false);
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [showHistoryDropdown]);

    // Close searchable client dropdown on outside click & auto-focus search input when opened
    useEffect(() => {
        if (!showClientDropdown) return;
        const focusTimer = setTimeout(() => clientSearchInputRef.current?.focus(), 40);
        const onMouseDown = (e: MouseEvent) => {
            if (clientDropdownRef.current && !clientDropdownRef.current.contains(e.target as Node)) {
                setShowClientDropdown(false);
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => {
            clearTimeout(focusTimer);
            document.removeEventListener("mousedown", onMouseDown);
        };
    }, [showClientDropdown]);

    const selectedCustomerObj = useMemo(
        () => (selectedCustomerId !== "" ? customers.find((c) => c.id === Number(selectedCustomerId)) || null : null),
        [customers, selectedCustomerId]
    );

    const searchedCustomers = useMemo(() => {
        const q = clientSearchQuery.trim().toLowerCase();
        if (!q) return customers;
        return customers.filter(
            (c) =>
                (c.name && c.name.toLowerCase().includes(q)) ||
                (c.email && c.email.toLowerCase().includes(q)) ||
                (c.phone && c.phone.toLowerCase().includes(q)) ||
                (c.address && c.address.toLowerCase().includes(q))
        );
    }, [customers, clientSearchQuery]);

    const hasExactClientMatch = useMemo(() => {
        const q = clientSearchQuery.trim().toLowerCase();
        if (!q) return true;
        return customers.some((c) => (c.name || "").trim().toLowerCase() === q);
    }, [customers, clientSearchQuery]);

    const handleCreateCompanyInline = async (nameOverride?: string) => {
        if (readOnly || isCreatingCompany) return;
        const cleanName = (nameOverride ?? customCustomerName).trim();
        if (!cleanName) {
            toast.error("Please enter a company name.");
            return;
        }

        setIsCreatingCompany(true);
        try {
            const created = await customerService.create({
                name: cleanName,
                email: nameOverride ? "" : newClientEmail.trim(),
                phone: nameOverride ? "" : newClientPhone.trim(),
                address: nameOverride ? "" : newClientAddress.trim(),
                isProspect: true,
            });
            const newDto: CustomerDto = {
                id: created.id,
                name: cleanName,
                email: nameOverride ? "" : newClientEmail.trim(),
                phone: nameOverride ? "" : newClientPhone.trim(),
                address: nameOverride ? "" : newClientAddress.trim(),
                isProspect: true,
            };
            setCustomers((prev) =>
                [...prev.filter((c) => c.id !== newDto.id), newDto].sort((a, b) =>
                    (a.name || "").localeCompare(b.name || "")
                )
            );
            setSelectedCustomerId(newDto.id);
            setSelectedSiteId("");
            setUseCustomClientName(false);
            setShowClientDropdown(false);
            setClientSearchQuery("");
            setCustomCustomerName("");
            setNewClientPhone("");
            setNewClientEmail("");
            setNewClientAddress("");
            toast.success(`Company "${cleanName}" created & selected`);
        } catch (err: any) {
            toast.error(extractErrorMessage(err, "Could not create company."));
        } finally {
            setIsCreatingCompany(false);
        }
    };

    const refreshStatusAndHistory = useCallback(async () => {
        try {
            const [statusData, convData] = await Promise.all([
                zenAiService.getStatus().catch(() => null),
                zenAiService.listConversations().catch(() => null),
            ]);
            if (statusData) {
                setStatus(statusData);
                setRemainingQuota(
                    statusData.effectiveRemainingThisMonth !== undefined
                        ? statusData.effectiveRemainingThisMonth
                        : statusData.remainingThisMonth
                );
                setUsedQuota(statusData.usedThisMonth);
            }
            if (Array.isArray(convData)) {
                setConversations(convData);
            }
        } catch {
            // Non-blocking background sync
        }
    }, []);

    useEffect(() => {
        const onGovUpdated = () => {
            refreshStatusAndHistory();
        };
        window.addEventListener("fzp:ai-governance-updated", onGovUpdated);
        return () => window.removeEventListener("fzp:ai-governance-updated", onGovUpdated);
    }, [refreshStatusAndHistory]);

    useEffect(() => {
        if (!isOpen || windowMode === "minimized") return;
        if (!canUseBoqToQuote && activeTab === "boq") {
            setActiveTab("chat");
        }
        refreshStatusAndHistory();
        if (activeTab === "chat") {
            const timer = setTimeout(() => composerRef.current?.focus(), 60);
            return () => clearTimeout(timer);
        }
    }, [isOpen, windowMode, activeTab, canUseBoqToQuote, refreshStatusAndHistory]);

    // Lazy-load customers & sites when BOQ tab is opened
    useEffect(() => {
        if (!isOpen || activeTab !== "boq" || customersLoaded || loadingCustomersRef.current) return;
        let cancelled = false;
        loadingCustomersRef.current = true;
        setIsLoadingCustomers(true);

        Promise.all([
            customerService.getAll().catch(() => [] as CustomerDto[]),
            siteService.getAll().catch(() => [] as SiteDto[]),
        ])
            .then(([custList, siteList]) => {
                if (cancelled) return;
                const safeCusts = Array.isArray(custList) ? custList : [];
                const sorted = [...safeCusts].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
                setCustomers(sorted);
                setSites(Array.isArray(siteList) ? siteList : []);
                setCustomersLoaded(true);
            })
            .finally(() => {
                loadingCustomersRef.current = false;
                if (!cancelled) setIsLoadingCustomers(false);
            });

        return () => {
            cancelled = true;
            loadingCustomersRef.current = false;
        };
    }, [isOpen, activeTab, customersLoaded]);

    useEffect(() => {
        if (isOpen && windowMode !== "minimized" && activeTab === "chat") {
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, isSendingChat, unconfiguredNotice, isOpen, windowMode, activeTab]);

    const filteredSites = useMemo(() => {
        if (useCustomClientName || !selectedCustomerId) return [];
        return sites.filter((s) => s.customerId === Number(selectedCustomerId));
    }, [sites, selectedCustomerId, useCustomClientName]);

    const isVisionFileSelected = useMemo(() => {
        if (!selectedFile) return false;
        return /\.(pdf|png|jpe?g|webp)$/i.test(selectedFile.name);
    }, [selectedFile]);

    const handleStartNewChat = () => {
        setActiveConversationId(null);
        setActiveConversationTitle(null);
        setMessages([]);
        setUnconfiguredNotice(null);
        setShowHistoryDropdown(false);
        if (activeTab !== "chat") setActiveTab("chat");
        setTimeout(() => composerRef.current?.focus(), 30);
    };

    const handleSelectConversation = async (conv: ZenConversationSummaryDto) => {
        setShowHistoryDropdown(false);
        setUnconfiguredNotice(null);
        if (activeTab !== "chat") setActiveTab("chat");
        setIsLoadingConversation(true);
        try {
            const detail = await zenAiService.getConversation(conv.id);
            setActiveConversationId(detail.id);
            setActiveConversationTitle(detail.title);
            setMessages(Array.isArray(detail.messages) ? detail.messages : []);
        } catch (err: any) {
            toast.error(extractErrorMessage(err, "Failed to load conversation"));
        } finally {
            setIsLoadingConversation(false);
        }
    };

    const handleDeleteConversation = async (e: React.MouseEvent, id: number) => {
        e.stopPropagation();
        try {
            await zenAiService.deleteConversation(id);
            setConversations((prev) => prev.filter((c) => c.id !== id));
            if (activeConversationId === id) {
                setActiveConversationId(null);
                setActiveConversationTitle(null);
                setMessages([]);
            }
            toast.success("Conversation deleted");
        } catch (err: any) {
            toast.error(extractErrorMessage(err, "Failed to delete conversation"));
        }
    };

    const handleSendChat = async (overrideMessage?: string) => {
        const text = (overrideMessage !== undefined ? overrideMessage : chatInput).trim();
        if (!text || isSendingChat) return;

        if (overrideMessage === undefined) {
            setChatInput("");
        }
        setUnconfiguredNotice(null);

        const optimisticUserMsg: ZenMessageDto = {
            id: -Date.now(),
            role: "user",
            content: text,
            createdAt: new Date().toISOString(),
        };

        setMessages((prev) => [...prev, optimisticUserMsg]);
        setIsSendingChat(true);

        try {
            const res = await zenAiService.chat({
                conversationId: activeConversationId,
                message: text,
                currentPath: typeof window !== "undefined" ? window.location.pathname : undefined,
            });

            setActiveConversationId(res.conversationId);
            setActiveConversationTitle(res.conversationTitle);
            setUsedQuota(res.usedThisMonth);
            setRemainingQuota(res.remainingThisMonth);
            setMessages((prev) => [...prev, res.message]);
            if (windowModeRef.current === "minimized") {
                setHasUnreadWhileMinimized(true);
            }

            zenAiService
                .listConversations()
                .then((list) => {
                    if (Array.isArray(list)) setConversations(list);
                })
                .catch(() => undefined);
        } catch (err: any) {
            const httpStatus = err?.response?.status;
            const errCode = err?.response?.data?.code;
            if (httpStatus === 503 || errCode === "ai_not_configured") {
                setUnconfiguredNotice(
                    extractErrorMessage(
                        err,
                        "Zen AI conversational AI requires an LLM API key (AI__ApiKey) to be configured for this server."
                    )
                );
            } else {
                toast.error(extractErrorMessage(err, "Zen AI could not complete your request."));
            }
        } finally {
            setIsSendingChat(false);
        }
    };

    const toggleVoiceInput = () => {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRec) {
            toast.error("Voice dictation is supported in Chrome, Edge, and Safari.");
            return;
        }
        if (listening) {
            setListening(false);
            return;
        }
        const rec = new SpeechRec();
        rec.lang = "en-US";
        rec.interimResults = false;
        rec.onstart = () => setListening(true);
        rec.onend = () => setListening(false);
        rec.onerror = () => setListening(false);
        rec.onresult = (e: any) => {
            const transcript = e.results?.[0]?.[0]?.transcript || "";
            if (transcript) {
                setChatInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
                composerRef.current?.focus();
            }
        };
        rec.start();
    };

    const handleCopyMessage = (msgId: number, content?: string) => {
        const plain = stripMarkdownForClipboard(content);
        if (!plain) return;
        navigator.clipboard
            .writeText(plain)
            .then(() => {
                setCopiedMsgId(msgId);
                setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1800);
            })
            .catch(() => undefined);
    };

    const updateProposalInMessages = (
        actionId: number,
        updater: (prev: ZenActionProposalDto) => ZenActionProposalDto
    ) => {
        setMessages((prev) =>
            prev.map((m) => {
                if (m.proposal && m.proposal.id === actionId) {
                    return { ...m, proposal: updater(m.proposal) };
                }
                return m;
            })
        );
    };

    const handleConfirmProposal = async (proposal: ZenActionProposalDto) => {
        if (readOnly || processingProposalId !== null) return;
        setProcessingProposalId(proposal.id);
        try {
            const confirmed = await zenAiService.confirmAction(proposal.id);
            updateProposalInMessages(proposal.id, (prev) => ({
                ...prev,
                ...confirmed,
                status: confirmed.status || "Confirmed",
            }));
            if (proposal.actionType === "CREATE_CUSTOMER") {
                setCustomersLoaded(false);
            }
            if (proposal.actionType === "UPDATE_AI_QUOTA") {
                window.dispatchEvent(new CustomEvent("fzp:ai-governance-updated"));
                refreshStatusAndHistory();
            }
            toast.success("Action confirmed & executed");
        } catch (err: any) {
            toast.error(extractErrorMessage(err, "Failed to execute action"));
        } finally {
            setProcessingProposalId(null);
        }
    };

    const handleCancelProposal = async (proposal: ZenActionProposalDto) => {
        if (readOnly || processingProposalId !== null) return;
        setProcessingProposalId(proposal.id);
        try {
            const res = await zenAiService.cancelAction(proposal.id);
            updateProposalInMessages(proposal.id, (prev) => ({
                ...prev,
                status: res.status || "Cancelled",
            }));
            toast.success("Action cancelled");
        } catch (err: any) {
            toast.error(extractErrorMessage(err, "Failed to cancel action"));
        } finally {
            setProcessingProposalId(null);
        }
    };

    const handleNavigateInternal = useCallback(
        (path: string) => {
            // Auto-minimize instead of closing completely so the user keeps their Zen AI context handy!
            setWindowMode("minimized");
            navigate(path);
        },
        [navigate]
    );

    const markdownComponents = useMemo<Components>(
        () => ({
            p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
            strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
            ul: ({ children }) => <ul className="list-disc pl-4 mb-2 space-y-1">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal pl-4 mb-2 space-y-1">{children}</ol>,
            li: ({ children }) => <li className="leading-relaxed">{children}</li>,
            h1: ({ children }) => <h3 className="text-sm font-bold text-slate-900 mt-2 mb-1">{children}</h3>,
            h2: ({ children }) => (
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800 mt-2 mb-1">{children}</h4>
            ),
            h3: ({ children }) => <h5 className="text-xs font-semibold text-slate-900 mt-1.5 mb-1">{children}</h5>,
            h4: ({ children }) => <h6 className="text-xs font-semibold text-slate-900 mt-1.5 mb-0.5">{children}</h6>,
            h5: ({ children }) => <h6 className="text-xs font-semibold text-slate-900 mt-1 mb-0.5">{children}</h6>,
            h6: ({ children }) => <h6 className="text-xs font-semibold text-slate-800 mt-1 mb-0.5">{children}</h6>,
            hr: () => <div className="my-2 border-t border-slate-100" />,
            table: ({ children }) => (
                <div className="overflow-x-auto my-2 rounded-xl border border-slate-200 bg-white shadow-2xs">
                    <table className="w-full text-left border-collapse text-xs">{children}</table>
                </div>
            ),
            thead: ({ children }) => (
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    {children}
                </thead>
            ),
            th: ({ children }) => <th className="px-3 py-2 font-bold whitespace-nowrap">{children}</th>,
            td: ({ children }) => (
                <td className="px-3 py-2 border-t border-slate-100 tabular-nums align-top text-slate-800">
                    {children}
                </td>
            ),
            code: ({ className, children }) => {
                const isBlock = Boolean(className);
                if (isBlock) {
                    return (
                        <pre className="my-2 p-3 rounded-xl bg-slate-900 text-slate-50 font-mono text-[11px] overflow-x-auto">
                            <code>{children}</code>
                        </pre>
                    );
                }
                return (
                    <code className="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-900">
                        {children}
                    </code>
                );
            },
            a: ({ href, children }) => {
                if (href && href.startsWith("/")) {
                    return (
                        <a
                            href={href}
                            onClick={(e) => {
                                e.preventDefault();
                                handleNavigateInternal(href);
                            }}
                            className="font-semibold text-[#1E3A8A] hover:underline inline-flex items-center gap-0.5"
                        >
                            <span>{children}</span>
                            <ArrowUpRight className="h-3 w-3 shrink-0" />
                        </a>
                    );
                }
                return (
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#1E3A8A] hover:underline"
                    >
                        {children}
                    </a>
                );
            },
        }),
        [handleNavigateInternal]
    );

    const handleFilePicked = (file: File | null) => {
        setBoqError(null);
        setSelectedFile(file);
    };

    const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragOver(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) {
            handleFilePicked(dropped);
        }
    };

    const handleGenerateBoqQuote = async () => {
        if (isGeneratingBoq || readOnly) return;

        if (boqInputMode === "file" && !selectedFile) {
            toast.error("Please select an Excel (.xlsx), CSV, PDF, or BOQ image file.");
            return;
        }
        if (boqInputMode === "text" && !boqText.trim()) {
            toast.error("Please paste at least one BOQ line item.");
            return;
        }

        setBoqError(null);
        setIsGeneratingBoq(true);

        const resolvedCustomerId =
            !useCustomClientName && selectedCustomerId !== "" ? Number(selectedCustomerId) : undefined;
        const resolvedCustomerName = useCustomClientName
            ? customCustomerName.trim() || undefined
            : resolvedCustomerId
            ? customers.find((c) => c.id === resolvedCustomerId)?.name
            : undefined;
        const resolvedSiteId =
            !useCustomClientName && selectedSiteId !== "" ? Number(selectedSiteId) : undefined;

        const options = {
            customerId: resolvedCustomerId,
            customerName: resolvedCustomerName,
            siteId: resolvedSiteId,
            quoteHeadline: quoteHeadline.trim() || undefined,
            projectCode: projectCode.trim() || "FPS",
        };

        try {
            const result =
                boqInputMode === "file" && selectedFile
                    ? await zenAiService.boqToQuoteFile(selectedFile, options)
                    : await zenAiService.boqTextToQuote({
                          ...options,
                          boqText: boqText.trim(),
                      });

            setBoqResult(result);
            if (useCustomClientName && customCustomerName.trim()) {
                setCustomersLoaded(false);
            }
            if (windowModeRef.current === "minimized") {
                setHasUnreadWhileMinimized(true);
            }
            toast.success(`Draft quotation ${result.quoteNumber} generated`);
            setTimeout(() => {
                boqResultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }, 80);
        } catch (err: any) {
            const httpStatus = err?.response?.status;
            const errCode = err?.response?.data?.code;
            const isVision503 =
                (httpStatus === 503 || errCode === "ai_not_configured") &&
                boqInputMode === "file" &&
                isVisionFileSelected;
            setBoqError({
                message: extractErrorMessage(err, "Failed to generate draft quotation from BOQ."),
                isVisionKeyMissing: isVision503,
            });
        } finally {
            setIsGeneratingBoq(false);
        }
    };

    if (!isOpen) return null;

    const isBusy = isSendingChat || isGeneratingBoq;

    // ═══════════════════════════════════════════════════════════════════════════
    // MODE 1: MINIMIZED FLOATING PILL (Zero screen obstruction, keeps live tasks alive!)
    // ═══════════════════════════════════════════════════════════════════════════
    if (windowMode === "minimized") {
        return (
            <div className="fixed bottom-4 right-4 z-[95] flex items-center gap-1.5 rounded-full bg-[#1E3A8A] text-white pl-3.5 pr-2 py-2 shadow-2xl border border-blue-400/30 animate-in fade-in slide-in-from-bottom-2">
                <button
                    type="button"
                    onClick={() => setWindowMode(lastRestoredMode)}
                    className="flex items-center gap-2 text-left pr-1"
                    title="Restore Zen AI window"
                >
                    {isBusy ? (
                        <Loader2 className="h-4 w-4 text-orange-300 animate-spin shrink-0" />
                    ) : (
                        <Sparkles className="h-4 w-4 text-orange-300 shrink-0" />
                    )}
                    <span className="text-xs font-extrabold tracking-tight">Zen AI</span>
                    <span className="text-[11px] text-blue-100 font-medium hidden sm:inline">
                        {isBusy
                            ? "· Working..."
                            : hasUnreadWhileMinimized
                            ? "· Reply ready!"
                            : messages.length > 0
                            ? `· ${messages.length} msgs`
                            : "· Click to open"}
                    </span>
                    {hasUnreadWhileMinimized && (
                        <span className="h-2 w-2 rounded-full bg-orange-400 animate-pulse" />
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setWindowMode("expanded")}
                    className="p-1.5 rounded-full hover:bg-white/15 text-blue-100 hover:text-white transition-colors"
                    title="Expand to full workspace view"
                    aria-label="Expand Zen AI"
                >
                    <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="p-1.5 rounded-full hover:bg-white/15 text-blue-100 hover:text-white transition-colors"
                    title="Close Zen AI"
                    aria-label="Close Zen AI"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    }

    const canSubmitBoq =
        !isGeneratingBoq &&
        !readOnly &&
        ((boqInputMode === "file" && Boolean(selectedFile)) ||
            (boqInputMode === "text" && Boolean(boqText.trim())));

    const isExpanded = windowMode === "expanded";
    const isDocked = windowMode === "docked";

    const toggleExpandMode = () => {
        if (isExpanded) {
            setWindowMode(lastRestoredMode);
        } else {
            setWindowMode("expanded");
        }
    };

    const toggleDockMode = () => {
        if (isDocked) {
            setWindowMode("compact");
        } else {
            setWindowMode("docked");
        }
    };

    // Dynamic outer container:
    // - Expanded: subtle backdrop centering a spacious 2-column studio
    // - Compact / Docked: pointer-events-none wrapper (NO blocking backdrop!) so the user can freely work in the ERP right beside Zen AI!
    const wrapperClasses = isExpanded
        ? "fixed inset-0 z-[95] bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5"
        : "fixed inset-0 z-[95] pointer-events-none flex justify-end items-end";

    const panelClasses = isExpanded
        ? "pointer-events-auto relative w-full max-w-[1160px] h-[92vh] sm:h-[86vh] max-h-[900px] bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-hidden transition-all duration-200"
        : isDocked
        ? "pointer-events-auto relative w-full sm:w-auto h-full bg-white text-slate-900 border-l border-slate-300 shadow-2xl flex flex-col overflow-hidden"
        : "pointer-events-auto relative w-[calc(100vw-1rem)] sm:w-auto h-[min(650px,calc(100dvh-4.5rem))] m-2 sm:m-4 bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-[0_20px_50px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden";

    const panelInlineStyle: React.CSSProperties | undefined =
        !isExpanded && typeof window !== "undefined" && window.innerWidth >= 640
            ? { width: `${isDocked ? Math.max(customWidth, 480) : customWidth}px`, maxWidth: "calc(100vw - 1.5rem)" }
            : undefined;

    return (
        <div
            className={wrapperClasses}
            onMouseDown={(e) => {
                if (isExpanded && e.target === e.currentTarget) {
                    setWindowMode(lastRestoredMode);
                }
            }}
            role="dialog"
            aria-modal={isExpanded}
            aria-label="Zen AI Assistant"
        >
            <aside className={panelClasses} style={panelInlineStyle}>
                {/* Desktop Left-Edge Drag-to-Resize Handle (Compact & Docked modes) */}
                {!isExpanded && (
                    <div
                        onMouseDown={(e) => {
                            e.preventDefault();
                            setIsResizing(true);
                        }}
                        title="Drag edge to resize Zen AI width"
                        className="hidden sm:flex absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize z-40 items-center justify-center group hover:bg-blue-500/10 transition-colors"
                    >
                        <div className="h-10 w-0.5 rounded-full bg-transparent group-hover:bg-[#1E3A8A]/40 transition-colors" />
                    </div>
                )}

                {/* ── FRIENDLY, CLEAN HEADER WITH FULL WINDOW CONTROLS ── */}
                <div
                    onDoubleClick={toggleExpandMode}
                    className="bg-gradient-to-r from-[#1E3A8A] to-[#1D4ED8] text-white px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 select-none"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                            <Sparkles className="h-4 w-4 text-orange-300" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="text-sm font-extrabold tracking-tight">Zen AI</span>
                                <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold ${
                                        status && !status.configured
                                            ? "bg-amber-400/20 border-amber-300/30 text-amber-100"
                                            : "bg-emerald-400/20 border-emerald-300/30 text-emerald-100"
                                    }`}
                                >
                                    <span
                                        className={`h-1.5 w-1.5 rounded-full ${
                                            status && !status.configured ? "bg-amber-300" : "bg-emerald-300"
                                        }`}
                                    />
                                    <span>{status && !status.configured ? "BOQ Ready" : "Live"}</span>
                                </span>
                            </div>
                            <p
                                className="text-[11px] text-blue-100 truncate"
                                title={
                                    usedQuota !== null && remainingQuota !== null
                                        ? `${usedQuota.toLocaleString()} used this month · ${remainingQuota.toLocaleString()} turns left`
                                        : undefined
                                }
                            >
                                {activeConversationTitle || user?.companyName || "Workspace"}
                                {remainingQuota !== null ? ` · ${remainingQuota.toLocaleString()} left` : ""}
                            </p>
                        </div>
                    </div>

                    {/* Window & Conversation Toolbar */}
                    <div className="flex items-center gap-1 shrink-0">
                        {/* New Chat */}
                        <button
                            type="button"
                            onClick={handleStartNewChat}
                            className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                            title="Start a fresh chat"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">New</span>
                        </button>

                        {/* Recent Chats Popover */}
                        <div className="relative" ref={historyDropdownRef}>
                            <button
                                type="button"
                                onClick={() => setShowHistoryDropdown((p) => !p)}
                                className={`h-7 w-7 rounded-lg inline-flex items-center justify-center transition-colors ${
                                    showHistoryDropdown ? "bg-white text-[#1E3A8A]" : "bg-white/10 hover:bg-white/20 text-white"
                                }`}
                                title="Recent conversations"
                                aria-label="Recent conversations"
                            >
                                <History className="h-3.5 w-3.5" />
                            </button>

                            {showHistoryDropdown && (
                                <div className="absolute right-0 top-full mt-2 w-76 max-w-[calc(100vw-2rem)] bg-white text-slate-900 border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                                    <div className="px-3 py-2 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-slate-700">Recent Chats</span>
                                        <span className="text-[10px] font-semibold text-slate-400">
                                            {conversations.length} saved
                                        </span>
                                    </div>
                                    <div className="max-h-64 overflow-y-auto p-1.5 space-y-1 custom-scrollbar">
                                        {conversations.length === 0 ? (
                                            <div className="py-6 px-3 text-center text-xs text-slate-500">
                                                No saved chats yet. Ask anything below!
                                            </div>
                                        ) : (
                                            conversations.map((conv) => {
                                                const isCurrent = conv.id === activeConversationId;
                                                return (
                                                    <div
                                                        key={conv.id}
                                                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                                                            isCurrent
                                                                ? "bg-blue-50 font-semibold text-[#1E3A8A]"
                                                                : "hover:bg-slate-50 text-slate-800"
                                                        }`}
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSelectConversation(conv)}
                                                            className="flex-1 min-w-0 text-left"
                                                        >
                                                            <div className="truncate">{conv.title}</div>
                                                            <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                                                                {conv.messageCount} msgs ·{" "}
                                                                {new Date(conv.updatedAt).toLocaleDateString()}
                                                            </div>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => handleDeleteConversation(e, conv.id)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                                                            title="Delete chat"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="h-4 w-px bg-white/20 mx-0.5" />

                        {/* Minimize to Corner Pill */}
                        <button
                            type="button"
                            onClick={() => setWindowMode("minimized")}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title="Minimize to bottom-right pill"
                            aria-label="Minimize Zen AI"
                        >
                            <Minus className="h-4 w-4" />
                        </button>

                        {/* Dock / Float Toggle (Desktop) */}
                        {!isExpanded && (
                            <button
                                type="button"
                                onClick={toggleDockMode}
                                className={`hidden sm:inline-flex h-7 w-7 rounded-lg items-center justify-center transition-colors ${
                                    isDocked
                                        ? "bg-white/25 text-white"
                                        : "hover:bg-white/20 text-white/85 hover:text-white"
                                }`}
                                title={isDocked ? "Switch to floating window" : "Dock to right side of screen"}
                                aria-label="Toggle dock mode"
                            >
                                <PanelRight className="h-3.5 w-3.5" />
                            </button>
                        )}

                        {/* Expand / Restore Full Studio */}
                        <button
                            type="button"
                            onClick={toggleExpandMode}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title={isExpanded ? "Restore compact size" : "Expand to wide workspace view"}
                            aria-label={isExpanded ? "Restore compact size" : "Expand Zen AI"}
                        >
                            {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                        </button>

                        {/* Close */}
                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title="Close Zen AI"
                            aria-label="Close Zen AI"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* ── CLEAN SEGMENTED PILL SWITCHER ── */}
                {canUseBoqToQuote && (
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                        <div className="inline-flex p-0.5 rounded-xl bg-slate-200/75 w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={() => setActiveTab("chat")}
                                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    activeTab === "chat"
                                        ? "bg-white text-[#1E3A8A] shadow-2xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span>Chat &amp; Actions</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("boq")}
                                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    activeTab === "boq"
                                        ? "bg-white text-[#1E3A8A] shadow-2xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                <span>BOQ → Quote</span>
                            </button>
                        </div>

                        <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <ShieldCheck className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            <span>{friendlyRoleLabel}</span>
                        </span>
                    </div>
                )}

                {/* ═══════════════════════════════════════════════════════════════════════
                    TAB 1: CONVERSATIONAL CHAT & 1-CLICK ACTIONS
                   ═══════════════════════════════════════════════════════════════════════ */}
                {activeTab === "chat" ? (
                    <div className="flex-1 flex flex-col min-h-0 bg-slate-50/40">
                        {/* Message Stream / Friendly Welcome */}
                        <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-3.5 custom-scrollbar">
                            {isLoadingConversation ? (
                                <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
                                    <Loader2 className="h-5 w-5 animate-spin text-[#1E3A8A]" />
                                    <span className="text-xs font-medium">Loading your chat...</span>
                                </div>
                            ) : messages.length === 0 && !isSendingChat && !unconfiguredNotice ? (
                                <div className={`space-y-4 ${isExpanded ? "max-w-3xl mx-auto pt-4" : "pt-1"}`}>
                                    {/* Warm, Simple Greeting */}
                                    <div className="space-y-1">
                                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#1E3A8A]">
                                            <ShieldCheck className="h-3 w-3 shrink-0" />
                                            <span>{friendlyRoleLabel}</span>
                                        </div>
                                        <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight pt-1">
                                            Hi {firstName}, how can I help you right now?
                                        </h2>
                                        <p className="text-xs text-slate-600 leading-relaxed">
                                            Ask in plain words or tap a shortcut below — you can keep browsing your ERP
                                            pages, minimize this window anytime, or expand it for wide tables.
                                        </p>
                                    </div>

                                    {/* Friendly 1-Tap Suggestion Cards (2-col grid in Expanded / Wide view) */}
                                    <div
                                        className={`grid gap-2 ${
                                            isExpanded || customWidth >= 560 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                                        }`}
                                    >
                                        {starterCards.map((item) => (
                                            <button
                                                key={item.prompt}
                                                type="button"
                                                onClick={() => handleSendChat(item.prompt)}
                                                className="group text-left p-3 rounded-xl bg-white hover:bg-blue-50/50 border border-slate-200 hover:border-blue-300 shadow-2xs flex items-center justify-between gap-2.5 transition-all"
                                            >
                                                <div className="min-w-0">
                                                    <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#1E3A8A]/80 mb-0.5">
                                                        {item.tag}
                                                    </span>
                                                    <div className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug">
                                                        {item.label}
                                                    </div>
                                                </div>
                                                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-[#1E3A8A] group-hover:translate-x-0.5 shrink-0 transition-all" />
                                            </button>
                                        ))}
                                    </div>

                                    {/* Optional BOQ Shortcut */}
                                    {canUseBoqToQuote && (
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("boq")}
                                            className="w-full text-left p-3 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50/60 hover:from-blue-100/70 hover:to-indigo-100/60 border border-blue-200 flex items-center justify-between gap-3 transition-colors group"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="h-9 w-9 rounded-xl bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                                                    <FileSpreadsheet className="h-4 w-4 text-white" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="text-xs sm:text-[13px] font-bold text-slate-900">
                                                        Turn a BOQ File or Image into a Draft Quotation
                                                    </div>
                                                    <div className="text-[11px] text-slate-600 truncate">
                                                        Drop Excel, CSV, PDF, or photo — auto-priced from your past quotes &amp; catalog.
                                                    </div>
                                                </div>
                                            </div>
                                            <ArrowRight className="h-4 w-4 text-[#1E3A8A] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div className={isExpanded ? "max-w-4xl mx-auto space-y-3.5" : "space-y-3.5"}>
                                    {messages.map((msg) => {
                                        if (msg.role === "user") {
                                            return (
                                                <div key={msg.id} className="flex justify-end">
                                                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#1E3A8A] text-white px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words shadow-2xs">
                                                        {msg.content}
                                                    </div>
                                                </div>
                                            );
                                        }

                                        const proposal = msg.proposal;
                                        const payloadEntries = proposal
                                            ? renderProposalPayloadEntries(proposal.payload)
                                            : [];

                                        return (
                                            <div
                                                key={msg.id}
                                                className="rounded-2xl rounded-bl-sm bg-white border border-slate-200 p-3.5 text-xs sm:text-[13px] text-slate-900 space-y-2.5 shadow-2xs"
                                            >
                                                {/* Assistant Header + Copy + Timestamp */}
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5">
                                                        <Sparkles className="h-3.5 w-3.5 text-orange-500" />
                                                        <span className="text-[11px] font-extrabold text-slate-900">
                                                            Zen AI
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        {msg.content && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleCopyMessage(
                                                                        msg.id,
                                                                        sanitizeAssistantContent(msg.content)
                                                                    )
                                                                }
                                                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-slate-700 transition-colors"
                                                                title="Copy reply"
                                                            >
                                                                {copiedMsgId === msg.id ? (
                                                                    <>
                                                                        <Check className="h-3 w-3 text-emerald-600" />
                                                                        <span className="text-emerald-600">Copied</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Copy className="h-3 w-3" />
                                                                        <span>Copy</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        )}
                                                        {msg.createdAt && (
                                                            <span className="text-[10px] text-slate-400 tabular-nums">
                                                                {new Date(msg.createdAt).toLocaleTimeString([], {
                                                                    hour: "2-digit",
                                                                    minute: "2-digit",
                                                                })}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Markdown Content (Strictly clean human reply — zero internal tool trace pills!) */}
                                                {msg.content && (
                                                    <div className="text-xs sm:text-[13px] text-slate-800">
                                                        <ReactMarkdown components={markdownComponents}>
                                                            {sanitizeAssistantContent(msg.content)}
                                                        </ReactMarkdown>
                                                    </div>
                                                )}

                                                {/* Human-in-the-Loop Action Proposal Card */}
                                                {proposal && (
                                                    <div className="mt-2 rounded-xl bg-blue-50/60 border border-blue-200 p-3 space-y-2.5">
                                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A8A]">
                                                                <ShieldCheck className="h-3.5 w-3.5" />
                                                                <span>
                                                                    {proposal.status === "Pending"
                                                                        ? "Ready to Confirm"
                                                                        : proposal.status === "Confirmed"
                                                                        ? "Completed"
                                                                        : proposal.status === "Cancelled"
                                                                        ? "Cancelled"
                                                                        : "Failed"}
                                                                </span>
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-[10px] font-bold text-[#1E3A8A]">
                                                                {formatActionLabel(proposal.actionType)}
                                                            </span>
                                                        </div>

                                                        <p className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug">
                                                            {proposal.summary}
                                                        </p>

                                                        {(() => {
                                                            const missingList = extractProposalUnmatchedItems(proposal);
                                                            if (missingList.length === 0) return null;
                                                            return (
                                                                <div className="rounded-lg bg-amber-50 border border-amber-300 p-2.5 space-y-1.5">
                                                                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-900">
                                                                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                                                        <span>
                                                                            Highlighted — {missingList.length} Item(s) Not Found in Database (Needs Price in Draft):
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex flex-wrap gap-1.5">
                                                                        {missingList.map((mName, mIdx) => (
                                                                            <span
                                                                                key={`${mName}-${mIdx}`}
                                                                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100/90 border border-amber-300 text-[11px] font-bold text-amber-950"
                                                                            >
                                                                                {mName}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })()}

                                                        {payloadEntries.length > 0 && (
                                                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2.5 rounded-lg bg-white border border-slate-200 text-[11px]">
                                                                {payloadEntries.map((entry) => (
                                                                    <div key={entry.key} className="truncate">
                                                                        <span className="text-slate-500">
                                                                            {entry.key}:{" "}
                                                                        </span>
                                                                        <span className="font-semibold text-slate-900">
                                                                            {entry.value}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {proposal.status === "Pending" && (
                                                            <div className="space-y-1.5 pt-0.5">
                                                                <div className="flex items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        disabled={
                                                                            readOnly ||
                                                                            processingProposalId === proposal.id
                                                                        }
                                                                        onClick={() => handleConfirmProposal(proposal)}
                                                                        className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold disabled:opacity-50 transition-colors"
                                                                    >
                                                                        {processingProposalId === proposal.id ? (
                                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                                        ) : (
                                                                            <Check className="h-3.5 w-3.5" />
                                                                        )}
                                                                        <span>Confirm &amp; Execute</span>
                                                                    </button>

                                                                    <button
                                                                        type="button"
                                                                        disabled={
                                                                            readOnly ||
                                                                            processingProposalId === proposal.id
                                                                        }
                                                                        onClick={() => handleCancelProposal(proposal)}
                                                                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-600 hover:text-red-600 hover:border-red-300 disabled:opacity-50 transition-colors"
                                                                    >
                                                                        <span>Cancel</span>
                                                                    </button>
                                                                </div>
                                                                {readOnly && (
                                                                    <p className="text-[11px] text-amber-700">
                                                                        Read-only support session — confirmation disabled.
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}

                                                        {proposal.status === "Confirmed" && (
                                                            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                                                                    <Check className="h-3 w-3" />
                                                                    <span>Executed Live</span>
                                                                </span>

                                                                {proposal.result?.path && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleNavigateInternal(
                                                                                proposal.result!.path!
                                                                            )
                                                                        }
                                                                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-xs font-bold transition-colors"
                                                                    >
                                                                        <span>
                                                                            Open{" "}
                                                                            {proposal.result.number ||
                                                                                proposal.result.title ||
                                                                                "Record"}{" "}
                                                                            →
                                                                        </span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}

                                                        {proposal.status === "Cancelled" && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold">
                                                                Cancelled — no changes made
                                                            </span>
                                                        )}

                                                        {proposal.status === "Failed" && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-red-600 border border-red-200 text-[11px] font-semibold">
                                                                Execution failed
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {isSendingChat && (
                                        <div className="rounded-2xl bg-white border border-slate-200 p-3.5 flex items-center justify-between gap-2.5 text-xs text-slate-600 shadow-2xs">
                                            <div className="flex items-center gap-2.5">
                                                <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A] shrink-0" />
                                                <span>Checking your live ERP data...</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setWindowMode("minimized")}
                                                className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                                            >
                                                Minimize while waiting
                                            </button>
                                        </div>
                                    )}

                                    {unconfiguredNotice && (
                                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2.5">
                                            <div className="flex items-start gap-2.5">
                                                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                                <div className="space-y-1 min-w-0">
                                                    <div className="text-xs font-bold text-amber-900">
                                                        AI Key Pending
                                                    </div>
                                                    <p className="text-xs text-slate-800 leading-relaxed">
                                                        {unconfiguredNotice}
                                                    </p>
                                                </div>
                                            </div>
                                            {canUseBoqToQuote && (
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveTab("boq")}
                                                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1E3A8A] text-white text-xs font-bold"
                                                >
                                                    <FileSpreadsheet className="h-3.5 w-3.5" />
                                                    <span>Open BOQ → Quote →</span>
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                            <div ref={chatEndRef} />
                        </div>

                        {/* Quick Follow-Up Pills when chatting */}
                        {messages.length > 0 && !isSendingChat && (
                            <div className="px-3.5 pt-1.5 pb-1 flex items-center gap-1.5 overflow-x-auto custom-scrollbar shrink-0">
                                {starterCards.slice(0, 3).map((s) => (
                                    <button
                                        key={s.label}
                                        type="button"
                                        onClick={() => handleSendChat(s.prompt)}
                                        className="px-2.5 py-1 rounded-full bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-[11px] font-semibold text-slate-700 whitespace-nowrap transition-colors"
                                    >
                                        {s.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* ── MODERN UNIFIED COMPOSER PILL ── */}
                        <div className="p-3 bg-white border-t border-slate-200 shrink-0">
                            <div
                                className={`flex items-end gap-1.5 rounded-2xl bg-slate-50 border border-slate-300 focus-within:border-[#1E3A8A] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#1E3A8A]/10 px-2.5 py-1.5 transition-all ${
                                    isExpanded ? "max-w-4xl mx-auto" : ""
                                }`}
                            >
                                {/* Voice Mic Button */}
                                <button
                                    type="button"
                                    onClick={toggleVoiceInput}
                                    className={`h-8 w-8 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors ${
                                        listening
                                            ? "bg-red-100 text-red-600 animate-pulse"
                                            : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                                    }`}
                                    title="Speak your question aloud"
                                >
                                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                                </button>

                                {/* 1-Click Jump to BOQ Upload */}
                                {canUseBoqToQuote && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("boq")}
                                        className="h-8 w-8 rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-[#1E3A8A] inline-flex items-center justify-center shrink-0 transition-colors"
                                        title="Upload a BOQ spreadsheet, PDF, or photo"
                                    >
                                        <Paperclip className="h-4 w-4" />
                                    </button>
                                )}

                                <textarea
                                    ref={composerRef}
                                    rows={1}
                                    value={chatInput}
                                    onChange={(e) => setChatInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendChat();
                                        }
                                    }}
                                    placeholder="Ask anything or tell Zen AI what to prepare..."
                                    className="flex-1 resize-none bg-transparent focus:outline-none py-1.5 px-1 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 leading-relaxed max-h-32"
                                />

                                <button
                                    type="button"
                                    onClick={() => handleSendChat()}
                                    disabled={!chatInput.trim() || isSendingChat}
                                    className="h-8 px-3 rounded-xl bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:bg-slate-300 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                                    title="Send (Enter)"
                                >
                                    {isSendingChat ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Send className="h-3.5 w-3.5" />
                                    )}
                                    <span className="hidden sm:inline">Send</span>
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    /* ═══════════════════════════════════════════════════════════════════════
                       TAB 2: BOQ -> DRAFT QUOTATION (Responsive 2-Column Studio when Expanded!)
                       ═══════════════════════════════════════════════════════════════════════ */
                    <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 custom-scrollbar bg-slate-50/40">
                        <div
                            className={
                                isExpanded && boqResult
                                    ? "grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
                                    : isExpanded
                                    ? "max-w-3xl mx-auto space-y-4"
                                    : "space-y-4"
                            }
                        >
                            {/* Left / Main Input Column */}
                            <div className={isExpanded && boqResult ? "lg:col-span-5 space-y-4" : "space-y-4"}>
                                {/* 1. Client Selector & Project Context (Searchable Combobox + Inline Create Company) */}
                                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <label className="text-xs font-extrabold text-slate-900">
                                            1. Client &amp; Project (Optional)
                                        </label>
                                        <button
                                            type="button"
                                            disabled={readOnly}
                                            onClick={() => {
                                                setShowClientDropdown(false);
                                                setUseCustomClientName((prev) => !prev);
                                                setSelectedSiteId("");
                                            }}
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1E3A8A] hover:underline disabled:opacity-50"
                                        >
                                            {useCustomClientName ? (
                                                <span>Search existing companies</span>
                                            ) : (
                                                <>
                                                    <Plus className="h-3.5 w-3.5" />
                                                    <span>Create new company</span>
                                                </>
                                            )}
                                        </button>
                                    </div>

                                    {!useCustomClientName ? (
                                        <div className="space-y-2">
                                            <div ref={clientDropdownRef} className="relative">
                                                <div
                                                    role="button"
                                                    tabIndex={0}
                                                    onClick={() => {
                                                        if (!isLoadingCustomers) {
                                                            setShowClientDropdown((prev) => !prev);
                                                        }
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter" || e.key === " ") {
                                                            e.preventDefault();
                                                            if (!isLoadingCustomers) {
                                                                setShowClientDropdown((prev) => !prev);
                                                            }
                                                        }
                                                    }}
                                                    className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl border text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                                        showClientDropdown
                                                            ? "bg-white border-[#1E3A8A] ring-2 ring-[#1E3A8A]/10"
                                                            : "bg-slate-50 border-slate-300 hover:border-slate-400"
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        {selectedCustomerObj ? (
                                                            <Building2 className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                                        ) : (
                                                            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                                        )}
                                                        {isLoadingCustomers ? (
                                                            <span className="text-slate-500 truncate">Loading companies...</span>
                                                        ) : selectedCustomerObj ? (
                                                            <span className="font-bold text-slate-900 truncate">
                                                                {selectedCustomerObj.name}
                                                                {selectedCustomerObj.isProspect ? " (Prospect)" : ""}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-600 truncate">
                                                                Search company or use all company rates...
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {selectedCustomerObj && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setSelectedCustomerId("");
                                                                    setSelectedSiteId("");
                                                                }}
                                                                className="p-0.5 rounded-md hover:bg-slate-200 text-slate-500 hover:text-slate-800"
                                                                title="Clear selected company"
                                                            >
                                                                <X className="h-3.5 w-3.5" />
                                                            </button>
                                                        )}
                                                        <ChevronDown
                                                            className={`h-3.5 w-3.5 text-slate-500 transition-transform ${
                                                                showClientDropdown ? "rotate-180" : ""
                                                            }`}
                                                        />
                                                    </div>
                                                </div>

                                                {showClientDropdown && (
                                                    <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl bg-white border border-slate-300 shadow-xl overflow-hidden">
                                                        {/* Instant Search Box */}
                                                        <div className="p-2 border-b border-slate-200 bg-slate-50">
                                                            <div className="relative flex items-center">
                                                                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                                                                <input
                                                                    ref={clientSearchInputRef}
                                                                    type="text"
                                                                    value={clientSearchQuery}
                                                                    onChange={(e) => setClientSearchQuery(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === "Escape") {
                                                                            e.stopPropagation();
                                                                            setShowClientDropdown(false);
                                                                        } else if (
                                                                            e.key === "Enter" &&
                                                                            searchedCustomers.length === 1
                                                                        ) {
                                                                            e.preventDefault();
                                                                            setSelectedCustomerId(searchedCustomers[0].id);
                                                                            setSelectedSiteId("");
                                                                            setShowClientDropdown(false);
                                                                            setClientSearchQuery("");
                                                                        }
                                                                    }}
                                                                    placeholder="Search company name, phone, email, or city..."
                                                                    className="w-full h-8 pl-8 pr-7 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A]"
                                                                />
                                                                {clientSearchQuery && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setClientSearchQuery("")}
                                                                        className="absolute right-2 text-slate-400 hover:text-slate-700"
                                                                    >
                                                                        <X className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Scrollable Company Options */}
                                                        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedCustomerId("");
                                                                    setSelectedSiteId("");
                                                                    setShowClientDropdown(false);
                                                                    setClientSearchQuery("");
                                                                }}
                                                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-blue-50/70 transition-colors ${
                                                                    selectedCustomerId === ""
                                                                        ? "bg-blue-50/80 font-bold text-[#1E3A8A]"
                                                                        : "text-slate-700 font-medium"
                                                                }`}
                                                            >
                                                                <span>All company rates (no specific client)</span>
                                                                {selectedCustomerId === "" && (
                                                                    <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                                                )}
                                                            </button>

                                                            {searchedCustomers.length === 0 ? (
                                                                <div className="px-3 py-3 text-xs text-slate-500 text-center">
                                                                    No matching company found for &ldquo;{clientSearchQuery.trim()}&rdquo;
                                                                </div>
                                                            ) : (
                                                                searchedCustomers.map((c) => {
                                                                    const isSelected = Number(selectedCustomerId) === c.id;
                                                                    const subInfo = [c.phone, c.address || c.email]
                                                                        .filter(Boolean)
                                                                        .join(" · ");
                                                                    return (
                                                                        <button
                                                                            key={c.id}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setSelectedCustomerId(c.id);
                                                                                setSelectedSiteId("");
                                                                                setShowClientDropdown(false);
                                                                                setClientSearchQuery("");
                                                                            }}
                                                                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-blue-50/70 transition-colors ${
                                                                                isSelected ? "bg-blue-50/80" : ""
                                                                            }`}
                                                                        >
                                                                            <div className="min-w-0">
                                                                                <div className="flex items-center gap-1.5">
                                                                                    <span
                                                                                        className={`truncate ${
                                                                                            isSelected
                                                                                                ? "font-extrabold text-[#1E3A8A]"
                                                                                                : "font-semibold text-slate-900"
                                                                                        }`}
                                                                                    >
                                                                                        {c.name}
                                                                                    </span>
                                                                                    {c.isProspect && (
                                                                                        <span className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0">
                                                                                            Prospect
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                {subInfo && (
                                                                                    <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                                                                        {subInfo}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            {isSelected && (
                                                                                <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                                                            )}
                                                                        </button>
                                                                    );
                                                                })
                                                            )}
                                                        </div>

                                                        {/* Instant Create Footer inside Dropdown */}
                                                        {!readOnly && (
                                                            <div className="p-2 border-t border-slate-200 bg-slate-50 flex flex-col gap-1.5">
                                                                {clientSearchQuery.trim() && !hasExactClientMatch && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={isCreatingCompany}
                                                                        onClick={() =>
                                                                            handleCreateCompanyInline(clientSearchQuery.trim())
                                                                        }
                                                                        className="w-full py-1.5 px-2.5 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                                                    >
                                                                        {isCreatingCompany ? (
                                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                                        ) : (
                                                                            <Plus className="h-3.5 w-3.5" />
                                                                        )}
                                                                        <span className="truncate">
                                                                            Create &ldquo;{clientSearchQuery.trim()}&rdquo; Now
                                                                        </span>
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        if (clientSearchQuery.trim()) {
                                                                            setCustomCustomerName(clientSearchQuery.trim());
                                                                        }
                                                                        setShowClientDropdown(false);
                                                                        setUseCustomClientName(true);
                                                                        setSelectedSiteId("");
                                                                    }}
                                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-white hover:bg-blue-50 border border-slate-300 text-[#1E3A8A] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                                                >
                                                                    <Plus className="h-3.5 w-3.5" />
                                                                    <span>Create New Company with Details...</span>
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {filteredSites.length > 0 && (
                                                <select
                                                    value={selectedSiteId}
                                                    onChange={(e) =>
                                                        setSelectedSiteId(e.target.value ? Number(e.target.value) : "")
                                                    }
                                                    className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#1E3A8A] focus:bg-white"
                                                >
                                                    <option value="">Optional: Select client site</option>
                                                    {filteredSites.map((s) => (
                                                        <option key={s.id} value={s.id}>
                                                            {s.name} ({s.city})
                                                        </option>
                                                    ))}
                                                </select>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[11px] font-extrabold text-[#1E3A8A] flex items-center gap-1.5">
                                                    <Building2 className="h-3.5 w-3.5" />
                                                    <span>Create New Company</span>
                                                </span>
                                                <span className="text-[10px] text-slate-500">
                                                    Saves to CRM &amp; selects automatically
                                                </span>
                                            </div>

                                            <input
                                                type="text"
                                                value={customCustomerName}
                                                onChange={(e) => setCustomCustomerName(e.target.value)}
                                                placeholder={`Company name (e.g., ${countryProfile.sampleClientPlaceholder})`}
                                                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A]"
                                            />

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                <input
                                                    type="text"
                                                    value={newClientPhone}
                                                    onChange={(e) => setNewClientPhone(e.target.value)}
                                                    placeholder="Phone (optional)"
                                                    className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A]"
                                                />
                                                <input
                                                    type="email"
                                                    value={newClientEmail}
                                                    onChange={(e) => setNewClientEmail(e.target.value)}
                                                    placeholder="Email (optional)"
                                                    className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A]"
                                                />
                                            </div>

                                            <input
                                                type="text"
                                                value={newClientAddress}
                                                onChange={(e) => setNewClientAddress(e.target.value)}
                                                placeholder="City / Address (optional)"
                                                className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A]"
                                            />

                                            <div className="flex items-center justify-end gap-2 pt-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setUseCustomClientName(false);
                                                        setCustomCustomerName("");
                                                        setNewClientPhone("");
                                                        setNewClientEmail("");
                                                        setNewClientAddress("");
                                                    }}
                                                    className="h-8 px-3 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={!customCustomerName.trim() || isCreatingCompany || readOnly}
                                                    onClick={() => handleCreateCompanyInline()}
                                                    className="h-8 px-3.5 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:bg-slate-300 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                                                >
                                                    {isCreatingCompany ? (
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                    ) : (
                                                        <Check className="h-3.5 w-3.5" />
                                                    )}
                                                    <span>Save &amp; Select Company</span>
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <div className="sm:col-span-2">
                                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                Quote Subject
                                            </label>
                                            <input
                                                type="text"
                                                value={quoteHeadline}
                                                onChange={(e) => setQuoteHeadline(e.target.value)}
                                                placeholder="e.g., Fire Alarm BOQ Supply & Testing"
                                                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E3A8A] focus:bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                Code
                                            </label>
                                            <input
                                                type="text"
                                                value={projectCode}
                                                onChange={(e) => setProjectCode(e.target.value)}
                                                placeholder="FPS"
                                                className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold uppercase text-slate-900 focus:outline-none focus:border-[#1E3A8A] focus:bg-white"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* 2. BOQ Upload or Paste */}
                                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-xs font-extrabold text-slate-900">
                                            2. Upload or Paste BOQ
                                        </span>
                                        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setBoqInputMode("file");
                                                    setBoqError(null);
                                                }}
                                                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                                    boqInputMode === "file"
                                                        ? "bg-[#1E3A8A] text-white"
                                                        : "text-slate-600 hover:text-slate-900"
                                                }`}
                                            >
                                                Upload File
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setBoqInputMode("text");
                                                    setBoqError(null);
                                                }}
                                                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                                    boqInputMode === "text"
                                                        ? "bg-[#1E3A8A] text-white"
                                                        : "text-slate-600 hover:text-slate-900"
                                                }`}
                                            >
                                                Paste Lines
                                            </button>
                                        </div>
                                    </div>

                                    {boqInputMode === "file" ? (
                                        <div className="space-y-2.5">
                                            <input
                                                ref={fileInputRef}
                                                type="file"
                                                accept=".xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp"
                                                onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                                                className="hidden"
                                            />

                                            <div
                                                onDragOver={(e) => {
                                                    e.preventDefault();
                                                    setIsDragOver(true);
                                                }}
                                                onDragLeave={() => setIsDragOver(false)}
                                                onDrop={handleDropFile}
                                                onClick={() => fileInputRef.current?.click()}
                                                className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                                                    isDragOver
                                                        ? "border-[#1E3A8A] bg-blue-50"
                                                        : "border-slate-300 bg-slate-50/70 hover:border-[#1E3A8A] hover:bg-blue-50/40"
                                                }`}
                                            >
                                                {selectedFile ? (
                                                    <div className="flex items-center justify-between gap-3 text-left">
                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                            <div className="h-9 w-9 rounded-xl bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                                                                <FileText className="h-4 w-4 text-white" />
                                                            </div>
                                                            <div className="min-w-0">
                                                                <div className="text-xs font-bold text-slate-900 truncate">
                                                                    {selectedFile.name}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500">
                                                                    {formatFileSize(selectedFile.size)} · Click to change
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleFilePicked(null);
                                                                if (fileInputRef.current) fileInputRef.current.value = "";
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors shrink-0"
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="flex flex-col items-center gap-1.5">
                                                        <div className="h-10 w-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-2xs">
                                                            <Upload className="h-4 w-4 text-[#1E3A8A]" />
                                                        </div>
                                                        <div className="text-xs font-bold text-slate-900">
                                                            Drop BOQ file here or click to browse
                                                        </div>
                                                        <div className="text-[11px] text-slate-500">
                                                            Excel (<span className="font-semibold">.xlsx, .csv</span>), PDF, or photo (<span className="font-semibold">.png, .jpg</span>)
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-1.5">
                                            <textarea
                                                rows={6}
                                                value={boqText}
                                                onChange={(e) => {
                                                    setBoqText(e.target.value);
                                                    if (boqError) setBoqError(null);
                                                }}
                                                placeholder={
                                                    "1.1 | Addressable Smoke Detector | Nos | 12\n1.2 | Manual Call Point | Nos | 4"
                                                }
                                                className="w-full rounded-xl bg-slate-50 border border-slate-300 focus:border-[#1E3A8A] focus:bg-white focus:outline-none p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 leading-relaxed"
                                            />
                                            <p className="text-[11px] text-slate-500">
                                                Paste rows from Excel, CSV, or tender schedules (pipe, tab, or comma separated).
                                            </p>
                                        </div>
                                    )}

                                    {boqError && (
                                        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-slate-900 space-y-2">
                                            <div className="flex items-start gap-2">
                                                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                                                <span>{boqError.message}</span>
                                            </div>
                                            {boqError.isVisionKeyMissing && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setBoqInputMode("text");
                                                        setBoqError(null);
                                                    }}
                                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] hover:underline"
                                                >
                                                    <span>Switch to Paste Lines →</span>
                                                </button>
                                            )}
                                        </div>
                                    )}

                                    <button
                                        type="button"
                                        onClick={handleGenerateBoqQuote}
                                        disabled={!canSubmitBoq}
                                        className="w-full h-10 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-300 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                                    >
                                        {isGeneratingBoq ? (
                                            <>
                                                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                                                <span className="truncate">
                                                    Matching BOQ against past quotes &amp; catalog...
                                                </span>
                                            </>
                                        ) : (
                                            <span>Generate Draft Quotation →</span>
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Right / Bottom Result Summary Panel */}
                            {boqResult && (
                                <div
                                    ref={boqResultRef}
                                    className={`rounded-xl border border-slate-200 bg-white p-4 space-y-3.5 shadow-xs ${
                                        isExpanded ? "lg:col-span-7" : ""
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-3 flex-wrap pb-3 border-b border-slate-200">
                                        <div>
                                            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                                                <Check className="h-3.5 w-3.5" />
                                                <span>Draft Quotation Ready · {boqResult.totalLines} Lines</span>
                                            </div>
                                            <div className="text-base font-extrabold text-slate-900 mt-0.5">
                                                {boqResult.quoteNumber}
                                            </div>
                                            <div className="text-xs text-slate-500">
                                                Client:{" "}
                                                <span className="font-semibold text-slate-900">
                                                    {boqResult.customerName}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="text-left sm:text-right">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                Estimated Total
                                            </div>
                                            <div className="text-base sm:text-lg font-extrabold text-slate-900 tabular-nums">
                                                {boqResult.currency || "PKR"}{" "}
                                                {boqResult.grandTotal.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}
                                            </div>
                                            <div className="text-[11px] text-slate-500 tabular-nums">
                                                Sub: {boqResult.subTotal.toLocaleString()} · Tax:{" "}
                                                {boqResult.gstAmount.toLocaleString()}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-emerald-900">
                                                Past Quote Matches
                                            </span>
                                            <span className="text-sm font-extrabold text-emerald-800 tabular-nums">
                                                {boqResult.historicalMatchedCount}
                                            </span>
                                        </div>

                                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-slate-700">
                                                Catalog Matches
                                            </span>
                                            <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                                                {boqResult.catalogMatchedCount}
                                            </span>
                                        </div>

                                        <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-amber-900">
                                                Not in DB (Needs Price)
                                            </span>
                                            <span className="text-sm font-extrabold text-amber-800 tabular-nums">
                                                {boqResult.unmatchedCount}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Highlighted Callout for Items Not Available in Database */}
                                    {boqResult.unmatchedCount > 0 && (
                                        <div className="rounded-xl bg-amber-50 border-2 border-amber-300 p-3 space-y-2">
                                            <div className="flex items-start gap-2">
                                                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                                <div className="space-y-1 min-w-0">
                                                    <div className="text-xs font-extrabold text-amber-950">
                                                        {boqResult.unmatchedCount} Item(s) Not Found in Database — Highlighted in Draft Quotation
                                                    </div>
                                                    <p className="text-[11px] text-amber-900 leading-relaxed">
                                                        These items are highlighted directly inside your Draft Quotation&apos;s item name boxes so you can pick a catalog match or enter a price:
                                                    </p>
                                                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                                                        {(boqResult.unmatchedItems && boqResult.unmatchedItems.length > 0
                                                            ? boqResult.unmatchedItems
                                                            : boqResult.items
                                                                  .filter(
                                                                      (it) =>
                                                                          it.matchSource === "UnmatchedReviewRequired" ||
                                                                          it.isMissingFromCatalog
                                                                  )
                                                                  .map((it) => it.boqDescription)
                                                        ).map((missingName, mIdx) => (
                                                            <span
                                                                key={`${missingName}-${mIdx}`}
                                                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 border border-amber-400 text-[11px] font-bold text-amber-950"
                                                            >
                                                                {missingName}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {!isExpanded && (
                                        <div className="flex justify-end">
                                            <button
                                                type="button"
                                                onClick={() => setWindowMode("expanded")}
                                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1E3A8A] hover:underline"
                                            >
                                                <Maximize2 className="h-3 w-3" />
                                                <span>Expand window for full side-by-side table</span>
                                            </button>
                                        </div>
                                    )}

                                    <div
                                        className={`${
                                            isExpanded ? "max-h-[52vh]" : "max-h-64"
                                        } overflow-y-auto rounded-xl border border-slate-200 bg-white custom-scrollbar`}
                                    >
                                        <table className="w-full text-left border-collapse text-xs">
                                            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                                <tr>
                                                    <th className="px-3 py-2">BOQ Item</th>
                                                    <th className="px-2 py-2 text-right whitespace-nowrap">Qty</th>
                                                    <th className="px-3 py-2 text-right whitespace-nowrap">Unit Rate</th>
                                                    <th className="px-3 py-2">Match Source</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {boqResult.items.map((item) => {
                                                    const meta = getMatchSourceMeta(item.matchSource);
                                                    const pct = formatConfidencePercent(item.confidence);
                                                    const badgeClasses =
                                                        meta.tone === "emerald"
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            : meta.tone === "slate"
                                                            ? "bg-slate-100 text-slate-700 border-slate-200"
                                                            : "bg-amber-50 text-amber-800 border-amber-200";

                                                    const isMissingRow =
                                                        item.matchSource === "UnmatchedReviewRequired" ||
                                                        Boolean(item.isMissingFromCatalog);

                                                    return (
                                                        <tr
                                                            key={item.lineNumber}
                                                            className={`align-top ${
                                                                isMissingRow
                                                                    ? "bg-amber-50/80 hover:bg-amber-100/60"
                                                                    : "hover:bg-slate-50/70"
                                                            }`}
                                                        >
                                                            <td className="px-3 py-2 max-w-[260px]">
                                                                <div
                                                                    className={`font-medium leading-snug break-words ${
                                                                        isMissingRow
                                                                            ? "text-amber-950 font-bold"
                                                                            : "text-slate-900"
                                                                    }`}
                                                                >
                                                                    {item.referenceNumber ? (
                                                                        <span className="font-mono text-[10px] text-slate-400 mr-1">
                                                                            [{item.referenceNumber}]
                                                                        </span>
                                                                    ) : null}
                                                                    {item.boqDescription}
                                                                </div>
                                                                {isMissingRow ? (
                                                                    <div className="text-[10px] font-bold text-amber-800 mt-0.5">
                                                                        ⚠ Not in database — highlighted in draft name holder
                                                                    </div>
                                                                ) : (
                                                                    item.matchedDescription &&
                                                                    item.matchedDescription !== item.boqDescription && (
                                                                        <div
                                                                            className="text-[11px] text-slate-500 truncate mt-0.5"
                                                                            title={item.matchedDescription}
                                                                        >
                                                                            ↳ {item.matchedDescription}
                                                                        </div>
                                                                    )
                                                                )}
                                                            </td>
                                                            <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap text-slate-800">
                                                                {item.quantity}
                                                                {item.unit ? (
                                                                    <span className="text-[10px] text-slate-500 ml-0.5">
                                                                        {item.unit}
                                                                    </span>
                                                                ) : null}
                                                            </td>
                                                            <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                                                                {item.unitPrice > 0 ? (
                                                                    item.unitPrice.toLocaleString(undefined, {
                                                                        maximumFractionDigits: 2,
                                                                    })
                                                                ) : (
                                                                    <span className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-extrabold">
                                                                        Enter Price
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2 whitespace-nowrap">
                                                                <div className="flex items-center gap-1 flex-wrap">
                                                                    <span
                                                                        className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${badgeClasses}`}
                                                                    >
                                                                        {isMissingRow ? "Not in DB" : meta.label}
                                                                    </span>
                                                                    {!isMissingRow && item.itemType && (
                                                                        <span
                                                                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${
                                                                                item.itemType === "Imported"
                                                                                    ? "bg-blue-50 text-blue-800 border-blue-200"
                                                                                    : "bg-emerald-50 text-emerald-800 border-emerald-200"
                                                                            }`}
                                                                        >
                                                                            {item.itemType}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {(item.sourceReference || pct !== null) && (
                                                                    <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                                                                        {item.sourceReference || ""}
                                                                        {item.sourceReference && pct !== null ? " · " : ""}
                                                                        {pct !== null ? `${pct}%` : ""}
                                                                    </div>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() =>
                                            handleNavigateInternal(
                                                boqResult.editPath || `/quotations/edit/${boqResult.quotationId}`
                                            )
                                        }
                                        className="w-full h-10 px-4 rounded-xl bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                                    >
                                        <span>Open Draft in Quotation Editor →</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </aside>
        </div>
    );
};

export default ZenCopilotDrawer;
