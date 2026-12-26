import { useState, useEffect } from "react";
import { useAuth } from "../auth/AuthContext";
import { Navigate, useNavigate, Link } from "react-router-dom";
import { ArrowRight, AlertCircle, Loader2, X, Eye, EyeOff, Building2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

export const LoginPage = () => {
    const { login, loginStepTwo, isAuthenticated } = useAuth();
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const [step, setStep] = useState<"credentials" | "tenant-selection">("credentials");
    const [tempToken, setTempToken] = useState("");
    const [tenants, setTenants] = useState<{ tenantId: number; companyName: string; userId: string }[]>([]);

    useEffect(() => {
        apiClient.get("/health").catch(() => {});
    }, []);

    if (isAuthenticated) {
        return <Navigate to="/" replace />;
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);

        try {
            const data = await login({ email, password });
            if (data && data.requiresTenantSelection) {
                setTempToken(data.tempToken);
                setTenants(data.tenants);
                setStep("tenant-selection");
            } else {
                navigate("/");
            }
        } catch (err: any) {
            setError(err?.message || "An unexpected error occurred during login.");
        } finally {
            setLoading(false);
        }
    };

    const handleTenantSelect = async (tenantId: number) => {
        setError("");
        setLoading(true);

        try {
            await loginStepTwo(tempToken, tenantId, { email, password });
            navigate("/");
        } catch (err: any) {
            setError(err?.message || "Failed to enter workspace.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex flex-col">
            <header className="h-16 bg-white border-b border-slate-200 flex items-center">
                <div className="w-full max-w-[1240px] mx-auto px-4 sm:px-6 flex items-center justify-between">
                    <a href="/landing" className="inline-flex items-center gap-2.5 shrink-0">
                        <span className="h-9 w-9 rounded-xl bg-[#1E3A8A] text-white font-extrabold text-sm inline-flex items-center justify-center shadow-xs">
                            FZ
                        </span>
                        <span className="text-xl font-extrabold tracking-tight">
                            <span className="text-[#1E3A8A]">Fzp</span>
                            <span className="text-[#F97316]">ERP</span>
                        </span>
                    </a>
                    <div className="flex items-center gap-3 text-xs font-bold text-slate-600 shrink-0">
                        <span className="hidden sm:inline">New to FzpERP?</span>
                        <Link
                            to="/signup"
                            className="px-4 py-2 rounded-lg bg-[#1E3A8A] text-white hover:bg-[#1E40AF] transition-colors"
                        >
                            Get Started
                        </Link>
                    </div>
                </div>
            </header>

            <main className="flex-1 flex items-center justify-center px-4 py-12">
                <div className="w-full max-w-[440px]">
                    <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
                        {step === "credentials" ? (
                            <>
                                <div className="mb-7">
                                    <span className="inline-block bg-[#EFF6FF] border border-[#BFDBFE] rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A8A] mb-3">
                                        WORKSPACE ACCESS
                                    </span>
                                    <h1 className="text-[28px] leading-[1.2] font-extrabold tracking-[-0.025em] text-[#0F172A]">
                                        Sign in to FzpERP
                                    </h1>
                                    <p className="text-sm text-slate-600 mt-1.5">
                                        Enter your company credentials to open your ERP workspace.
                                    </p>
                                </div>

                                <form onSubmit={handleSubmit} className="space-y-5">
                                    {error && (
                                        <div
                                            role="alert"
                                            className="bg-red-50 border border-red-200 text-red-700 text-sm p-3.5 rounded-xl flex items-start gap-2.5 relative pr-9"
                                        >
                                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                            <span className="leading-snug font-medium">{error}</span>
                                            <button
                                                type="button"
                                                onClick={() => setError("")}
                                                className="absolute top-3 right-2.5 text-red-600/70 hover:text-red-700"
                                                aria-label="Dismiss error"
                                            >
                                                <X className="h-4 w-4" />
                                            </button>
                                        </div>
                                    )}

                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="login-email"
                                            className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                        >
                                            Work Email
                                        </label>
                                        <input
                                            id="login-email"
                                            type="email"
                                            required
                                            autoComplete="email"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="w-full h-12 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A] transition-colors"
                                            placeholder="name@company.com"
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <label
                                                htmlFor="login-password"
                                                className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                            >
                                                Password
                                            </label>
                                            <Link
                                                to="/forgot-password"
                                                className="text-xs font-bold text-[#1E3A8A] hover:underline"
                                            >
                                                Forgot password?
                                            </Link>
                                        </div>
                                        <div className="relative">
                                            <input
                                                id="login-password"
                                                type={showPassword ? "text" : "password"}
                                                required
                                                autoComplete="current-password"
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                className="w-full h-12 bg-slate-50 border border-slate-300 rounded-xl pl-4 pr-11 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A] transition-colors"
                                                placeholder="Enter your password"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-1"
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                            >
                                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full h-12 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                                    >
                                        {loading ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                            <>
                                                <span>Sign In</span>
                                                <ArrowRight className="h-4 w-4" />
                                            </>
                                        )}
                                    </button>
                                </form>

                                <div className="mt-6 pt-5 border-t border-slate-200 text-center text-sm text-slate-600">
                                    Launching a new company workspace?{" "}
                                    <Link
                                        to="/signup"
                                        className="font-bold text-[#1E3A8A] hover:underline"
                                    >
                                        Create account
                                    </Link>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="mb-6">
                                    <span className="inline-block bg-[#EFF6FF] border border-[#BFDBFE] rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A8A] mb-3">
                                        MULTI-COMPANY ACCOUNT
                                    </span>
                                    <h1 className="text-2xl font-extrabold tracking-[-0.025em] text-[#0F172A]">
                                        Select Workspace
                                    </h1>
                                    <p className="text-sm text-slate-600 mt-1">
                                        Choose the company workspace you want to open.
                                    </p>
                                </div>

                                {error && (
                                    <div className="mb-4 bg-red-50 border border-red-200 text-red-700 text-sm p-3.5 rounded-xl flex items-start gap-2">
                                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                        <span>{error}</span>
                                    </div>
                                )}

                                <div className="space-y-2.5">
                                    {tenants.map((t) => (
                                        <button
                                            key={t.tenantId}
                                            type="button"
                                            onClick={() => handleTenantSelect(t.tenantId)}
                                            disabled={loading}
                                            className="w-full text-left bg-slate-50 hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#1E3A8A] rounded-xl p-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="h-9 w-9 shrink-0 bg-[#1E3A8A] text-white rounded-lg flex items-center justify-center">
                                                    <Building2 className="h-4 w-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="font-bold text-sm text-[#0F172A] truncate">
                                                        {t.companyName}
                                                    </p>
                                                    <p className="text-xs text-slate-500">Workspace #{t.tenantId}</p>
                                                </div>
                                            </div>
                                            <ArrowRight className="h-4 w-4 text-[#1E3A8A] shrink-0" />
                                        </button>
                                    ))}
                                </div>

                                <div className="mt-6 text-center">
                                    <button
                                        type="button"
                                        onClick={() => setStep("credentials")}
                                        className="text-xs uppercase tracking-wider font-bold text-[#1E3A8A] hover:underline"
                                    >
                                        &larr; Back to sign in
                                    </button>
                                </div>
                            </>
                        )}
                    </div>

                    <p className="mt-6 text-center text-xs text-slate-500">
                        Support:{" "}
                        <a href="mailto:fieldzenpro@gmail.com" className="font-semibold text-[#1E3A8A] hover:underline">
                            fieldzenpro@gmail.com
                        </a>
                    </p>
                </div>
            </main>
        </div>
    );
};
