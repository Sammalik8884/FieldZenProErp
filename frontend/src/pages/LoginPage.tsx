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

    // Multi-tenant selection states
    const [step, setStep] = useState<"credentials" | "tenant-selection">("credentials");
    const [tempToken, setTempToken] = useState("");
    const [tenants, setTenants] = useState<{ tenantId: number; companyName: string; userId: string }[]>([]);

    // Pre-warm backend while user types credentials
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
        <div className="min-h-[100dvh] bg-[#f5f5f5] dark:bg-[#141414] text-[#101828] dark:text-[#f5f5f5] flex flex-col">
            {/* Orderful Minimal Command Bar */}
            <header className="h-16 bg-white dark:bg-[#1f1f1f] border-b border-[#e5e7eb] dark:border-[#2a2a2a] px-6 flex items-center justify-between">
                <a href="/landing" className="text-xl font-semibold tracking-tight text-black dark:text-white">
                    FieldZenPro<span className="text-[#e42b0c]">*</span>
                </a>
                <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.025em] text-[#4a5565] dark:text-[#99a1af]">
                    <span className="hidden sm:inline">New to FieldZenPro?</span>
                    <Link
                        to="/signup"
                        className="px-3.5 py-2 rounded-lg border border-[#d4d4d4] dark:border-[#3a3a3a] text-[#101828] dark:text-[#f5f5f5] hover:bg-[#f5f5f5] dark:hover:bg-[#262626] transition-colors"
                    >
                        Get Started
                    </Link>
                </div>
            </header>

            <main className="flex-1 flex items-center justify-center px-4 py-12">
                <div className="w-full max-w-[440px]">
                    <div
                        className="bg-white dark:bg-[#1f1f1f] border border-[#e5e7eb] dark:border-[#2a2a2a] rounded-lg p-8"
                        style={{
                            boxShadow:
                                "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px",
                        }}
                    >
                        {step === "credentials" ? (
                            <>
                                <div className="mb-7">
                                    <span className="inline-block border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.3px] text-[#4a5565] dark:text-[#99a1af] mb-3">
                                        WORKSPACE ACCESS
                                    </span>
                                    <h1 className="text-[30px] leading-[1.2] font-normal tracking-[-0.025em] text-[#101828] dark:text-white">
                                        Sign in to FieldZenPro<span className="text-[#e42b0c]">*</span>
                                    </h1>
                                    <p className="text-sm text-[#4a5565] dark:text-[#99a1af] mt-1.5">
                                        Enter your company credentials to open your command deck.
                                    </p>
                                </div>

                                <form onSubmit={handleSubmit} className="space-y-5">
                                    {error && (
                                        <div
                                            role="alert"
                                            className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[#dc2626] dark:text-red-300 text-sm p-3.5 rounded-lg flex items-start gap-2.5 relative pr-9"
                                        >
                                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                            <span className="leading-snug">{error}</span>
                                            <button
                                                type="button"
                                                onClick={() => setError("")}
                                                className="absolute top-3 right-2.5 text-[#dc2626]/70 hover:text-[#dc2626]"
                                                aria-label="Dismiss error"
                                            >
                                                <X className="h-4 w-4" />
                                            </button>
                                        </div>
                                    )}

                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="login-email"
                                            className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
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
                                            className="w-full h-12 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white transition-colors"
                                            placeholder="name@company.com"
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <label
                                                htmlFor="login-password"
                                                className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                            >
                                                Password
                                            </label>
                                            <Link
                                                to="/forgot-password"
                                                className="text-xs font-medium text-[#4a5565] dark:text-[#99a1af] hover:text-[#101828] dark:hover:text-white"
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
                                                className="w-full h-12 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg pl-4 pr-11 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white transition-colors"
                                                placeholder="Enter your password"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#676767] hover:text-[#101828] dark:hover:text-white p-1"
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                            >
                                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full h-12 bg-[#e42b0c] hover:bg-[#c92409] disabled:opacity-60 text-white rounded-lg text-sm font-medium uppercase tracking-[0.025em] flex items-center justify-center gap-2 transition-colors cursor-pointer"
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

                                <div className="mt-6 pt-5 border-t border-[#e5e7eb] dark:border-[#2a2a2a] text-center text-sm text-[#4a5565] dark:text-[#99a1af]">
                                    Launching a new company workspace?{" "}
                                    <Link
                                        to="/signup"
                                        className="font-medium text-[#101828] dark:text-white underline underline-offset-4 hover:text-[#e42b0c]"
                                    >
                                        Create account
                                    </Link>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="mb-6">
                                    <span className="inline-block border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.3px] text-[#4a5565] dark:text-[#99a1af] mb-3">
                                        MULTI-COMPANY ACCOUNT
                                    </span>
                                    <h1 className="text-2xl font-normal tracking-[-0.025em] text-[#101828] dark:text-white">
                                        Select Workspace
                                    </h1>
                                    <p className="text-sm text-[#4a5565] dark:text-[#99a1af] mt-1">
                                        Choose the company workspace you want to open.
                                    </p>
                                </div>

                                {error && (
                                    <div className="mb-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[#dc2626] text-sm p-3.5 rounded-lg flex items-start gap-2">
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
                                            className="w-full text-left bg-[#f5f5f5] dark:bg-[#141414] hover:bg-white dark:hover:bg-[#262626] border border-[#e5e7eb] dark:border-[#2a2a2a] hover:border-[#101828] rounded-lg p-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="h-9 w-9 shrink-0 bg-[#1f1f1f] text-white rounded-lg flex items-center justify-center">
                                                    <Building2 className="h-4 w-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="font-medium text-sm text-[#101828] dark:text-white truncate">
                                                        {t.companyName}
                                                    </p>
                                                    <p className="text-xs text-[#676767]">Workspace #{t.tenantId}</p>
                                                </div>
                                            </div>
                                            <ArrowRight className="h-4 w-4 text-[#4a5565] shrink-0" />
                                        </button>
                                    ))}
                                </div>

                                <div className="mt-6 text-center">
                                    <button
                                        type="button"
                                        onClick={() => setStep("credentials")}
                                        className="text-xs uppercase tracking-[0.3px] font-medium text-[#4a5565] hover:text-[#101828] dark:hover:text-white"
                                    >
                                        &larr; Back to sign in
                                    </button>
                                </div>
                            </>
                        )}
                    </div>

                    <p className="mt-6 text-center text-xs text-[#676767]">
                        Support:{" "}
                        <a href="mailto:fieldzenpro@gmail.com" className="underline hover:text-[#101828]">
                            fieldzenpro@gmail.com
                        </a>
                    </p>
                </div>
            </main>
        </div>
    );
};
