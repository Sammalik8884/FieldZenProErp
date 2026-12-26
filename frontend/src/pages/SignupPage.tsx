import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Navigate, useNavigate, Link } from "react-router-dom";
import { ArrowRight, AlertCircle, CheckCircle2, Loader2, Eye, EyeOff } from "lucide-react";
import { COUNTRY_OPTIONS, CountryCode, detectCountryFromTimeZone } from "../utils/countryProfile";

const detectInitialCountry = (): CountryCode => {
    try {
        return detectCountryFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {
        return "PK";
    }
};

export const SignupPage = () => {
    const { register, isAuthenticated } = useAuth();
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [fullName, setFullName] = useState("");
    const [companyName, setCompanyName] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [successMsg, setSuccessMsg] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [countryCode, setCountryCode] = useState<CountryCode>(detectInitialCountry);

    if (isAuthenticated) {
        return <Navigate to="/" replace />;
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setSuccessMsg("");
        setLoading(true);

        try {
            const data = await register({ email, password, fullName, companyName, countryCode });
            setSuccessMsg(data?.message || "Workspace created! Redirecting to sign in...");
            setTimeout(() => {
                navigate("/login");
            }, 1200);
        } catch (err: any) {
            setError(err?.response?.data?.error || err?.message || "An unexpected error occurred during registration.");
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
                        <span className="hidden sm:inline">Already registered?</span>
                        <Link
                            to="/login"
                            className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors"
                        >
                            Sign In
                        </Link>
                    </div>
                </div>
            </header>

            <main className="flex-1 flex items-center justify-center px-4 py-10">
                <div className="w-full max-w-[460px]">
                    <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
                        <div className="mb-6">
                            <span className="inline-block bg-[#EFF6FF] border border-[#BFDBFE] rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A8A] mb-3">
                                NEW COMPANY WORKSPACE
                            </span>
                            <h1 className="text-[28px] leading-[1.2] font-extrabold tracking-[-0.025em] text-[#0F172A]">
                                Start with FzpERP
                            </h1>
                            <p className="text-sm text-slate-600 mt-1.5">
                                Provision an isolated ERP workspace for your engineering, contracting, or field service company.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-4">
                            {error && (
                                <div
                                    role="alert"
                                    className="bg-red-50 border border-red-200 text-red-700 text-sm p-3.5 rounded-xl flex items-start gap-2.5"
                                >
                                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                    <span className="font-medium">{error}</span>
                                </div>
                            )}
                            {successMsg && (
                                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm p-3.5 rounded-xl flex items-center gap-2.5 font-medium">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span>{successMsg}</span>
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-fullname"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Full Name
                                </label>
                                <input
                                    id="signup-fullname"
                                    type="text"
                                    required
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                    placeholder="Full name"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-company"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Company Name
                                </label>
                                <input
                                    id="signup-company"
                                    type="text"
                                    required
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                    placeholder="Your company legal or trading name"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-country"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Country / Region
                                </label>
                                <select
                                    id="signup-country"
                                    data-testid="signup-country-select"
                                    value={countryCode}
                                    onChange={(e) => setCountryCode(e.target.value as CountryCode)}
                                    className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                >
                                    {COUNTRY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label.replace(" - ", " \u2014 ")}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-[11px] text-slate-500">
                                    Sets your currency, tax terminology, and plan pricing. You can change it later in Company Settings.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-email"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Work Email
                                </label>
                                <input
                                    id="signup-email"
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                    placeholder="you@company.com"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-password"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Password
                                </label>
                                <div className="relative">
                                    <input
                                        id="signup-password"
                                        type={showPassword ? "text" : "password"}
                                        required
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl pl-4 pr-11 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                        placeholder="Create a strong password"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-1"
                                        tabIndex={-1}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Must include uppercase, lowercase, number, and special character.
                                </p>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-12 mt-2 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                            >
                                {loading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <>
                                        <span>Create Workspace</span>
                                        <ArrowRight className="h-4 w-4" />
                                    </>
                                )}
                            </button>
                        </form>

                        <div className="mt-6 pt-5 border-t border-slate-200 text-center text-sm text-slate-600">
                            Already have a workspace?{" "}
                            <Link
                                to="/login"
                                className="font-bold text-[#1E3A8A] hover:underline"
                            >
                                Sign in
                            </Link>
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
};
