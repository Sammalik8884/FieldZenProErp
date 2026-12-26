import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import {
    LogOut,
    X,
    Lock,
    Star,
    Search,
    ChevronDown,
    ChevronRight,
    PanelLeftClose,
    PanelLeftOpen,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { apiClient } from "../services/apiClient";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import {
    getVisibleNavGroups,
    findNavContextByPath,
    getFavoritePageHrefs,
    toggleFavoritePage,
    resolveNavItemHref,
    isNavItemActive,
    matchesFuzzyQuery,
    normalizeWorkspaceCounters,
    SIDEBAR_COLLAPSED_STORAGE_KEY,
    SIDEBAR_GROUPS_STORAGE_KEY,
    type WorkspaceCounters,
    type NavItemConfig,
    type NavGroupConfig,
    type CounterKey,
} from "../components/navigation/navRegistry";

function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

function readPersistedCollapsed(): boolean {
    if (typeof window === "undefined") return false;
    try {
        const stored = localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
        if (stored === "1") return true;
        if (stored === "0") return false;
    } catch {
        // Ignore
    }
    return window.innerWidth >= 1024 && window.innerWidth < 1380;
}

function readPersistedExpandedGroups(activeGroupId?: string): Record<string, boolean> {
    if (typeof window === "undefined") {
        return activeGroupId ? { [activeGroupId]: true } : { overview: true };
    }
    try {
        const raw = localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                return activeGroupId ? { ...parsed, [activeGroupId]: true } : parsed;
            }
        }
    } catch {
        // Ignore parse failures
    }
    return activeGroupId ? { [activeGroupId]: true } : { overview: true };
}

export const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
    const { logout, user, hasRole, hasCapability, hasFeature, isModuleEnabled } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    const [filterQuery, setFilterQuery] = useState("");
    const [isCollapsed, setIsCollapsed] = useState<boolean>(() => readPersistedCollapsed());
    const [favoriteHrefs, setFavoriteHrefs] = useState<string[]>(() => getFavoritePageHrefs());
    const [counters, setCounters] = useState<WorkspaceCounters>({});

    const activeContext = useMemo(() => findNavContextByPath(location.pathname), [location.pathname]);
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
        readPersistedExpandedGroups(activeContext?.group.id)
    );

    const auth = useMemo(
        () => ({ hasRole, hasCapability, hasFeature, isModuleEnabled }),
        [hasRole, hasCapability, hasFeature, isModuleEnabled]
    );

    const brandName = user?.companyName?.trim() || "FzpERP";
    const brandInitials = user?.companyName?.trim()
        ? user.companyName
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() || "")
              .join("") || "FZ"
        : "FZ";

    // Auto-expand the group containing the active route whenever pathname changes
    useEffect(() => {
        if (activeContext?.group.id) {
            setExpandedGroups((prev) => {
                if (prev[activeContext.group.id]) return prev;
                const next = { ...prev, [activeContext.group.id]: true };
                try {
                    localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify(next));
                } catch {
                    // Ignore
                }
                return next;
            });
        }
    }, [activeContext?.group.id]);

    // Sync favorites & header rail toggle events across Command Palette, Header & Sidebar
    useEffect(() => {
        const onFavoritesChanged = () => setFavoriteHrefs(getFavoritePageHrefs());
        const onToggleRail = () => {
            setIsCollapsed((prev) => {
                const next = !prev;
                try {
                    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
                } catch {
                    // Ignore
                }
                return next;
            });
        };
        const onResize = () => {
            try {
                if (localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) !== null) return;
            } catch {
                // Ignore
            }
            setIsCollapsed(window.innerWidth >= 1024 && window.innerWidth < 1380);
        };
        window.addEventListener("fzp:favorites-changed", onFavoritesChanged);
        window.addEventListener("fzp:toggle-rail", onToggleRail);
        window.addEventListener("resize", onResize);
        return () => {
            window.removeEventListener("fzp:favorites-changed", onFavoritesChanged);
            window.removeEventListener("fzp:toggle-rail", onToggleRail);
            window.removeEventListener("resize", onResize);
        };
    }, []);

    // Fetch live pending work counters every 90s (tolerant fallback if endpoint unavailable)
    useEffect(() => {
        let mounted = true;
        const fetchCounters = async () => {
            const res = await apiClient.get("/company/counters").catch(() => null);
            if (mounted && res?.data) {
                setCounters(normalizeWorkspaceCounters(res.data));
            }
        };
        fetchCounters();
        const intervalId = setInterval(fetchCounters, 90000);
        return () => {
            mounted = false;
            clearInterval(intervalId);
        };
    }, []);

    const toggleCollapseRail = () => {
        setIsCollapsed((prev) => {
            const next = !prev;
            try {
                localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
            } catch {
                // Ignore
            }
            return next;
        });
    };

    const toggleGroup = (groupId: string) => {
        setExpandedGroups((prev) => {
            const next = { ...prev, [groupId]: !prev[groupId] };
            try {
                localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify(next));
            } catch {
                // Ignore
            }
            return next;
        });
    };

    const handleToggleFavorite = (e: React.MouseEvent, href: string) => {
        e.preventDefault();
        e.stopPropagation();
        const updated = toggleFavoritePage(href);
        setFavoriteHrefs(updated);
    };

    const visibleGroups = useMemo(() => getVisibleNavGroups(auth), [auth]);

    const favoriteItems = useMemo(() => {
        if (!favoriteHrefs.length) return [];
        const allVisible = visibleGroups.flatMap((g) => g.items);
        return favoriteHrefs
            .map((href) => allVisible.find((i) => i.href === href))
            .filter((i): i is NavItemConfig => Boolean(i));
    }, [favoriteHrefs, visibleGroups]);

    const trimmedFilter = filterQuery.trim();

    const filteredGroups = useMemo(() => {
        if (!trimmedFilter) return visibleGroups;
        return visibleGroups
            .map((group) => ({
                ...group,
                items: group.items.filter((item) =>
                    matchesFuzzyQuery(trimmedFilter, [item.label, group.label, item.href], item.keywords)
                ),
            }))
            .filter((group) => group.items.length > 0);
    }, [visibleGroups, trimmedFilter]);

    const getItemCounter = (item: NavItemConfig): number => {
        if (!item.counterKey) return 0;
        return counters[item.counterKey] || 0;
    };

    const getGroupCounter = (group: NavGroupConfig): number => {
        const seenKeys = new Set<CounterKey>();
        let sum = 0;
        for (const item of group.items) {
            if (item.counterKey && !seenKeys.has(item.counterKey)) {
                seenKeys.add(item.counterKey);
                sum += counters[item.counterKey] || 0;
            }
        }
        return sum;
    };

    const closeOnMobile = () => {
        if (isOpen && typeof window !== "undefined" && window.innerWidth < 1024) {
            onClose();
        }
    };

    const renderNavItem = (item: NavItemConfig, keyPrefix: string) => {
        const Icon = item.icon;
        const resolvedHref = resolveNavItemHref(item, auth);
        const isActive = isNavItemActive(item, location.pathname, resolvedHref);
        const isLocked = item.requiredFeature ? !hasFeature(item.requiredFeature) : false;
        const isFavorite = favoriteHrefs.includes(item.href);
        const count = getItemCounter(item);
        const isUrgentCounter =
            item.counterKey === "pendingArfExceptions" || item.counterKey === "pendingArfs";

        if (isLocked) {
            return (
                <button
                    key={`${keyPrefix}-${item.id}`}
                    type="button"
                    onClick={() => {
                        closeOnMobile();
                        navigate("/subscription/plans");
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-muted-foreground/60 hover:bg-secondary/60 hover:text-muted-foreground transition-colors"
                    title={`${item.label} — Upgrade to Pro to unlock`}
                >
                    <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0 opacity-60" />
                        <span className="truncate">{item.label}</span>
                    </span>
                    <Lock className="h-3 w-3 text-muted-foreground/70 shrink-0" />
                </button>
            );
        }

        return (
            <div key={`${keyPrefix}-${item.id}`} className="relative group/navitem">
                <NavLink
                    to={resolvedHref}
                    onClick={closeOnMobile}
                    className={cn(
                        "relative flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors",
                        isActive
                            ? "bg-blue-50 text-primary border border-blue-200 font-bold"
                            : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 font-medium border border-transparent"
                    )}
                >
                    <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                            className={cn(
                                "h-4 w-4 shrink-0 transition-colors",
                                isActive ? "text-primary" : "text-muted-foreground group-hover/navitem:text-foreground"
                            )}
                        />
                        <span className="truncate">{item.label}</span>
                    </span>

                    <span className="flex items-center gap-1 shrink-0">
                        {count > 0 && (
                            <span
                                className={cn(
                                    "inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded text-[10px] font-bold leading-none",
                                    isUrgentCounter
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-secondary text-foreground border border-border"
                                )}
                            >
                                {count > 99 ? "99+" : count}
                            </span>
                        )}
                        <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => handleToggleFavorite(e, item.href)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                    handleToggleFavorite(e as unknown as React.MouseEvent, item.href);
                                }
                            }}
                            title={isFavorite ? "Unpin from Favorites" : "Pin to Favorites"}
                            className={cn(
                                "p-0.5 rounded hover:bg-background/80 transition-opacity",
                                isFavorite
                                    ? "opacity-100 text-primary"
                                    : "opacity-0 group-hover/navitem:opacity-100 text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <Star className={cn("h-3 w-3", isFavorite && "fill-primary")} />
                        </span>
                    </span>
                </NavLink>
            </div>
        );
    };

    return (
        <aside
            className={cn(
                "fixed lg:relative inset-y-0 left-0 z-50 flex flex-col bg-card border-r border-border text-foreground transition-all duration-200 ease-out h-full shrink-0 select-none",
                isCollapsed ? "w-64 lg:w-16" : "w-64",
                isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
            )}
            aria-label="Workspace Navigation"
        >
            {/* Brand Header */}
            <div
                className={cn(
                    "h-14 px-3.5 flex items-center border-b border-border shrink-0",
                    isCollapsed ? "justify-between lg:justify-center" : "justify-between"
                )}
            >
                <button
                    type="button"
                    onClick={() => {
                        closeOnMobile();
                        navigate("/dashboard");
                    }}
                    className={cn(
                        "flex items-center gap-2.5 min-w-0 text-left",
                        isCollapsed && "lg:hidden"
                    )}
                    title={brandName}
                >
                    <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-white font-extrabold text-xs tracking-tight shrink-0 shadow-xs">
                        {brandInitials}
                    </div>
                    <div className="leading-tight min-w-0">
                        <span className="text-[15px] font-extrabold tracking-tight block truncate">
                            <span className="text-primary">Fzp</span>
                            <span className="text-orange-500">ERP</span>
                        </span>
                        {user?.companyName?.trim() && (
                            <span className="text-[10.5px] font-bold text-slate-500 block truncate max-w-[135px]">
                                {brandName}
                            </span>
                        )}
                    </div>
                </button>

                {/* Desktop Rail Toggle */}
                <button
                    type="button"
                    onClick={toggleCollapseRail}
                    className="hidden lg:inline-flex p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors shrink-0"
                    title={isCollapsed ? "Expand sidebar" : "Collapse to icon rail"}
                    aria-label={isCollapsed ? "Expand sidebar" : "Collapse to icon rail"}
                >
                    {isCollapsed ? (
                        <PanelLeftOpen className="h-4 w-4" />
                    ) : (
                        <PanelLeftClose className="h-4 w-4" />
                    )}
                </button>

                {/* Mobile Close Button */}
                <button
                    type="button"
                    onClick={onClose}
                    className="lg:hidden p-1.5 text-muted-foreground hover:bg-secondary rounded-lg transition-colors"
                    aria-label="Close navigation"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Quick Menu Filter (Expanded Mode) */}
            <div className={cn("px-3 pt-2.5 pb-1.5 shrink-0", isCollapsed && "lg:hidden")}>
                <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                    <input
                        type="text"
                        value={filterQuery}
                        onChange={(e) => setFilterQuery(e.target.value)}
                        placeholder="Filter menu..."
                        aria-label="Filter sidebar menu"
                        className="w-full h-8 bg-background border border-input rounded-lg pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/40 transition-colors"
                    />
                    {filterQuery && (
                        <button
                            type="button"
                            onClick={() => setFilterQuery("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            aria-label="Clear filter"
                        >
                            <X className="h-3 w-3" />
                        </button>
                    )}
                </div>
            </div>

            {/* ── DESKTOP COMPACT ICON RAIL (lg+ when collapsed) ──────────────── */}
            {isCollapsed && (
                <nav className="hidden lg:flex flex-1 flex-col items-center py-2.5 px-1.5 gap-1 overflow-y-auto custom-scrollbar">
                    <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent("fzp:open-command-palette"))}
                        className="w-10 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        title="Quick Search & Command Palette (Ctrl+K)"
                    >
                        <Search className="h-4 w-4" />
                    </button>

                    {favoriteItems.length > 0 && (
                        <>
                            <div className="w-6 h-px bg-border my-1" />
                            {favoriteItems.map((item) => {
                                const Icon = item.icon;
                                const resolvedHref = resolveNavItemHref(item, auth);
                                const isActive = isNavItemActive(item, location.pathname, resolvedHref);
                                return (
                                    <NavLink
                                        key={`rail-fav-${item.id}`}
                                        to={resolvedHref}
                                        title={`★ ${item.label}`}
                                        className={cn(
                                            "relative w-10 h-9 rounded-lg flex items-center justify-center transition-colors",
                                            isActive
                                                ? "bg-blue-50 text-primary border border-blue-200"
                                                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                                        )}
                                    >
                                        <Icon className="h-4 w-4" />
                                    </NavLink>
                                );
                            })}
                        </>
                    )}

                    <div className="w-6 h-px bg-border my-1" />

                    {visibleGroups.map((group) => {
                        const GroupIcon = group.icon;
                        const isGroupActive = activeContext?.group.id === group.id;
                        const groupCount = getGroupCounter(group);

                        return (
                            <button
                                key={`rail-group-${group.id}`}
                                type="button"
                                onClick={() => {
                                    if (group.items.length === 1) {
                                        const onlyItem = group.items[0];
                                        const locked = onlyItem.requiredFeature
                                            ? !hasFeature(onlyItem.requiredFeature)
                                            : false;
                                        navigate(
                                            locked
                                                ? "/subscription/plans"
                                                : resolveNavItemHref(onlyItem, auth)
                                        );
                                    } else {
                                        setIsCollapsed(false);
                                        try {
                                            localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, "0");
                                        } catch {
                                            // Ignore
                                        }
                                        setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
                                    }
                                }}
                                title={`${group.label}${groupCount > 0 ? ` (${groupCount} pending)` : ""}`}
                                className={cn(
                                    "relative w-10 h-9 rounded-lg flex items-center justify-center transition-colors",
                                    isGroupActive
                                        ? "bg-blue-50 text-primary border border-blue-200"
                                        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                                )}
                            >
                                <GroupIcon className="h-4 w-4" />
                                {groupCount > 0 && (
                                    <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" />
                                )}
                            </button>
                        );
                    })}
                </nav>
            )}

            {/* ── EXPANDED 8-GROUP NAVIGATION ────────────────────────────────── */}
            <nav
                className={cn(
                    "flex-1 px-2.5 py-2 space-y-2 overflow-y-auto custom-scrollbar",
                    isCollapsed && "lg:hidden"
                )}
            >
                {/* Pinned Favorites Section */}
                {!trimmedFilter && favoriteItems.length > 0 && (
                    <div className="pb-2 border-b border-border/70">
                        <div className="px-2.5 pb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                            <span className="flex items-center gap-1.5">
                                <Star className="h-3 w-3 text-primary fill-primary" />
                                <span>Favorites</span>
                            </span>
                            <span className="text-[10px] text-muted-foreground/70">{favoriteItems.length}</span>
                        </div>
                        <div className="space-y-0.5">
                            {favoriteItems.map((item) => renderNavItem(item, "fav"))}
                        </div>
                    </div>
                )}

                {/* Empty Filter State */}
                {filteredGroups.length === 0 && (
                    <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                        No menu items match "{trimmedFilter}"
                    </div>
                )}

                {/* 8 Logical Collapsible Groups */}
                {filteredGroups.map((group) => {
                    const GroupIcon = group.icon;
                    const isOpenGroup = Boolean(trimmedFilter) || Boolean(expandedGroups[group.id]);
                    const isGroupActive = activeContext?.group.id === group.id;
                    const groupCount = getGroupCounter(group);

                    return (
                        <div key={group.id} className="space-y-0.5">
                            <button
                                type="button"
                                onClick={() => toggleGroup(group.id)}
                                aria-expanded={isOpenGroup}
                                className={cn(
                                    "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-[0.04em] transition-colors",
                                    isGroupActive
                                        ? "text-foreground bg-secondary/50"
                                        : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                                )}
                            >
                                <span className="flex items-center gap-2 min-w-0">
                                    <GroupIcon
                                        className={cn(
                                            "h-3.5 w-3.5 shrink-0",
                                            isGroupActive ? "text-primary" : "text-muted-foreground"
                                        )}
                                    />
                                    <span className="truncate">{group.label}</span>
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0">
                                    {groupCount > 0 && (
                                        <span className="inline-flex items-center justify-center min-w-[18px] h-[17px] px-1 rounded text-[10px] font-bold bg-primary/12 text-primary border border-primary/25">
                                            {groupCount > 99 ? "99+" : groupCount}
                                        </span>
                                    )}
                                    {isOpenGroup ? (
                                        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/80" />
                                    ) : (
                                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/80" />
                                    )}
                                </span>
                            </button>

                            {isOpenGroup && (
                                <div className="pl-2 space-y-0.5 border-l border-border/80 ml-3.5 mt-0.5">
                                    {group.items.map((item) => renderNavItem(item, group.id))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </nav>

            {/* Footer: User Identity & Sign Out */}
            <div className="p-3 border-t border-border shrink-0 bg-card">
                <div
                    className={cn(
                        "flex items-center gap-2.5 mb-2.5",
                        isCollapsed ? "lg:justify-center lg:mb-2" : "px-1"
                    )}
                >
                    <div
                        className="h-8 w-8 rounded-full bg-blue-100 border border-blue-200 flex items-center justify-center shrink-0"
                        title={`${user?.fullName || "User"} (${user?.email || ""})`}
                    >
                        <span className="text-primary font-extrabold text-xs">
                            {user?.fullName?.[0]?.toUpperCase() || "U"}
                        </span>
                    </div>
                    <div className={cn("flex flex-col min-w-0", isCollapsed && "lg:hidden")}>
                        <span className="text-xs font-semibold text-foreground truncate">
                            {user?.fullName || "User"}
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate">
                            {user?.roles?.[0] || user?.email}
                        </span>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={logout}
                    title="Sign out"
                    className={cn(
                        "w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/5 transition-colors text-xs font-medium",
                        isCollapsed && "lg:px-0"
                    )}
                >
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                    <span className={cn(isCollapsed && "lg:hidden")}>Sign out</span>
                </button>
            </div>
        </aside>
    );
};
