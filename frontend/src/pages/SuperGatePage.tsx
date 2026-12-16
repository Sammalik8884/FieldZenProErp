import { useEffect, useMemo, useState } from "react";
import { apiClient } from "../services/apiClient";

// Platform-owner support tool. Only people listed as platform owners can see anything here;
// everyone else gets a plain "page not found". No password is asked or stored on this page -
// owners sign in with their normal account and every impersonation is audited server-side.

interface GateUser {
    id: string;
    fullName: string;
    email: string;
    designation?: string;
    tenantId: number;
    companyName: string;
}

export function SuperGatePage() {
    const [phase, setPhase] = useState<"checking" | "denied" | "ready">("checking");
    const [users, setUsers] = useState<GateUser[]>([]);
    const [search, setSearch] = useState("");
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const me = await apiClient.get("/supergate/me");
                if (!me.data?.isOwner) {
                    if (!cancelled) setPhase("denied");
                    return;
                }
                const res = await apiClient.get("/supergate/users");
                if (!cancelled) {
                    setUsers(res.data);
                    setPhase("ready");
                }
            } catch {
                if (!cancelled) setPhase("denied");
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const handleImpersonate = async (u: GateUser) => {
        setLoading(true);
        setError("");
        try {
            const res = await apiClient.post("/supergate/impersonate", {
                tenantId: u.tenantId,
                userId: u.id,
                reason: reason.trim() || undefined,
            });
            const data = res.data;

            // Impersonation is tab-scoped (sessionStorage) and has NO refresh token, so it can never
            // overwrite the owner's own login in other tabs.
            sessionStorage.setItem("token", data.token);
            sessionStorage.setItem("sa_session", "1");
            sessionStorage.setItem(
                "user",
                JSON.stringify({
                    email: data.email,
                    fullName: data.fullName,
                    designation: data.designation,
                    roles: data.roles,
                    planFeatures: data.planFeatures,
                    capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
                    companyName: data.companyName,
                })
            );

            // Hard-navigate so AuthContext re-reads from sessionStorage
            window.location.href = "/dashboard";
        } catch {
            setError("Failed to start the support session.");
        } finally {
            setLoading(false);
        }
    };

    const grouped = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = users.filter(
            (u) =>
                !q ||
                u.fullName?.toLowerCase().includes(q) ||
                u.email?.toLowerCase().includes(q) ||
                u.companyName?.toLowerCase().includes(q)
        );
        const map = new Map<string, GateUser[]>();
        for (const u of filtered) {
            const key = `${u.companyName} (#${u.tenantId})`;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(u);
        }
        return Array.from(map.entries());
    }, [users, search]);

    if (phase === "checking") {
        return <div className="min-h-screen bg-gray-950" />;
    }

    if (phase === "denied") {
        return (
            <div className="min-h-screen flex items-center justify-center bg-white text-gray-500">
                <div className="text-center">
                    <p className="text-6xl font-light text-gray-300">404</p>
                    <p className="mt-2 text-sm">Page not found</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
            <div className="w-full max-w-lg">
                <div className="text-center mb-6">
                    <h1 className="text-2xl font-semibold text-white tracking-tight">Support access</h1>
                    <p className="text-gray-500 text-sm mt-1">
                        Platform owners only. Every session is time-limited and audited.
                    </p>
                </div>

                <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search company, name or email..."
                        className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-gray-500 mb-3"
                    />
                    <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Reason for access (recorded in the audit log)"
                        className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-gray-500 mb-4"
                    />

                    {error && (
                        <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-4 py-3 text-sm mb-4">
                            {error}
                        </div>
                    )}

                    <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
                        {grouped.length === 0 ? (
                            <p className="text-gray-500 text-sm text-center py-6">No users found.</p>
                        ) : (
                            grouped.map(([company, list]) => (
                                <div key={company}>
                                    <p className="text-xs uppercase tracking-wider text-gray-500 mb-2">{company}</p>
                                    <div className="space-y-1.5">
                                        {list.map((u) => (
                                            <button
                                                key={u.id}
                                                onClick={() => handleImpersonate(u)}
                                                disabled={loading}
                                                className="w-full text-left bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg px-4 py-2.5 transition-colors disabled:opacity-50"
                                            >
                                                <p className="text-white text-sm font-medium">{u.fullName || "-"}</p>
                                                <p className="text-gray-500 text-xs">
                                                    {u.email}
                                                    {u.designation ? ` · ${u.designation}` : ""}
                                                </p>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
