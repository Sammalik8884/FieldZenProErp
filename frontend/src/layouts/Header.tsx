import { useState, useEffect, useRef, useMemo } from "react";
import { Bell, Search, Menu, ChevronRight, Check, Sparkles, Wifi, WifiOff, RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { notificationService, NotificationDto } from "../services/notificationService";
import { useAuth } from "../auth/AuthContext";
import { useSync } from "../contexts/SyncContext";
import { findNavContextByPath } from "../components/navigation/navRegistry";
import toast from "react-hot-toast";

interface HeaderProps {
    onMenuClick: () => void;
}

export const Header = ({ onMenuClick }: HeaderProps) => {
    const navigate = useNavigate();
    const location = useLocation();
    const { hasRole, hasCapability, isModuleEnabled } = useAuth();
    const { isOnline, pendingCount, isSyncing, toggleOfflineMode, forceSync } = useSync();

    // Notification State
    const [notifications, setNotifications] = useState<NotificationDto[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [showNotifDropdown, setShowNotifDropdown] = useState(false);

    const notifRef = useRef<HTMLDivElement>(null);

    const navContext = useMemo(() => findNavContextByPath(location.pathname), [location.pathname]);
    const aiCopilotEnabled = isModuleEnabled("ai_copilot");

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
                setShowNotifDropdown(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const fetchNotifications = async () => {
        try {
            const unread = await notificationService.getUnread();
            setNotifications(unread);
            setUnreadCount(unread.length);
        } catch (error) {
            console.error("Failed to fetch notifications:", error);
        }
    };

    useEffect(() => {
        fetchNotifications();
        const intervalId = setInterval(fetchNotifications, 60000);
        return () => clearInterval(intervalId);
    }, []);

    const handleNotificationClick = (notif: NotificationDto) => {
        setShowNotifDropdown(false);
        if (notif.type === "WorkOrder") {
            if (notif.targetId) {
                navigate(`/job/${notif.targetId}`);
            } else {
                navigate("/work-orders");
            }
        } else if (
            notif.type === "Assignment" ||
            notif.type === "BOQ" ||
            notif.type === "success" ||
            notif.type === "error" ||
            notif.type === "Quotation" ||
            notif.title.includes("Quotation")
        ) {
            navigate("/sales/boq-portal");
        } else if (notif.type === "ARF_EXCEPTION" || notif.title.includes("Exception Request")) {
            navigate("/arf-exceptions");
        } else if (
            notif.type === "ARF" ||
            notif.type === "ArfReleased" ||
            notif.title.includes("Amount Request") ||
            notif.title.includes("Amount Released") ||
            notif.title.includes("ARF")
        ) {
            if (hasRole(["Accounts Head"]) || hasCapability("accounts.access")) {
                navigate("/accounts/arf-dashboard");
            } else {
                navigate("/amount-request");
            }
        } else if (notif.type === "IncidentRecord" || notif.title.includes("Incident")) {
            navigate("/project-documents?tab=incidents");
        } else {
            navigate("/dashboard");
        }
    };

    const handleMarkOneRead = async (e: React.MouseEvent, notifId: number) => {
        e.stopPropagation();
        try {
            await notificationService.markAsRead(notifId);
            setUnreadCount((prev) => Math.max(0, prev - 1));
            setNotifications((prev) => prev.filter((n) => n.id !== notifId));
        } catch {
            toast.error("Failed to mark as read");
        }
    };

    const handleMarkAllRead = async () => {
        try {
            await notificationService.markAllAsRead();
            setUnreadCount(0);
            setNotifications([]);
            toast.success("All notifications marked as read");
        } catch {
            toast.error("Failed to mark all as read");
        }
    };

    const openCommandPalette = () => {
        window.dispatchEvent(new CustomEvent("fzp:open-command-palette"));
    };

    const openZenAi = () => {
        window.dispatchEvent(new CustomEvent("fzp:open-zen-ai"));
    };

    return (
        <header className="h-14 border-b border-border bg-card sticky top-0 z-40 flex items-center px-3.5 sm:px-5 md:px-6 lg:px-7">
            <div className="w-full max-w-[1440px] mx-auto flex items-center justify-between gap-2.5 sm:gap-3">
            {/* Left: Mobile/Sidebar Toggle + Desktop Breadcrumb + Command Trigger Bar */}
            <div className="flex flex-1 items-center gap-2 sm:gap-3.5 min-w-0">
                <button
                    type="button"
                    onClick={onMenuClick}
                    className="h-9 w-9 min-w-[36px] inline-flex items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-secondary transition-colors shrink-0"
                    title="Toggle Sidebar"
                    aria-label="Toggle Sidebar"
                >
                    <Menu className="h-4 w-4 shrink-0" />
                </button>

                {/* Desktop Section Breadcrumb */}
                {navContext && (
                    <div className="hidden xl:flex items-center gap-1.5 text-xs text-muted-foreground shrink-0 select-none">
                        <span className="font-medium text-muted-foreground">{navContext.group.label}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" />
                        <span className="font-semibold text-foreground">{navContext.item.label}</span>
                    </div>
                )}

                {/* Orderful 8px Command Trigger Bar */}
                <button
                    type="button"
                    onClick={openCommandPalette}
                    className="flex items-center justify-between gap-3 w-full max-w-md h-9 px-3 rounded-lg bg-background border border-input hover:border-muted-foreground/40 text-left text-xs sm:text-sm text-muted-foreground transition-colors group"
                    title="Open Command Palette (Ctrl+K)"
                >
                    <span className="flex items-center gap-2 min-w-0">
                        <Search className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
                        <span className="truncate">Search modules, quotes, ARFs, clients...</span>
                    </span>
                    <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-card border border-border text-[10px] font-semibold text-muted-foreground shrink-0">
                        Ctrl K
                    </kbd>
                </button>
            </div>

            {/* Right: Offline Mode Control, Zen AI Copilot & Notifications */}
            <div className="flex items-center gap-2 shrink-0">
                <button
                    type="button"
                    onClick={() => {
                        if (!isOnline) {
                            toggleOfflineMode(false);
                        } else if (pendingCount > 0) {
                            forceSync();
                        } else {
                            toggleOfflineMode(true);
                        }
                    }}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                        !isOnline
                            ? "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
                            : pendingCount > 0
                            ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-blue-100"
                            : "bg-card border-border text-slate-700 hover:bg-secondary"
                    }`}
                    title={
                        !isOnline
                            ? "Working Offline — click to reconnect and sync saved updates"
                            : pendingCount > 0
                            ? "Click to sync saved offline updates now"
                            : "Online & synced — click to switch into Offline Mode"
                    }
                >
                    {isSyncing ? (
                        <RefreshCw className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />
                    ) : !isOnline ? (
                        <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                    ) : (
                        <Wifi className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    )}
                    <span className="hidden sm:inline">
                        {isSyncing
                            ? "Syncing..."
                            : !isOnline
                            ? `Offline Mode${pendingCount > 0 ? ` (${pendingCount} saved)` : ""}`
                            : pendingCount > 0
                            ? `Sync Now (${pendingCount})`
                            : "Offline Ready"}
                    </span>
                </button>

                {aiCopilotEnabled && (
                    <button
                        type="button"
                        onClick={openZenAi}
                        className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 hover:border-primary/40 text-xs font-extrabold transition-colors"
                        title="Open Zen AI Copilot (Ctrl+J)"
                    >
                        <Sparkles className="h-4 w-4 text-orange-500 shrink-0" />
                        <span>Ask Zen AI</span>
                        <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600">
                            Ctrl J
                        </kbd>
                    </button>
                )}

                <div className="relative" ref={notifRef}>
                    <button
                        type="button"
                        onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                        className="relative h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        title="Notifications"
                        aria-label="Notifications"
                    >
                        <Bell className="h-4 w-4" />
                        {unreadCount > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-orange-500 text-[10px] font-extrabold text-white border border-card">
                                {unreadCount > 9 ? "9+" : unreadCount}
                            </span>
                        )}
                    </button>

                    {/* Notification Dropdown */}
                    {showNotifDropdown && (
                        <div className="absolute right-0 top-full mt-2 w-80 md:w-96 bg-card border border-border rounded-lg elevation-2 overflow-hidden z-50 flex flex-col max-h-[420px]">
                            <div className="px-4 py-3 border-b border-border flex justify-between items-center bg-background/60">
                                <div className="flex items-center gap-2">
                                    <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-foreground">
                                        Notifications
                                    </h3>
                                    {unreadCount > 0 && (
                                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-secondary text-foreground border border-border">
                                            {unreadCount}
                                        </span>
                                    )}
                                </div>
                                {unreadCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleMarkAllRead}
                                        className="text-xs font-medium text-primary hover:underline transition-colors"
                                    >
                                        Mark all read
                                    </button>
                                )}
                            </div>

                            <div className="overflow-y-auto flex-1 p-1.5 space-y-1 custom-scrollbar">
                                {notifications.length > 0 ? (
                                    notifications.map((notif) => (
                                        <div
                                            key={notif.id}
                                            className="w-full text-left p-2.5 hover:bg-secondary/70 rounded-lg transition-colors flex items-start gap-2 relative group"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => handleNotificationClick(notif)}
                                                className="flex-1 text-left flex flex-col gap-1 min-w-0"
                                            >
                                                <div className="flex justify-between items-start w-full gap-2">
                                                    <span className="font-semibold text-xs text-foreground truncate">
                                                        {notif.title}
                                                    </span>
                                                    <span className="text-[10px] text-muted-foreground whitespace-nowrap shrink-0">
                                                        {new Date(notif.createdAt).toLocaleDateString()}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-muted-foreground line-clamp-2">
                                                    {notif.message}
                                                </p>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => handleMarkOneRead(e, notif.id)}
                                                className="shrink-0 mt-0.5 p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background border border-transparent hover:border-border transition-colors opacity-0 group-hover:opacity-100"
                                                title="Mark as read"
                                            >
                                                <Check className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    ))
                                ) : (
                                    <div className="py-10 text-center flex flex-col items-center text-muted-foreground">
                                        <Bell className="h-6 w-6 mb-2 opacity-30" />
                                        <p className="text-xs font-medium">All caught up — no unread alerts</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            </div>
        </header>
    );
};
