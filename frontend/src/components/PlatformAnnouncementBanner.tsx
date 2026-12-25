import React, { useEffect, useState } from "react";
import { AlertTriangle, Info, Megaphone, X } from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useAuth } from "../auth/AuthContext";

export interface WorkspaceAnnouncementDto {
    id: number;
    title: string;
    message: string;
    severity: string;
    expiresAt?: string | null;
    createdAt: string;
}

const DISMISSED_STORAGE_KEY = "fzp_dismissed_announcements";

let cachedAnnouncementsForToken: string | null = null;
let cachedAnnouncementsPromise: Promise<WorkspaceAnnouncementDto[]> | null = null;

const loadDismissedIds = (): number[] => {
    try {
        const raw = sessionStorage.getItem(DISMISSED_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const saveDismissedIds = (ids: number[]) => {
    try {
        sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(ids));
    } catch {
        // Ignore storage quota issues
    }
};

export const PlatformAnnouncementBanner: React.FC = () => {
    const { isAuthenticated } = useAuth();
    const [announcements, setAnnouncements] = useState<WorkspaceAnnouncementDto[]>([]);
    const [dismissedIds, setDismissedIds] = useState<number[]>(() => loadDismissedIds());

    useEffect(() => {
        if (!isAuthenticated) {
            setAnnouncements([]);
            return;
        }

        const currentToken = sessionStorage.getItem("token");
        if (!currentToken) return;

        if (cachedAnnouncementsForToken !== currentToken || !cachedAnnouncementsPromise) {
            cachedAnnouncementsForToken = currentToken;
            cachedAnnouncementsPromise = apiClient
                .get<WorkspaceAnnouncementDto[]>("/company/announcements")
                .then((res) => (Array.isArray(res.data) ? res.data : []))
                .catch(() => []);
        }

        let cancelled = false;
        cachedAnnouncementsPromise.then((list) => {
            if (!cancelled) {
                setAnnouncements(list);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [isAuthenticated]);

    const handleDismiss = (id: number) => {
        const next = Array.from(new Set([...dismissedIds, id]));
        setDismissedIds(next);
        saveDismissedIds(next);
    };

    const visible = announcements.filter((a) => !dismissedIds.includes(a.id));
    if (visible.length === 0) return null;

    return (
        <div className="space-y-2 mb-4">
            {visible.map((item) => {
                const sev = (item.severity || "info").toLowerCase();
                const isCritical = sev === "critical" || sev === "error" || sev === "urgent";
                const isWarning = sev === "warning" || sev === "maintenance";

                const containerClass = isCritical
                    ? "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-950 dark:text-red-100"
                    : isWarning
                    ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100"
                    : "bg-card border-border text-foreground";

                const accentClass = isCritical
                    ? "border-l-4 border-l-[#dc2626]"
                    : isWarning
                    ? "border-l-4 border-l-amber-500"
                    : "border-l-4 border-l-[#1f1f1f] dark:border-l-[#1E3A8A]";

                return (
                    <div
                        key={item.id}
                        className={`rounded-lg border px-4 py-3 flex items-start justify-between gap-3 shadow-xs ${containerClass} ${accentClass}`}
                    >
                        <div className="flex items-start gap-3 min-w-0">
                            <div className="mt-0.5 shrink-0">
                                {isCritical ? (
                                    <AlertTriangle className="w-4 h-4 text-[#dc2626]" />
                                ) : isWarning ? (
                                    <Megaphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                ) : (
                                    <Info className="w-4 h-4 text-primary" />
                                )}
                            </div>
                            <div className="min-w-0 text-xs sm:text-sm">
                                <div className="font-semibold leading-snug flex flex-wrap items-center gap-2">
                                    <span>{item.title}</span>
                                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-bold">
                                        Platform Notice
                                    </span>
                                </div>
                                <p className="mt-0.5 opacity-90 leading-relaxed whitespace-pre-line">
                                    {item.message}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => handleDismiss(item.id)}
                            className="p-1 rounded-md opacity-60 hover:opacity-100 hover:bg-[#1E40AF]/5 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                            title="Dismiss announcement"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                );
            })}
        </div>
    );
};
