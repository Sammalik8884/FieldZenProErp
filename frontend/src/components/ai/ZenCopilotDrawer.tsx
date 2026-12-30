import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import toast from "react-hot-toast";
import {
    X,
    Send,
    Plus,
    Trash2,
    ChevronDown,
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

export interface OpenZenAiEventDetail {
    tab?: ZenDrawerTab;
    open?: boolean;
    toggle?: boolean;
}

function formatProviderName(provider?: string): string {
    if (!provider) return "AI";
    const norm = provider.trim();
    if (!norm) return "AI";
    if (norm.toLowerCase() === "openai") return "OpenAI";
    if (norm.toLowerCase() === "gemini" || norm.toLowerCase() === "google") return "Gemini";
    if (norm.toLowerCase() === "anthropic") return "Anthropic";
    return norm.charAt(0).toUpperCase() + norm.slice(1);
}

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

const ZenCopilotDrawer: React.FC = () => {
    const navigate = useNavigate();
    const { user, countryProfile, hasCapability } = useAuth();

    const userRoles = user?.roles || [];
    const isCeoOrDirector =
        userRoles.includes("CEO") ||
        userRoles.includes("Admin") ||
        userRoles.includes("Project Director") ||
        hasCapability("ceo.override") ||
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

    const starterPrompts = useMemo(() => {
        const sampleCity = countryProfile.sampleCities[0] || "Head Office";
        if (isCeoOrDirector) {
            return [
                "Summarize pending ARFs, cheques, and approvals",
                "Show our latest quotations and top quoted items",
                "Show tax sales invoices and procurement purchase orders",
                `Propose a new client record for ${sampleCity}`,
            ];
        }
        if (isSalesman && !isEstimationOrEngineer) {
            return [
                "Show my sales leads and quotation pipeline",
                "Search product catalog items and unit prices",
                "Summarize my pending ARFs and expenses",
                `Propose a new client record for ${sampleCity}`,
            ];
        }
        if (isEstimationOrEngineer) {
            return [
                "Show BOQ leads awaiting quotation",
                "Search quotations and historical line-item prices",
                "Search product catalog and warehouse stock",
                "Summarize my pending ARFs and expenses",
            ];
        }
        if (isAccounts) {
            return [
                "Summarize pending ARFs and expense submissions",
                "Check cheque ledger and remaining treasury balances",
                "Show recent tax sales invoices",
                "Propose a new ARF operational advance",
            ];
        }
        if (isProcurement) {
            return [
                "Show procurement requisitions and purchase orders",
                "Check warehouse low-stock inventory alerts",
                "Search product catalog items and codes",
                "Summarize my pending ARFs and expenses",
            ];
        }
        return [
            "Check my assigned work orders",
            "Check warehouse inventory and store tools",
            "Summarize my pending ARFs and expenses",
            "Propose a new ARF operational advance",
        ];
    }, [countryProfile, isCeoOrDirector, isSalesman, isEstimationOrEngineer, isAccounts, isProcurement]);

    const [isOpen, setIsOpen] = useState(false);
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

    // BOQ -> Quote State
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [sites, setSites] = useState<SiteDto[]>([]);
    const [customersLoaded, setCustomersLoaded] = useState(false);
    const [isLoadingCustomers, setIsLoadingCustomers] = useState(false);
    const [useCustomClientName, setUseCustomClientName] = useState(false);
    const [selectedCustomerId, setSelectedCustomerId] = useState<number | "">("");
    const [selectedSiteId, setSelectedSiteId] = useState<number | "">("");
    const [customCustomerName, setCustomCustomerName] = useState("");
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
    const loadingCustomersRef = useRef(false);
    const chatEndRef = useRef<HTMLDivElement>(null);
    const composerRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const boqResultRef = useRef<HTMLDivElement>(null);

    const readOnly = isImpersonationReadOnly();

    // Global custom event & Escape listeners (Ctrl+J is dispatched as fzp:open-zen-ai by CommandPalette)
    useEffect(() => {
        (window as any).__fzpZenReady = true;
        const pending = (window as any).__fzpPendingZenOpen as OpenZenAiEventDetail | undefined;
        if (pending) {
            delete (window as any).__fzpPendingZenOpen;
            if (pending.tab === "boq" || pending.tab === "chat") {
                setActiveTab(pending.tab);
            }
            setIsOpen(true);
        }

        const handleOpenEvent = (event: Event) => {
            const custom = event as CustomEvent<OpenZenAiEventDetail | undefined>;
            const detail = custom.detail;
            if (detail?.tab === "boq" || detail?.tab === "chat") {
                setActiveTab(detail.tab);
                setIsOpen(true);
            } else if (detail?.open) {
                setIsOpen(true);
            } else {
                setIsOpen((prev) => !prev);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                e.preventDefault();
                if (showHistoryDropdown) {
                    setShowHistoryDropdown(false);
                } else {
                    setIsOpen(false);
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
    }, [isOpen, showHistoryDropdown]);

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

    // Fetch AI status & conversation summaries when drawer opens or CEO updates limits
    useEffect(() => {
        const onGovUpdated = () => {
            refreshStatusAndHistory();
        };
        window.addEventListener("fzp:ai-governance-updated", onGovUpdated);
        return () => window.removeEventListener("fzp:ai-governance-updated", onGovUpdated);
    }, [refreshStatusAndHistory]);

    useEffect(() => {
        if (!isOpen) return;
        if (!canUseBoqToQuote && activeTab === "boq") {
            setActiveTab("chat");
        }
        refreshStatusAndHistory();
        if (activeTab === "chat") {
            const timer = setTimeout(() => composerRef.current?.focus(), 60);
            return () => clearTimeout(timer);
        }
    }, [isOpen, activeTab, canUseBoqToQuote, refreshStatusAndHistory]);

    // Lazy-load customers (and sites) when BOQ tab is first opened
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

    // Auto-scroll chat stream
    useEffect(() => {
        if (isOpen && activeTab === "chat") {
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, isSendingChat, unconfiguredNotice, isOpen, activeTab]);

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
        setTimeout(() => composerRef.current?.focus(), 30);
    };

    const handleSelectConversation = async (conv: ZenConversationSummaryDto) => {
        setShowHistoryDropdown(false);
        setUnconfiguredNotice(null);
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
            });

            setActiveConversationId(res.conversationId);
            setActiveConversationTitle(res.conversationTitle);
            setUsedQuota(res.usedThisMonth);
            setRemainingQuota(res.remainingThisMonth);
            setMessages((prev) => [...prev, res.message]);

            // Refresh conversation history summary list quietly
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
            setIsOpen(false);
            navigate(path);
        },
        [navigate]
    );

    const markdownComponents = useMemo<Components>(
        () => ({
            p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
            strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
            ul: ({ children }) => <ul className="list-disc pl-4 mb-2 space-y-1">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal pl-4 mb-2 space-y-1">{children}</ol>,
            li: ({ children }) => <li className="leading-relaxed">{children}</li>,
            h1: ({ children }) => <h3 className="text-sm font-bold text-foreground mt-2 mb-1">{children}</h3>,
            h2: ({ children }) => <h4 className="text-xs font-bold uppercase tracking-wide text-foreground mt-2 mb-1">{children}</h4>,
            h3: ({ children }) => <h5 className="text-xs font-semibold text-foreground mt-1.5 mb-1">{children}</h5>,
            table: ({ children }) => (
                <div className="overflow-x-auto my-2 rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-white dark:bg-[#191919]">
                    <table className="w-full text-left border-collapse text-xs">{children}</table>
                </div>
            ),
            thead: ({ children }) => (
                <thead className="bg-[#F8FAFC] dark:bg-[#1E3A8A] border-b border-slate-200 dark:border-[#2a2a2a] text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    {children}
                </thead>
            ),
            th: ({ children }) => <th className="px-2.5 py-1.5 font-semibold whitespace-nowrap">{children}</th>,
            td: ({ children }) => (
                <td className="px-2.5 py-1.5 border-t border-slate-200 dark:border-[#2a2a2a] tabular-nums align-top">
                    {children}
                </td>
            ),
            code: ({ className, children }) => {
                const isBlock = Boolean(className);
                if (isBlock) {
                    return (
                        <pre className="my-2 p-2.5 rounded-lg bg-[#1E3A8A] text-[#f5f5f5] font-mono text-[11px] overflow-x-auto border border-[#2e2e2e]">
                            <code>{children}</code>
                        </pre>
                    );
                }
                return (
                    <code className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1E3A8A] border border-slate-200 dark:border-[#2a2a2a] font-mono text-[11px] text-foreground">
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

    const canSubmitBoq =
        !isGeneratingBoq &&
        !readOnly &&
        ((boqInputMode === "file" && Boolean(selectedFile)) ||
            (boqInputMode === "text" && Boolean(boqText.trim())));

    return (
        <div
            className="fixed inset-0 z-[95] flex justify-end bg-black/40 backdrop-blur-[1px]"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) setIsOpen(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Zen AI Company Copilot Drawer"
        >
            <aside className="w-full sm:w-[540px] lg:w-[600px] h-full bg-[#ffffff] dark:bg-[#191919] text-foreground border-l border-slate-200 dark:border-[#2a2a2a] flex flex-col overflow-hidden elevation-2">
                {/* ── CARBON #1f1f1f COMMAND HEADER ── */}
                <div className="bg-[#1E3A8A] text-white px-4 py-3 border-b border-[#1E40AF] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="text-base font-bold tracking-[-0.02em] select-none shrink-0">
                            Zen AI
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-[0.06em] border border-white/25 text-white/80 shrink-0">
                            COMPANY COPILOT
                        </span>
                        {status && (
                            <span
                                className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-medium border truncate ${
                                    status.configured
                                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                        : "bg-amber-500/15 text-amber-200 border-amber-500/30"
                                }`}
                            >
                                <span
                                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                        status.configured ? "bg-emerald-400" : "bg-amber-400"
                                    }`}
                                />
                                <span className="truncate">
                                    {status.configured
                                        ? `Live · ${formatProviderName(status.provider)}`
                                        : "BOQ Ready · Key Pending"}
                                </span>
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {remainingQuota !== null && (
                            <span
                                className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-[10px] font-semibold text-white/85 tabular-nums"
                                title={
                                    status
                                        ? `${usedQuota ?? status.usedThisMonth} / ${status.monthlyQuota} monthly AI turns used`
                                        : "Remaining monthly AI turns"
                                }
                            >
                                {remainingQuota.toLocaleString()} left
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="inline-flex items-center gap-1.5 h-7 px-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 hover:text-white text-[11px] font-semibold transition-colors"
                            title="Close Zen AI Copilot (ESC)"
                            aria-label="Close Zen AI Copilot"
                        >
                            <span className="text-[10px] tracking-wider">ESC</span>
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>

                {/* ── ORDERFUL 2-TAB SWITCHER ── */}
                <div className="bg-[#F8FAFC] dark:bg-[#141414] border-b border-slate-200 dark:border-[#2a2a2a] px-4 pt-2 flex items-end gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => setActiveTab("chat")}
                        className={`flex-1 sm:flex-initial inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-t-lg text-xs font-semibold border-t border-x transition-colors -mb-px ${
                            activeTab === "chat"
                                ? "bg-[#ffffff] dark:bg-[#191919] text-foreground border-slate-200 dark:border-[#2a2a2a] border-b-2 border-b-[#1E3A8A]"
                                : "bg-transparent text-muted-foreground hover:text-foreground border-transparent"
                        }`}
                    >
                        <MessageSquare
                            className={`h-3.5 w-3.5 shrink-0 ${
                                activeTab === "chat" ? "text-[#1E3A8A]" : "text-muted-foreground"
                            }`}
                        />
                        <span>
                            Ask Zen AI
                        </span>
                        <span className="hidden sm:inline text-[11px] font-normal text-muted-foreground">
                            · Chat & Actions
                        </span>
                    </button>

                    {canUseBoqToQuote && (
                        <button
                            type="button"
                            onClick={() => setActiveTab("boq")}
                            className={`flex-1 sm:flex-initial inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-t-lg text-xs font-semibold border-t border-x transition-colors -mb-px ${
                                activeTab === "boq"
                                    ? "bg-[#ffffff] dark:bg-[#191919] text-foreground border-slate-200 dark:border-[#2a2a2a] border-b-2 border-b-[#1E3A8A]"
                                    : "bg-transparent text-muted-foreground hover:text-foreground border-transparent"
                            }`}
                        >
                            <FileSpreadsheet
                                className={`h-3.5 w-3.5 shrink-0 ${
                                    activeTab === "boq" ? "text-[#1E3A8A]" : "text-muted-foreground"
                                }`}
                            />
                            <span>BOQ → Quote</span>
                            <span className="hidden sm:inline text-[11px] font-normal text-muted-foreground">
                                · Price Estimator
                            </span>
                        </button>
                    )}
                </div>

                {/* ═══════════════════════════════════════════════════════════════════════
                    TAB 1: ASK ZEN* (COMPANY CHAT & HUMAN-IN-THE-LOOP ACTIONS)
                   ═══════════════════════════════════════════════════════════════════════ */}
                {activeTab === "chat" ? (
                    <div className="flex-1 flex flex-col min-h-0">
                        {/* Conversation History & + New Sub-bar */}
                        <div className="px-4 py-2 border-b border-slate-200 dark:border-[#2a2a2a] bg-[#ffffff] dark:bg-[#191919] flex items-center justify-between gap-2 shrink-0">
                            <div className="relative min-w-0 flex-1" ref={historyDropdownRef}>
                                <button
                                    type="button"
                                    onClick={() => setShowHistoryDropdown((prev) => !prev)}
                                    className="inline-flex items-center gap-2 max-w-full h-8 px-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] hover:border-muted-foreground/40 text-xs font-medium text-foreground transition-colors"
                                >
                                    <History className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                    <span className="truncate">
                                        {activeConversationTitle || "Recent chats"}
                                    </span>
                                    {conversations.length > 0 && (
                                        <span className="px-1.5 py-0.2 rounded bg-white dark:bg-[#1E3A8A] border border-slate-200 dark:border-[#2a2a2a] text-[10px] font-semibold text-muted-foreground tabular-nums shrink-0">
                                            {conversations.length}
                                        </span>
                                    )}
                                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                </button>

                                {showHistoryDropdown && (
                                    <div className="absolute left-0 top-full mt-1.5 w-80 max-w-[calc(100vw-2rem)] bg-[#ffffff] dark:bg-[#1E3A8A] border border-slate-200 dark:border-[#2a2a2a] rounded-lg elevation-2 z-30 overflow-hidden">
                                        <div className="px-3 py-2 border-b border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                                            Recent Conversations
                                        </div>
                                        <div className="max-h-64 overflow-y-auto p-1.5 space-y-1 custom-scrollbar">
                                            {conversations.length === 0 ? (
                                                <div className="py-6 px-3 text-center text-xs text-muted-foreground">
                                                    No saved conversations yet.
                                                </div>
                                            ) : (
                                                conversations.map((conv) => {
                                                    const isCurrent = conv.id === activeConversationId;
                                                    return (
                                                        <div
                                                            key={conv.id}
                                                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                                                                isCurrent
                                                                    ? "bg-[#F8FAFC] dark:bg-[#262626] font-semibold text-foreground"
                                                                    : "hover:bg-[#F8FAFC] dark:hover:bg-[#262626]/70 text-foreground"
                                                            }`}
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSelectConversation(conv)}
                                                                className="flex-1 min-w-0 text-left"
                                                            >
                                                                <div className="truncate">{conv.title}</div>
                                                                <div className="text-[10px] text-muted-foreground font-normal mt-0.5">
                                                                    {conv.messageCount} msgs ·{" "}
                                                                    {new Date(conv.updatedAt).toLocaleDateString()}
                                                                </div>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => handleDeleteConversation(e, conv.id)}
                                                                className="p-1.5 rounded-lg text-muted-foreground hover:text-[#dc2626] hover:bg-[#dc2626]/10 transition-colors shrink-0"
                                                                title="Delete conversation"
                                                                aria-label={`Delete ${conv.title}`}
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

                            <button
                                type="button"
                                onClick={handleStartNewChat}
                                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] hover:border-foreground/30 text-xs font-semibold text-foreground transition-colors shrink-0"
                                title="Start new conversation"
                            >
                                <Plus className="h-3.5 w-3.5 text-[#1E3A8A]" />
                                <span>New</span>
                            </button>
                        </div>

                        {/* Message Stream / Welcome Empty State */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
                            {isLoadingConversation ? (
                                <div className="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                                    <Loader2 className="h-5 w-5 animate-spin text-[#1E3A8A]" />
                                    <span className="text-xs font-medium">Loading conversation history...</span>
                                </div>
                            ) : messages.length === 0 && !isSendingChat && !unconfiguredNotice ? (
                                <div className="space-y-4 pt-1">
                                    {/* Workspace Command Welcome Header */}
                                    <div className="rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] p-4">
                                        <div className="flex flex-wrap items-center gap-1.5 mb-2">
                                            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-slate-300 dark:border-[#333333] text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                                                <Building2 className="h-3 w-3 text-[#1E3A8A]" />
                                                <span>{user?.companyName || "Active Company Workspace"}</span>
                                            </div>
                                            {status?.roleScope && (
                                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1E3A8A]/10 border border-[#1E3A8A]/25 text-[10px] font-semibold text-[#1E3A8A] dark:text-blue-300">
                                                    <ShieldCheck className="h-3 w-3 shrink-0" />
                                                    <span>{status.roleScope}</span>
                                                </div>
                                            )}
                                        </div>
                                        <h2 className="text-sm font-bold text-foreground tracking-[-0.015em]">
                                            Ask Zen AI across your permitted ERP records
                                        </h2>
                                        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                                            Every query and proposed action is strictly scoped to your company and your assigned role permissions.
                                        </p>
                                    </div>

                                    {/* 4 Clickable Starter Prompts */}
                                    <div className="space-y-2">
                                        <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground px-0.5">
                                            Quick Command Starters
                                        </div>
                                        <div className="grid grid-cols-1 gap-2">
                                            {starterPrompts.map((prompt) => (
                                                <button
                                                    key={prompt}
                                                    type="button"
                                                    onClick={() => handleSendChat(prompt)}
                                                    className="group w-full text-left px-3.5 py-2.5 rounded-lg bg-[#ffffff] dark:bg-[#191919] hover:bg-[#F8FAFC] dark:hover:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] hover:border-[#1E3A8A]/40 dark:hover:border-white/30 flex items-center justify-between gap-3 transition-colors"
                                                >
                                                    <span className="text-xs font-medium text-foreground">
                                                        {prompt}
                                                    </span>
                                                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-[#1E3A8A] shrink-0 transition-colors" />
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* BOQ -> Quote Shortcut Card (only for quoting roles) */}
                                    {canUseBoqToQuote && (
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("boq")}
                                            className="w-full text-left p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] hover:border-[#1E3A8A]/60 flex items-center justify-between gap-3 transition-colors group"
                                        >
                                            <div className="flex items-start gap-3 min-w-0">
                                                <div className="h-8 w-8 rounded-lg bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                                                    <FileSpreadsheet className="h-4 w-4 text-white" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="text-xs font-semibold text-foreground">
                                                        Have an Excel/PDF BOQ? Switch to BOQ → Quote
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground mt-0.5">
                                                        Auto-match BOQ lines against historical quotes & catalog in one step.
                                                    </div>
                                                </div>
                                            </div>
                                            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-[#1E3A8A] shrink-0 transition-colors" />
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <>
                                    {messages.map((msg) => {
                                        if (msg.role === "user") {
                                            return (
                                                <div key={msg.id} className="flex justify-end">
                                                    <div className="max-w-[85%] rounded-lg bg-[#1E3A8A] text-white border border-[#2c2c2c] px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words">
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
                                                className="rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] p-3.5 text-xs sm:text-[13px] text-foreground space-y-2.5"
                                            >
                                                {/* Assistant Header + Tool Call Pills */}
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[11px] font-bold tracking-tight text-foreground">
                                                        Zen AI
                                                    </span>
                                                    {msg.createdAt && (
                                                        <span className="text-[10px] text-muted-foreground tabular-nums">
                                                            {new Date(msg.createdAt).toLocaleTimeString([], {
                                                                hour: "2-digit",
                                                                minute: "2-digit",
                                                            })}
                                                        </span>
                                                    )}
                                                </div>

                                                {msg.toolCalls && msg.toolCalls.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {msg.toolCalls.map((tc, idx) => (
                                                            <span
                                                                key={`${msg.id}-tc-${idx}`}
                                                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#ffffff] dark:bg-[#1E3A8A] border border-slate-200 dark:border-[#2a2a2a] text-[11px] text-muted-foreground"
                                                            >
                                                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                                <span className="font-mono text-[10px] font-semibold text-foreground">
                                                                    {tc.name}
                                                                </span>
                                                                {tc.summary && (
                                                                    <>
                                                                        <span>·</span>
                                                                        <span className="truncate max-w-[260px]">
                                                                            {tc.summary}
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Markdown Content */}
                                                {msg.content && (
                                                    <div className="text-xs sm:text-[13px] text-foreground">
                                                        <ReactMarkdown components={markdownComponents}>
                                                            {msg.content}
                                                        </ReactMarkdown>
                                                    </div>
                                                )}

                                                {/* Human-in-the-Loop Action Proposal Card */}
                                                {proposal && (
                                                    <div className="mt-2 rounded-lg bg-[#ffffff] dark:bg-[#1E3A8A] border border-slate-200 dark:border-[#2a2a2a] p-3 space-y-2.5 elevation-1">
                                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                                            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#1E3A8A]">
                                                                <ShieldCheck className="h-3.5 w-3.5" />
                                                                <span>
                                                                    {proposal.status === "Pending"
                                                                        ? "ACTION REQUIRED"
                                                                        : proposal.status === "Confirmed"
                                                                        ? "ACTION EXECUTED"
                                                                        : proposal.status === "Cancelled"
                                                                        ? "ACTION CANCELLED"
                                                                        : "ACTION FAILED"}
                                                                </span>
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] font-mono text-[10px] font-semibold text-foreground">
                                                                {proposal.actionType}
                                                            </span>
                                                        </div>

                                                        <p className="text-xs font-semibold text-foreground leading-snug">
                                                            {proposal.summary}
                                                        </p>

                                                        {payloadEntries.length > 0 && (
                                                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] text-[11px]">
                                                                {payloadEntries.map((entry) => (
                                                                    <div key={entry.key} className="truncate">
                                                                        <span className="text-muted-foreground">
                                                                            {entry.key}:{" "}
                                                                        </span>
                                                                        <span className="font-medium text-foreground">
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
                                                                        title={
                                                                            readOnly
                                                                                ? "Read-Only Support Session: Write operations are disabled while inspecting this workspace."
                                                                                : "Confirm and execute this action"
                                                                        }
                                                                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3 text-xs"
                                                                    >
                                                                        {processingProposalId === proposal.id ? (
                                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                                        ) : (
                                                                            <Check className="h-3.5 w-3.5" />
                                                                        )}
                                                                        <span>Confirm & Execute</span>
                                                                    </button>

                                                                    <button
                                                                        type="button"
                                                                        disabled={
                                                                            readOnly ||
                                                                            processingProposalId === proposal.id
                                                                        }
                                                                        onClick={() => handleCancelProposal(proposal)}
                                                                        title={
                                                                            readOnly
                                                                                ? "Read-Only Support Session: Write operations are disabled while inspecting this workspace."
                                                                                : "Cancel this proposed action"
                                                                        }
                                                                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-transparent border border-slate-200 dark:border-[#2a2a2a] text-xs font-semibold text-muted-foreground hover:text-[#dc2626] hover:border-[#dc2626]/40 hover:bg-[#dc2626]/5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                                                    >
                                                                        <span>Cancel</span>
                                                                    </button>
                                                                </div>
                                                                {readOnly && (
                                                                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                                                        Read-only support impersonation active —
                                                                        confirmation is disabled.
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}

                                                        {proposal.status === "Confirmed" && (
                                                            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                                                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-semibold">
                                                                    <Check className="h-3 w-3" />
                                                                    <span>Confirmed & Executed</span>
                                                                </span>

                                                                {proposal.result?.path && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleNavigateInternal(
                                                                                proposal.result!.path!
                                                                            )
                                                                        }
                                                                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3 text-xs"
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
                                                            <div className="pt-0.5">
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#dc2626]/10 text-[#dc2626] border border-[#dc2626]/25 text-[11px] font-semibold">
                                                                    Cancelled — no changes written
                                                                </span>
                                                            </div>
                                                        )}

                                                        {proposal.status === "Failed" && (
                                                            <div className="pt-0.5">
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#dc2626]/10 text-[#dc2626] border border-[#dc2626]/25 text-[11px] font-semibold">
                                                                    Execution Failed
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {isSendingChat && (
                                        <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] p-3.5 flex items-center gap-2.5 text-xs text-muted-foreground">
                                            <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A] shrink-0" />
                                            <span>
                                                Zen AI is querying live
                                                company records...
                                            </span>
                                        </div>
                                    )}

                                    {/* Graceful 503 AI Key Pending Inline Card */}
                                    {unconfiguredNotice && (
                                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2.5">
                                            <div className="flex items-start gap-2.5">
                                                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                                <div className="space-y-1 min-w-0">
                                                    <div className="text-xs font-bold uppercase tracking-[0.04em] text-amber-800 dark:text-amber-300">
                                                        Conversational LLM Key Pending
                                                    </div>
                                                    <p className="text-xs text-foreground leading-relaxed">
                                                        {unconfiguredNotice}
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                                                        Deterministic Excel (<code className="font-mono">.xlsx</code> /{" "}
                                                        <code className="font-mono">.csv</code>) and pasted BOQ pricing
                                                        against your historical quotations & catalog is ready right now.
                                                    </p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setActiveTab("boq")}
                                                className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3 text-xs"
                                            >
                                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                                <span>Switch to BOQ → Quote →</span>
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}
                            <div ref={chatEndRef} />
                        </div>

                        {/* Bottom Chat Composer */}
                        <div className="p-3 border-t border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] shrink-0">
                            <div className="flex items-end gap-2">
                                <textarea
                                    ref={composerRef}
                                    rows={2}
                                    value={chatInput}
                                    onChange={(e) => setChatInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendChat();
                                        }
                                    }}
                                    placeholder={`Ask Zen AI about ${
                                        user?.companyName || "company"
                                    } quotes, ARFs, work orders, or clients...`}
                                    className="flex-1 resize-none rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] focus:border-[#1E3A8A] dark:focus:border-white/50 focus:outline-none px-3 py-2 text-xs sm:text-[13px] text-foreground placeholder:text-muted-foreground"
                                />
                                <button
                                    type="button"
                                    onClick={() => handleSendChat()}
                                    disabled={!chatInput.trim() || isSendingChat}
                                    className="btn-vermillion inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs shrink-0"
                                    title="Send message (Enter)"
                                >
                                    {isSendingChat ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Send className="h-3.5 w-3.5" />
                                    )}
                                    <span>Send</span>
                                </button>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
                                <span>Enter to send · Shift+Enter for newline</span>
                                <span>Audited · Tenant-scoped</span>
                            </div>
                        </div>
                    </div>
                ) : (
                    /* ═══════════════════════════════════════════════════════════════════════
                       TAB 2: BOQ -> DRAFT QUOTATION HISTORICAL PRICE ESTIMATOR
                       ═══════════════════════════════════════════════════════════════════════ */
                    <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                        {/* 1. Client Selector & Project Context */}
                        <div className="rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] p-3.5 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <label className="text-[11px] font-bold uppercase tracking-[0.05em] text-foreground">
                                    1. Client & Historical Pricing Context
                                </label>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setUseCustomClientName((prev) => !prev);
                                        setSelectedSiteId("");
                                    }}
                                    className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                                >
                                    {useCustomClientName
                                        ? "Select existing client instead"
                                        : "Or type new/custom client name"}
                                </button>
                            </div>

                            {!useCustomClientName ? (
                                <div className="space-y-2">
                                    <select
                                        value={selectedCustomerId}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setSelectedCustomerId(val ? Number(val) : "");
                                            setSelectedSiteId("");
                                        }}
                                        disabled={isLoadingCustomers}
                                        className="w-full h-9 px-3 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] text-xs text-foreground focus:outline-none focus:border-[#1E3A8A] dark:focus:border-white/50"
                                    >
                                        <option value="">
                                            {isLoadingCustomers
                                                ? "Loading company clients..."
                                                : "-- Optional: Select existing client (unlocks client-specific quote rates) --"}
                                        </option>
                                        {customers.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.name}
                                                {c.isProspect ? " (Prospect)" : ""}
                                            </option>
                                        ))}
                                    </select>

                                    {filteredSites.length > 0 && (
                                        <select
                                            value={selectedSiteId}
                                            onChange={(e) =>
                                                setSelectedSiteId(e.target.value ? Number(e.target.value) : "")
                                            }
                                            className="w-full h-9 px-3 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] text-xs text-foreground focus:outline-none focus:border-[#1E3A8A] dark:focus:border-white/50"
                                        >
                                            <option value="">-- Optional: Select client site --</option>
                                            {filteredSites.map((s) => (
                                                <option key={s.id} value={s.id}>
                                                    {s.name} ({s.city})
                                                </option>
                                            ))}
                                        </select>
                                    )}

                                    <p className="text-[11px] text-muted-foreground">
                                        Rate priority: selected client&apos;s past quotes → company-wide quotes →
                                        product catalog.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    <input
                                        type="text"
                                        value={customCustomerName}
                                        onChange={(e) => setCustomCustomerName(e.target.value)}
                                        placeholder={`Type new or walk-in client name (e.g., ${countryProfile.sampleClientPlaceholder})`}
                                        className="w-full h-9 px-3 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[#1E3A8A] dark:focus:border-white/50"
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        Creates a new client / draft quotation in one step using company-wide historical
                                        rates & catalog.
                                    </p>
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                                <div className="sm:col-span-2">
                                    <label className="block text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1">
                                        Project Headline (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={quoteHeadline}
                                        onChange={(e) => setQuoteHeadline(e.target.value)}
                                        placeholder="e.g., Supply & Testing of Fire Alarm BOQ"
                                        className="w-full h-9 px-3 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[#1E3A8A] dark:focus:border-white/50"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1">
                                        Project Code
                                    </label>
                                    <input
                                        type="text"
                                        value={projectCode}
                                        onChange={(e) => setProjectCode(e.target.value)}
                                        placeholder="FPS"
                                        className="w-full h-9 px-3 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] text-xs font-semibold uppercase text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[#1E3A8A] dark:focus:border-white/50"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 2. Input Mode Switch (Upload File vs Paste BOQ Lines) */}
                        <div className="rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] p-3.5 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-foreground">
                                    2. BOQ Source Input
                                </span>
                                <div className="inline-flex p-0.5 rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-200 dark:border-[#2a2a2a]">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setBoqInputMode("file");
                                            setBoqError(null);
                                        }}
                                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                            boqInputMode === "file"
                                                ? "bg-[#1E3A8A] text-white"
                                                : "text-muted-foreground hover:text-foreground"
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
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        Paste BOQ Lines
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
                                        className={`cursor-pointer rounded-lg border-2 border-dashed p-5 text-center transition-colors bg-[#ffffff] dark:bg-[#191919] ${
                                            isDragOver
                                                ? "border-[#1E3A8A] bg-[#1E3A8A]/5"
                                                : "border-slate-300 dark:border-[#333333] hover:border-[#1E3A8A] dark:hover:border-white/40"
                                        }`}
                                    >
                                        {selectedFile ? (
                                            <div className="flex items-center justify-between gap-3 text-left">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className="h-9 w-9 rounded-lg bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                                                        <FileText className="h-4 w-4 text-[#1E3A8A]" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="text-xs font-semibold text-foreground truncate">
                                                            {selectedFile.name}
                                                        </div>
                                                        <div className="text-[11px] text-muted-foreground">
                                                            {formatFileSize(selectedFile.size)} · Click to replace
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
                                                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#dc2626] hover:bg-[#dc2626]/10 border border-transparent hover:border-[#dc2626]/30 transition-colors shrink-0"
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="flex flex-col items-center gap-1.5">
                                                <div className="h-9 w-9 rounded-lg bg-[#F8FAFC] dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] flex items-center justify-center">
                                                    <Upload className="h-4 w-4 text-[#1E3A8A]" />
                                                </div>
                                                <div className="text-xs font-semibold text-foreground">
                                                    Drop BOQ file here or click to browse
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    Supports <span className="font-semibold">.xlsx, .csv</span>{" "}
                                                    (instant spreadsheet parser) &{" "}
                                                    <span className="font-semibold">.pdf, .png, .jpg, .webp</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Helpful Note when !status?.configured and user selects PDF/image */}
                                    {status && !status.configured && isVisionFileSelected && (
                                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 flex items-start gap-2 text-[11px] text-foreground">
                                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                            <div>
                                                <span className="font-semibold">.xlsx and .csv</span> spreadsheets work
                                                immediately without an AI key, while PDF/image vision extraction
                                                requires <code className="font-mono">AI__ApiKey</code> (or use{" "}
                                                <button
                                                    type="button"
                                                    onClick={() => setBoqInputMode("text")}
                                                    className="font-semibold text-[#1E3A8A] hover:underline"
                                                >
                                                    Paste BOQ Lines
                                                </button>
                                                ).
                                            </div>
                                        </div>
                                    )}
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
                                        className="w-full rounded-lg bg-[#ffffff] dark:bg-[#191919] border border-slate-300 dark:border-[#333333] focus:border-[#1E3A8A] dark:focus:border-white/50 focus:outline-none p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground leading-relaxed"
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        Paste rows directly from Excel, CSV, or tender schedules (pipe{" "}
                                        <code className="font-mono">|</code>, tab, or comma delimited).
                                    </p>
                                </div>
                            )}

                            {/* Error Notice */}
                            {boqError && (
                                <div className="rounded-lg bg-[#dc2626]/10 border border-[#dc2626]/30 p-3 text-xs text-foreground space-y-2">
                                    <div className="flex items-start gap-2">
                                        <AlertTriangle className="h-4 w-4 text-[#dc2626] shrink-0 mt-0.5" />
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
                                            <span>Switch to Paste BOQ Lines (works immediately) →</span>
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* Primary Generate Draft Quotation CTA */}
                            <button
                                type="button"
                                onClick={handleGenerateBoqQuote}
                                disabled={!canSubmitBoq}
                                title={
                                    readOnly
                                        ? "Read-Only Support Session: Write operations are disabled while inspecting this workspace."
                                        : "Match BOQ items and create a Draft Quotation"
                                }
                                className="btn-vermillion w-full h-10 px-4 text-xs sm:text-sm inline-flex items-center justify-center gap-2"
                            >
                                {isGeneratingBoq ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                                        <span className="truncate">
                                            Matching BOQ against company historical quotes & catalog...
                                        </span>
                                    </>
                                ) : (
                                    <span>Generate Draft Quotation →</span>
                                )}
                            </button>
                        </div>

                        {/* 3. Result Summary Panel */}
                        {boqResult && (
                            <div
                                ref={boqResultRef}
                                className="rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-[#F8FAFC] dark:bg-[#141414] p-4 space-y-3.5 elevation-1"
                            >
                                {/* Quote Header & Grand Total */}
                                <div className="flex items-start justify-between gap-3 flex-wrap pb-3 border-b border-slate-200 dark:border-[#2a2a2a]">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-emerald-700 dark:text-emerald-400">
                                            Draft Quotation Ready · {boqResult.totalLines} Lines
                                        </div>
                                        <div className="text-base font-bold text-foreground tracking-[-0.02em] mt-0.5">
                                            {boqResult.quoteNumber}
                                        </div>
                                        <div className="text-xs text-muted-foreground">
                                            Client: <span className="font-medium text-foreground">{boqResult.customerName}</span>
                                        </div>
                                    </div>

                                    <div className="text-left sm:text-right">
                                        <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                                            Estimated Grand Total
                                        </div>
                                        <div className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                                            {boqResult.currency || "PKR"}{" "}
                                            {boqResult.grandTotal.toLocaleString(undefined, {
                                                maximumFractionDigits: 2,
                                            })}
                                        </div>
                                        <div className="text-[11px] text-muted-foreground tabular-nums">
                                            Sub: {boqResult.subTotal.toLocaleString()} · GST:{" "}
                                            {boqResult.gstAmount.toLocaleString()}
                                        </div>
                                    </div>
                                </div>

                                {/* 3 Provenance Metric Pills */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                                            Historical Quote Matches
                                        </span>
                                        <span className="text-sm font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
                                            {boqResult.historicalMatchedCount}
                                        </span>
                                    </div>

                                    <div className="px-3 py-2 rounded-lg bg-slate-500/10 border border-slate-500/25 flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                            Catalog Matches
                                        </span>
                                        <span className="text-sm font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                            {boqResult.catalogMatchedCount}
                                        </span>
                                    </div>

                                    <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                            Needs Price Review
                                        </span>
                                        <span className="text-sm font-bold text-amber-800 dark:text-amber-200 tabular-nums">
                                            {boqResult.unmatchedCount}
                                        </span>
                                    </div>
                                </div>

                                {/* Compact Scrollable Line-Item Preview Table */}
                                <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#2a2a2a] bg-[#ffffff] dark:bg-[#191919] custom-scrollbar">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead className="sticky top-0 z-10 bg-[#F8FAFC] dark:bg-[#1E3A8A] border-b border-slate-200 dark:border-[#2a2a2a] text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                                            <tr>
                                                <th className="px-2.5 py-2">BOQ Item</th>
                                                <th className="px-2 py-2 text-right whitespace-nowrap">Qty</th>
                                                <th className="px-2.5 py-2 text-right whitespace-nowrap">Unit Rate</th>
                                                <th className="px-2.5 py-2">Source</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#e5e7eb] dark:divide-[#2a2a2a]">
                                            {boqResult.items.map((item) => {
                                                const meta = getMatchSourceMeta(item.matchSource);
                                                const pct = formatConfidencePercent(item.confidence);
                                                const badgeClasses =
                                                    meta.tone === "emerald"
                                                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                                        : meta.tone === "slate"
                                                        ? "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25"
                                                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25";

                                                return (
                                                    <tr key={item.lineNumber} className="align-top">
                                                        <td className="px-2.5 py-2 max-w-[220px]">
                                                            <div className="font-medium text-foreground leading-snug break-words">
                                                                {item.referenceNumber ? (
                                                                    <span className="font-mono text-[10px] text-muted-foreground mr-1">
                                                                        [{item.referenceNumber}]
                                                                    </span>
                                                                ) : null}
                                                                {item.boqDescription}
                                                            </div>
                                                            {item.matchedDescription &&
                                                                item.matchedDescription !== item.boqDescription && (
                                                                    <div
                                                                        className="text-[11px] text-muted-foreground truncate mt-0.5"
                                                                        title={item.matchedDescription}
                                                                    >
                                                                        ↳ {item.matchedDescription}
                                                                    </div>
                                                                )}
                                                        </td>
                                                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap text-foreground">
                                                            {item.quantity}
                                                            {item.unit ? (
                                                                <span className="text-[10px] text-muted-foreground ml-0.5">
                                                                    {item.unit}
                                                                </span>
                                                            ) : null}
                                                        </td>
                                                        <td className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap font-semibold text-foreground">
                                                            {item.unitPrice > 0 ? (
                                                                item.unitPrice.toLocaleString(undefined, {
                                                                    maximumFractionDigits: 2,
                                                                })
                                                            ) : (
                                                                <span className="text-amber-600 dark:text-amber-400 font-medium">
                                                                    Review
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-2.5 py-2 whitespace-nowrap">
                                                            <span
                                                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${badgeClasses}`}
                                                            >
                                                                {meta.label}
                                                            </span>
                                                            {(item.sourceReference || pct !== null) && (
                                                                <div className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">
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

                                {/* Open Draft in Quotation Editor CTA */}
                                <button
                                    type="button"
                                    onClick={() =>
                                        handleNavigateInternal(
                                            boqResult.editPath || `/quotations/edit/${boqResult.quotationId}`
                                        )
                                    }
                                    className="btn-vermillion w-full h-10 px-4 text-xs sm:text-sm inline-flex items-center justify-center gap-2"
                                >
                                    <span>Open Draft in Quotation Editor →</span>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </aside>
        </div>
    );
};

export default ZenCopilotDrawer;
