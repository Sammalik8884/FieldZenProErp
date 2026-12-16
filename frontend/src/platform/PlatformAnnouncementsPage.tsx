import React, { useCallback, useEffect, useState } from "react";
import {
    AlertTriangle,
    Info,
    Loader2,
    Megaphone,
    Send,
    Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { extractPlatformError, platformApi } from "./platformApi";
import {
    PlatformAnnouncementDto,
    formatPlatformDateTime,
} from "./platformTypes";

export const PlatformAnnouncementsPage: React.FC = () => {
    const [announcements, setAnnouncements] = useState<PlatformAnnouncementDto[]>([]);
    const [loading, setLoading] = useState(true);

    // Broadcast Form State
    const [title, setTitle] = useState("");
    const [message, setMessage] = useState("");
    const [severity, setSeverity] = useState<"info" | "warning" | "critical">("info");
    const [expiresAt, setExpiresAt] = useState("");
    const [publishing, setPublishing] = useState(false);

    const loadAnnouncements = useCallback(async () => {
        setLoading(true);
        try {
            const list = await platformApi.listAnnouncements();
            setAnnouncements(list);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load platform announcements."));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAnnouncements();
    }, [loadAnnouncements]);

    const handlePublish = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim() || !message.trim()) {
            toast.error("Enter both an announcement title and message.");
            return;
        }
        setPublishing(true);
        try {
            await platformApi.createAnnouncement({
                title: title.trim(),
                message: message.trim(),
                severity,
                expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
            });
            toast.success("Platform announcement published to all tenant workspaces.");
            setTitle("");
            setMessage("");
            setSeverity("info");
            setExpiresAt("");
            await loadAnnouncements();
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to publish announcement."));
        } finally {
            setPublishing(false);
        }
    };

    const handleDelete = async (id: number) => {
        try {
            await platformApi.deleteAnnouncement(id);
            toast.success("Announcement removed.");
            setAnnouncements((prev) => prev.filter((a) => a.id !== id));
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to delete announcement."));
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
                    Platform Broadcast Announcements
                </h1>
                <p className="text-sm text-[#4a5565] mt-0.5">
                    Publish scheduled maintenance alerts, new module releases, or urgent notices across every signed-in tenant workspace.
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Create Form (5 cols) */}
                <form
                    onSubmit={handlePublish}
                    className="lg:col-span-5 bg-white border border-[#e5e7eb] rounded-lg p-5 shadow-2xs space-y-4 text-xs self-start"
                >
                    <div className="border-b border-[#e5e7eb] pb-3">
                        <h2 className="text-base font-bold text-[#101828]">
                            Broadcast New Notice
                        </h2>
                        <p className="text-[#676767] mt-0.5">
                            Appears as a dismissible banner at the top of tenant workspaces until expired or deleted.
                        </p>
                    </div>

                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">
                            Headline Title *
                        </label>
                        <input
                            type="text"
                            required
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g. Scheduled Maintenance — Sunday 02:00 PKT"
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                        />
                    </div>

                    <div>
                        <label className="block font-semibold text-[#364153] mb-1">
                            Announcement Message *
                        </label>
                        <textarea
                            required
                            rows={3}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder="Write clear guidance for tenant teams..."
                            className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block font-semibold text-[#364153] mb-1">
                                Severity Level
                            </label>
                            <select
                                value={severity}
                                onChange={(e) =>
                                    setSeverity(e.target.value as "info" | "warning" | "critical")
                                }
                                className="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                            >
                                <option value="info">Info (Standard)</option>
                                <option value="warning">Warning (Maintenance)</option>
                                <option value="critical">Critical (Urgent)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block font-semibold text-[#364153] mb-1">
                                Auto-Expire At (Optional)
                            </label>
                            <input
                                type="datetime-local"
                                value={expiresAt}
                                onChange={(e) => setExpiresAt(e.target.value)}
                                className="w-full rounded-lg border border-[#e5e7eb] px-2.5 py-2 text-xs focus:outline-none focus:border-[#e42b0c]"
                            />
                        </div>
                    </div>

                    {/* Live Preview */}
                    {(title.trim() || message.trim()) && (
                        <div className="pt-2">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#8a8a8a] mb-1.5">
                                Live Workspace Preview
                            </div>
                            <div
                                className={`rounded-lg border px-3.5 py-2.5 border-l-4 ${
                                    severity === "critical"
                                        ? "bg-red-50 border-red-300 border-l-[#dc2626] text-red-950"
                                        : severity === "warning"
                                        ? "bg-amber-50 border-amber-300 border-l-amber-500 text-amber-950"
                                        : "bg-[#f5f5f5] border-[#e5e7eb] border-l-[#1f1f1f] text-[#101828]"
                                }`}
                            >
                                <div className="font-bold text-xs">{title || "Untitled Notice"}</div>
                                <div className="text-[11px] opacity-90 mt-0.5 whitespace-pre-line">
                                    {message || "Message body..."}
                                </div>
                            </div>
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={publishing}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                    >
                        {publishing ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Broadcasting...
                            </>
                        ) : (
                            <>
                                <Send className="w-3.5 h-3.5" />
                                Publish Announcement
                            </>
                        )}
                    </button>
                </form>

                {/* Active / Recent Announcements List (7 cols) */}
                <div className="lg:col-span-7 bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                    <div className="px-5 py-4 border-b border-[#e5e7eb] flex items-center justify-between">
                        <h2 className="text-sm font-bold text-[#101828]">
                            Active & Recent Broadcasts ({announcements.length})
                        </h2>
                    </div>

                    {loading ? (
                        <div className="py-16 text-center text-xs text-[#676767]">
                            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#e42b0c]" />
                            Loading announcements...
                        </div>
                    ) : announcements.length === 0 ? (
                        <div className="py-16 px-4 text-center text-xs text-[#676767]">
                            <Megaphone className="w-8 h-8 mx-auto mb-2 text-[#d4d4d4]" />
                            <div className="font-semibold text-sm text-[#101828]">
                                No active platform announcements
                            </div>
                            <p className="mt-1">
                                Announcements published on the left immediately appear inside tenant dashboards.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-[#e5e7eb]">
                            {announcements.map((a) => {
                                const sev = (a.severity || "info").toLowerCase();
                                const isExpired =
                                    a.expiresAt && new Date(a.expiresAt).getTime() < Date.now();
                                return (
                                    <div
                                        key={a.id}
                                        className="p-5 flex items-start justify-between gap-4 hover:bg-[#f5f5f5]/50"
                                    >
                                        <div className="flex items-start gap-3 min-w-0">
                                            <div className="mt-0.5 shrink-0">
                                                {sev === "critical" ? (
                                                    <AlertTriangle className="w-4 h-4 text-[#dc2626]" />
                                                ) : sev === "warning" ? (
                                                    <Megaphone className="w-4 h-4 text-amber-600" />
                                                ) : (
                                                    <Info className="w-4 h-4 text-[#101828]" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-bold text-sm text-[#101828]">
                                                        {a.title}
                                                    </span>
                                                    <span
                                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            sev === "critical"
                                                                ? "bg-red-100 text-red-800"
                                                                : sev === "warning"
                                                                ? "bg-amber-100 text-amber-800"
                                                                : "bg-[#f5f5f5] border border-[#e5e7eb] text-[#364153]"
                                                        }`}
                                                    >
                                                        {sev}
                                                    </span>
                                                    {isExpired && (
                                                        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-bold uppercase">
                                                            EXPIRED
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-[#364153] mt-1 whitespace-pre-line leading-relaxed">
                                                    {a.message}
                                                </p>
                                                <div className="mt-2 flex flex-wrap items-center gap-x-4 text-[11px] text-[#8a8a8a]">
                                                    <span>
                                                        Published: {formatPlatformDateTime(a.createdAt)}
                                                    </span>
                                                    {a.expiresAt && (
                                                        <span>
                                                            Expires: {formatPlatformDateTime(a.expiresAt)}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => handleDelete(a.id)}
                                            className="p-2 rounded-lg border border-[#e5e7eb] bg-white hover:bg-red-50 hover:border-red-200 hover:text-[#dc2626] text-[#676767] shrink-0 cursor-pointer"
                                            title="Delete announcement"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
