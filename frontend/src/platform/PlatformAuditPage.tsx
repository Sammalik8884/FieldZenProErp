import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw, ScrollText, Search, X } from "lucide-react";
import toast from "react-hot-toast";
import { extractPlatformError, platformApi } from "./platformApi";
import { PlatformAuditLogDto, formatPlatformDateTime } from "./platformTypes";

const getActionBadgeClass = (action: string): string => {
    const a = (action || "").toLowerCase();
    if (a.includes("purge") || a.includes("delete") || a.includes("suspend")) {
        return "bg-red-50 text-red-800 border-red-200";
    }
    if (a.includes("impersonat")) {
        return "bg-amber-50 text-amber-900 border-amber-300";
    }
    if (a.includes("paid") || a.includes("create") || a.includes("reactivat") || a.includes("restore")) {
        return "bg-emerald-50 text-emerald-800 border-emerald-200";
    }
    return "bg-[#f5f5f5] text-[#101828] border-[#e5e7eb]";
};

export const PlatformAuditPage: React.FC = () => {
    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [tenantIdInput, setTenantIdInput] = useState("");
    const [limit, setLimit] = useState(100);

    const [logs, setLogs] = useState<PlatformAuditLogDto[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const loadAudit = useCallback(async () => {
        setLoading(true);
        try {
            const list = await platformApi.listAuditLogs({
                search: debouncedSearch || undefined,
                tenantId: tenantIdInput.trim() || undefined,
                limit,
            });
            setLogs(list);
        } catch (err) {
            toast.error(extractPlatformError(err, "Failed to load platform audit logs."));
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, tenantIdInput, limit]);

    useEffect(() => {
        loadAudit();
    }, [loadAudit]);

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
                        Platform Security & Audit Trail
                    </h1>
                    <p className="text-sm text-[#4a5565] mt-0.5">
                        Immutable record of every super admin authentication, plan modification, PKR billing action, suspension, purge, and support impersonation.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={loadAudit}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f5f5f5] text-xs font-semibold text-[#364153] cursor-pointer"
                >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                </button>
            </div>

            {/* Filter Bar */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shadow-2xs">
                <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#8a8a8a] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search action, operator email, support reason, or IP..."
                        className="w-full rounded-lg border border-[#e5e7eb] pl-10 pr-8 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                    />
                    {searchInput && (
                        <button
                            type="button"
                            onClick={() => setSearchInput("")}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8a8a8a] hover:text-[#101828]"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>

                <input
                    type="number"
                    min={1}
                    value={tenantIdInput}
                    onChange={(e) => setTenantIdInput(e.target.value)}
                    placeholder="Tenant ID #"
                    className="sm:w-36 rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:outline-none focus:border-[#e42b0c]"
                />

                <select
                    value={limit}
                    onChange={(e) => setLimit(Number(e.target.value))}
                    className="sm:w-36 rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#e42b0c]"
                >
                    <option value={50}>Latest 50</option>
                    <option value={100}>Latest 100</option>
                    <option value={250}>Latest 250</option>
                </select>
            </div>

            {/* Audit Logs Table */}
            <div className="bg-white border border-[#e5e7eb] rounded-lg overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-[#f5f5f5] border-b border-[#e5e7eb] text-[#4a5565] uppercase tracking-wider font-semibold">
                            <tr>
                                <th className="px-4 py-3">Timestamp</th>
                                <th className="px-4 py-3">Operator</th>
                                <th className="px-4 py-3">Action</th>
                                <th className="px-4 py-3">Target Company</th>
                                <th className="px-4 py-3">Details / Support Reason</th>
                                <th className="px-4 py-3">IP Address</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5e7eb]">
                            {loading ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-[#676767]">
                                        <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#e42b0c]" />
                                        Loading audit trail...
                                    </td>
                                </tr>
                            ) : logs.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-[#676767]">
                                        <ScrollText className="w-8 h-8 mx-auto mb-2 text-[#d4d4d4]" />
                                        <div className="font-semibold text-sm text-[#101828]">
                                            No audit log entries found
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                logs.map((entry, idx) => {
                                    const actor =
                                        entry.actorEmail ||
                                        entry.ownerEmail ||
                                        entry.performedBy ||
                                        "Platform Owner";
                                    const company = entry.companyName || entry.tenantName;
                                    const detail =
                                        entry.details || entry.reason || entry.metadataJson || "—";
                                    const ts = entry.createdAt || entry.timestamp;

                                    return (
                                        <tr key={entry.id ?? idx} className="hover:bg-[#f5f5f5]/60">
                                            <td className="px-4 py-3 whitespace-nowrap text-[#4a5565]">
                                                {formatPlatformDateTime(ts)}
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-[#101828]">
                                                {actor}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`inline-block px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${getActionBadgeClass(
                                                        entry.action
                                                    )}`}
                                                >
                                                    {entry.action}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                {entry.tenantId ? (
                                                    <Link
                                                        to={`/platform/companies/${entry.tenantId}`}
                                                        className="font-semibold text-[#e42b0c] hover:underline"
                                                    >
                                                        {company
                                                            ? `${company} (#${entry.tenantId})`
                                                            : `Tenant #${entry.tenantId}`}
                                                    </Link>
                                                ) : (
                                                    <span className="text-[#8a8a8a]">Platform</span>
                                                )}
                                                {entry.targetEmail && (
                                                    <div className="text-[11px] text-[#676767]">
                                                        User: {entry.targetEmail}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-[#364153] max-w-md break-words">
                                                {detail}
                                            </td>
                                            <td className="px-4 py-3 font-mono text-[11px] text-[#676767]">
                                                {entry.ipAddress || "—"}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
