import React, { useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import { useNavigate } from "react-router-dom";
import {
    Search,
    Loader2,
    CornerDownLeft,
    Clock,
    Star,
    Lock,
    ArrowUpRight,
    FileSearch,
} from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { searchService, GlobalSearchDto } from "../../services/searchService";
import {
    getVisibleNavGroups,
    getVisibleQuickActions,
    getRecentNavItems,
    getFavoritePageHrefs,
    resolveNavItemHref,
    matchesFuzzyQuery,
    NavItemConfig,
    QuickActionConfig,
} from "./navRegistry";

export const CommandPalette: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [liveResults, setLiveResults] = useState<GlobalSearchDto[]>([]);
    const [isSearchingLive, setIsSearchingLive] = useState(false);
    const [favoriteHrefs, setFavoriteHrefs] = useState<string[]>(() => getFavoritePageHrefs());

    const navigate = useNavigate();
    const { hasRole, hasCapability, hasFeature, isModuleEnabled } = useAuth();

    const auth = useMemo(
        () => ({ hasRole, hasCapability, hasFeature, isModuleEnabled }),
        [hasRole, hasCapability, hasFeature, isModuleEnabled]
    );

    // Global keyboard shortcuts (Ctrl/Cmd+K for palette, Ctrl/Cmd+J for Zen* AI Copilot) & custom event trigger
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((prev) => !prev);
            } else if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "j" || e.key === ".")) {
                if (isModuleEnabled("ai_copilot") && !e.defaultPrevented) {
                    e.preventDefault();
                    setOpen(false);
                    window.dispatchEvent(new CustomEvent("fzp:open-zen-ai", { detail: { toggle: true } }));
                }
            } else if (e.key === "Escape" && open) {
                e.preventDefault();
                setOpen(false);
            }
        };

        const onOpenEvent = () => setOpen(true);
        const onFavoritesChanged = () => setFavoriteHrefs(getFavoritePageHrefs());

        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("fzp:open-command-palette", onOpenEvent);
        window.addEventListener("fzp:favorites-changed", onFavoritesChanged);

        return () => {
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("fzp:open-command-palette", onOpenEvent);
            window.removeEventListener("fzp:favorites-changed", onFavoritesChanged);
        };
    }, [open, isModuleEnabled]);

    // Reset state on close
    useEffect(() => {
        if (!open) {
            setQuery("");
            setLiveResults([]);
            setIsSearchingLive(false);
        } else {
            setFavoriteHrefs(getFavoritePageHrefs());
        }
    }, [open]);

    // 180ms debounced live workspace search when query >= 2 chars
    useEffect(() => {
        if (!open) return;
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            setLiveResults([]);
            setIsSearchingLive(false);
            return;
        }

        let cancelled = false;
        setIsSearchingLive(true);

        const timer = setTimeout(async () => {
            try {
                const res = await searchService.search(trimmed);
                if (!cancelled) {
                    setLiveResults(Array.isArray(res) ? res.slice(0, 10) : []);
                }
            } catch {
                if (!cancelled) {
                    setLiveResults([]);
                }
            } finally {
                if (!cancelled) {
                    setIsSearchingLive(false);
                }
            }
        }, 180);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [query, open]);

    const visibleGroups = useMemo(() => getVisibleNavGroups(auth), [auth]);
    const visibleQuickActions = useMemo(() => getVisibleQuickActions(auth), [auth]);
    const recentItems = useMemo(() => (open ? getRecentNavItems(auth) : []), [auth, open]);

    const favoriteItems = useMemo(() => {
        if (!favoriteHrefs.length) return [];
        const allVisible = visibleGroups.flatMap((g) => g.items);
        return favoriteHrefs
            .map((href) => allVisible.find((i) => i.href === href))
            .filter((i): i is NavItemConfig => Boolean(i));
    }, [favoriteHrefs, visibleGroups]);

    const filteredQuickActions = useMemo(
        () =>
            visibleQuickActions.filter((qa) =>
                matchesFuzzyQuery(query, [qa.label, qa.description, qa.href], qa.keywords)
            ),
        [visibleQuickActions, query]
    );

    const filteredGroups = useMemo(
        () =>
            visibleGroups
                .map((group) => ({
                    ...group,
                    items: group.items.filter((item) =>
                        matchesFuzzyQuery(query, [item.label, item.groupLabel, item.href], item.keywords)
                    ),
                }))
                .filter((group) => group.items.length > 0),
        [visibleGroups, query]
    );

    const handleSelectNavItem = (item: NavItemConfig) => {
        const isLocked = item.requiredFeature ? !hasFeature(item.requiredFeature) : false;
        setOpen(false);
        if (isLocked) {
            navigate("/subscription/plans");
            return;
        }
        navigate(resolveNavItemHref(item, auth));
    };

    const handleSelectQuickAction = (qa: QuickActionConfig) => {
        setOpen(false);
        if (qa.customEvent) {
            window.dispatchEvent(new CustomEvent(qa.customEvent, { detail: { open: true } }));
            return;
        }
        if (qa.href) {
            navigate(qa.href);
        }
    };

    const handleSelectLiveRecord = (rec: GlobalSearchDto) => {
        setOpen(false);
        navigate(rec.path);
    };

    if (!open) return null;

    const trimmedQuery = query.trim();
    const hasAnyMatches =
        liveResults.length > 0 ||
        isSearchingLive ||
        filteredQuickActions.length > 0 ||
        filteredGroups.length > 0 ||
        (!trimmedQuery && (recentItems.length > 0 || favoriteItems.length > 0));

    return (
        <div
            className="fixed inset-0 z-[100] flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-[2px]"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Workspace Command Palette"
        >
            <div className="w-full max-w-2xl bg-card text-card-foreground border border-border rounded-lg overflow-hidden elevation-2">
                <Command label="Command Deck" shouldFilter={false} loop className="flex flex-col w-full">
                    {/* Input Bar */}
                    <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card">
                        {isSearchingLive ? (
                            <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                        ) : (
                            <Search className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                        <Command.Input
                            autoFocus
                            value={query}
                            onValueChange={setQuery}
                            placeholder="Jump to module, run action, or search quotes, ARFs, clients, sites..."
                            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery("")}
                                className="text-[11px] font-medium text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded border border-border"
                            >
                                Clear
                            </button>
                        )}
                        <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground bg-background border border-border rounded">
                            ESC
                        </kbd>
                    </div>

                    {/* Results List */}
                    <Command.List className="max-h-[62vh] overflow-y-auto p-2 custom-scrollbar">
                        {!hasAnyMatches && (
                            <div className="py-10 px-4 text-center">
                                <FileSearch className="h-7 w-7 mx-auto text-muted-foreground/50 mb-2" />
                                <p className="text-sm font-medium text-foreground">
                                    No modules or records match "{trimmedQuery}"
                                </p>
                                <p className="text-xs text-muted-foreground mt-1">
                                    Try searching by quote number, client name, site, ARF ID, or module keyword.
                                </p>
                            </div>
                        )}

                        {/* 1. Live Workspace Records */}
                        {trimmedQuery.length >= 2 && (isSearchingLive || liveResults.length > 0) && (
                            <Command.Group heading="Live Workspace Records">
                                {liveResults.map((rec) => (
                                    <Command.Item
                                        key={`live-${rec.type}-${rec.id}`}
                                        value={`live-${rec.type}-${rec.id}-${rec.title}`}
                                        onSelect={() => handleSelectLiveRecord(rec)}
                                    >
                                        <ArrowUpRight className="h-4 w-4 text-muted-foreground shrink-0" />
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-foreground truncate">
                                                    {rec.title}
                                                </span>
                                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-secondary text-secondary-foreground border border-border shrink-0">
                                                    {rec.type}
                                                </span>
                                            </div>
                                            {rec.subtitle && (
                                                <p className="text-xs text-muted-foreground truncate mt-0.5">
                                                    {rec.subtitle}
                                                </p>
                                            )}
                                        </div>
                                        <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                                    </Command.Item>
                                ))}
                                {isSearchingLive && liveResults.length === 0 && (
                                    <div className="px-3 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                                        <span>Querying workspace records...</span>
                                    </div>
                                )}
                            </Command.Group>
                        )}

                        {/* 2. Quick Actions */}
                        {filteredQuickActions.length > 0 && (
                            <Command.Group heading="Quick Actions">
                                {filteredQuickActions.map((qa) => {
                                    const Icon = qa.icon;
                                    const isZen = qa.id === "qa-zen-ai";
                                    return (
                                        <Command.Item
                                            key={qa.id}
                                            value={qa.id}
                                            onSelect={() => handleSelectQuickAction(qa)}
                                        >
                                            <div className="h-7 w-7 rounded-lg bg-background border border-border flex items-center justify-center shrink-0">
                                                <Icon
                                                    className={
                                                        isZen ? "h-3.5 w-3.5 text-primary" : "h-3.5 w-3.5 text-foreground"
                                                    }
                                                />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="font-medium text-foreground truncate">{qa.label}</div>
                                                <div className="text-xs text-muted-foreground truncate">
                                                    {qa.description}
                                                </div>
                                            </div>
                                            {qa.shortcutHint ? (
                                                <kbd className="px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground bg-background border border-border rounded shrink-0">
                                                    {qa.shortcutHint}
                                                </kbd>
                                            ) : (
                                                <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                                            )}
                                        </Command.Item>
                                    );
                                })}
                            </Command.Group>
                        )}

                        {/* 3. Pinned Favorites (when query empty) */}
                        {!trimmedQuery && favoriteItems.length > 0 && (
                            <Command.Group heading="Pinned Favorites">
                                {favoriteItems.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <Command.Item
                                            key={`fav-${item.id}`}
                                            value={`fav-${item.id}`}
                                            onSelect={() => handleSelectNavItem(item)}
                                        >
                                            <Star className="h-3.5 w-3.5 text-primary fill-primary shrink-0" />
                                            <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                                            <span className="flex-1 font-medium truncate">{item.label}</span>
                                            <span className="text-[11px] text-muted-foreground shrink-0">
                                                {item.groupLabel}
                                            </span>
                                        </Command.Item>
                                    );
                                })}
                            </Command.Group>
                        )}

                        {/* 4. Recent Pages (when query empty) */}
                        {!trimmedQuery && recentItems.length > 0 && (
                            <Command.Group heading="Recent Pages">
                                {recentItems.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <Command.Item
                                            key={`recent-${item.id}`}
                                            value={`recent-${item.id}`}
                                            onSelect={() => handleSelectNavItem(item)}
                                        >
                                            <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                            <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                                            <span className="flex-1 font-medium truncate">{item.label}</span>
                                            <span className="text-[11px] text-muted-foreground shrink-0">
                                                {item.groupLabel}
                                            </span>
                                        </Command.Item>
                                    );
                                })}
                            </Command.Group>
                        )}

                        {/* 5. Modules & Pages across 8 Logical Groups */}
                        {filteredGroups.map((group) => (
                            <Command.Group key={group.id} heading={group.label}>
                                {group.items.map((item) => {
                                    const Icon = item.icon;
                                    const isLocked = item.requiredFeature ? !hasFeature(item.requiredFeature) : false;
                                    return (
                                        <Command.Item
                                            key={`nav-${item.id}`}
                                            value={`nav-${item.id}`}
                                            onSelect={() => handleSelectNavItem(item)}
                                        >
                                            <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                                            <span className="flex-1 font-medium truncate">{item.label}</span>
                                            {isLocked ? (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-secondary text-muted-foreground border border-border">
                                                    <Lock className="h-2.5 w-2.5" /> Pro
                                                </span>
                                            ) : (
                                                <span className="text-[11px] text-muted-foreground/70 hidden sm:inline">
                                                    {item.href}
                                                </span>
                                            )}
                                        </Command.Item>
                                    );
                                })}
                            </Command.Group>
                        ))}
                    </Command.List>

                    {/* Footer Keyboard Hints */}
                    <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-background/70 text-[11px] text-muted-foreground">
                        <div className="flex items-center gap-3">
                            <span className="inline-flex items-center gap-1">
                                <kbd className="px-1.5 py-0.5 bg-card border border-border rounded text-[10px] font-semibold">
                                    ↑↓
                                </kbd>
                                Navigate
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <kbd className="px-1.5 py-0.5 bg-card border border-border rounded text-[10px] font-semibold">
                                    ↵
                                </kbd>
                                Open
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <kbd className="px-1.5 py-0.5 bg-card border border-border rounded text-[10px] font-semibold">
                                    ESC
                                </kbd>
                                Close
                            </span>
                        </div>
                        <span className="hidden sm:inline font-medium tracking-tight">
                            Orderful Command Deck
                        </span>
                    </div>
                </Command>
            </div>
        </div>
    );
};
