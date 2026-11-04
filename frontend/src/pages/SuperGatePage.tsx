import { useState } from "react";
import { apiClient } from "../services/apiClient";

// ── SuperAdmin Gate Page ──────────────────────────────────────────────────────
// Accessible only at /iamnotexpectingthat
// Credentials: admin123 / Admin@1234
// ─────────────────────────────────────────────────────────────────────────────

export function SuperGatePage() {

    const [phase, setPhase] = useState<"login" | "select">("login");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [superToken, setSuperToken] = useState("");
    const [users, setUsers] = useState<any[]>([]);
    const [search, setSearch] = useState("");

    // ── Step 1: Verify superadmin credentials ────────────────────────────────
    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const res = await apiClient.post("/supergate/enter", { username, password });
            const token = res.data.token;
            setSuperToken(token);

            // Fetch user list
            const usersRes = await apiClient.get(`/supergate/users?superToken=${encodeURIComponent(token)}`);
            setUsers(usersRes.data);
            setPhase("select");
        } catch {
            setError("Invalid credentials. Access denied.");
        } finally {
            setLoading(false);
        }
    };

    // ── Step 2: Impersonate selected user ────────────────────────────────────
    const handleImpersonate = async (email: string) => {
        setLoading(true);
        setError("");
        try {
            const res = await apiClient.post("/supergate/impersonate", {
                superToken,
                email,
            });
            const data = res.data;

            // Store exactly like normal login
            sessionStorage.setItem("token", data.token);
            sessionStorage.setItem("sa_session", "1"); // flag: skip subscription refresh
            const userObj = {
                email: data.email,
                fullName: data.fullName,
                designation: data.designation,
                roles: data.roles,
                planFeatures: data.planFeatures,
            };
            sessionStorage.setItem("user", JSON.stringify(userObj));

            // Hard-navigate so AuthContext re-reads from sessionStorage
            window.location.href = "/dashboard";
        } catch {
            setError("Failed to impersonate user.");
        } finally {
            setLoading(false);
        }
    };

    const filteredUsers = users.filter(
        (u) =>
            u.fullName?.toLowerCase().includes(search.toLowerCase()) ||
            u.email?.toLowerCase().includes(search.toLowerCase())
    );

    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                {/* Header */}
                <div className="text-center mb-8">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-500/30 mb-4">
                        <svg className="w-8 h-8 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                                d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                        </svg>
                    </div>
                    <h1 className="text-2xl font-bold text-white tracking-tight">System Access</h1>
                    <p className="text-gray-500 text-sm mt-1">Restricted — Authorized Personnel Only</p>
                </div>

                <div className="bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
                    {phase === "login" ? (
                        // ── Login Form ──────────────────────────────────────
                        <form onSubmit={handleLogin} className="p-8 space-y-5">
                            <div>
                                <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">
                                    Username
                                </label>
                                <input
                                    type="text"
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    required
                                    autoComplete="off"
                                    className="w-full bg-gray-800 border border-gray-700 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 transition-all"
                                    placeholder="Enter username"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">
                                    Password
                                </label>
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    className="w-full bg-gray-800 border border-gray-700 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 transition-all"
                                    placeholder="Enter password"
                                />
                            </div>

                            {error && (
                                <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm">
                                    {error}
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-800 text-white font-semibold py-3 rounded-xl transition-colors text-sm flex items-center justify-center gap-2"
                            >
                                {loading ? (
                                    <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                ) : (
                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                                    </svg>
                                )}
                                {loading ? "Verifying..." : "Authenticate"}
                            </button>
                        </form>
                    ) : (
                        // ── User Selection ──────────────────────────────────
                        <div className="p-6">
                            <div className="flex items-center justify-between mb-5">
                                <div>
                                    <h2 className="text-white font-semibold text-lg">Select User to Access</h2>
                                    <p className="text-gray-500 text-xs mt-0.5">{users.length} users available</p>
                                </div>
                                <button
                                    onClick={() => { setPhase("login"); setSuperToken(""); setUsers([]); setSearch(""); }}
                                    className="text-gray-500 hover:text-gray-300 text-xs transition-colors"
                                >
                                    ← Back
                                </button>
                            </div>

                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search by name or email..."
                                className="w-full bg-gray-800 border border-gray-700 text-white rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-indigo-500 transition-all mb-4"
                            />

                            {error && (
                                <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm mb-4">
                                    {error}
                                </div>
                            )}

                            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                                {filteredUsers.length === 0 ? (
                                    <p className="text-gray-500 text-sm text-center py-6">No users found.</p>
                                ) : (
                                    filteredUsers.map((u) => (
                                        <button
                                            key={u.id}
                                            onClick={() => handleImpersonate(u.email)}
                                            disabled={loading}
                                            className="w-full text-left bg-gray-800 hover:bg-gray-750 border border-gray-700 hover:border-indigo-500/50 rounded-xl px-4 py-3 transition-all group disabled:opacity-50"
                                        >
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <p className="text-white text-sm font-medium group-hover:text-indigo-300 transition-colors">
                                                        {u.fullName || "—"}
                                                    </p>
                                                    <p className="text-gray-500 text-xs mt-0.5">{u.email}</p>
                                                    {u.designation && (
                                                        <p className="text-gray-600 text-xs">{u.designation}</p>
                                                    )}
                                                </div>
                                                <svg className="h-4 w-4 text-gray-600 group-hover:text-indigo-400 transition-colors flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                                </svg>
                                            </div>
                                        </button>
                                    ))
                                )}
                            </div>

                            {loading && (
                                <div className="text-center mt-4">
                                    <div className="inline-flex items-center gap-2 text-indigo-400 text-sm">
                                        <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                        </svg>
                                        Loading user session...
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <p className="text-center text-gray-700 text-xs mt-6">
                    FieldZenPro · System Core Access · Unauthorized access is prohibited
                </p>
            </div>
        </div>
    );
}
