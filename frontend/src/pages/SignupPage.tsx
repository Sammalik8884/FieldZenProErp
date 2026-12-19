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
        <div className="min-h-[100dvh] bg-[#f5f5f5] dark:bg-[#141414] text-[#101828] dark:text-[#f5f5f5] flex flex-col">
            <header className="h-16 bg-white dark:bg-[#1f1f1f] border-b border-[#e5e7eb] dark:border-[#2a2a2a] px-6 flex items-center justify-between">
                <a href="/landing" className="text-xl font-semibold tracking-tight text-black dark:text-white">
                    FieldZenPro<span className="text-[#e42b0c]">*</span>
                </a>
                <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.025em] text-[#4a5565] dark:text-[#99a1af]">
                    <span className="hidden sm:inline">Already registered?</span>
                    <Link
                        to="/login"
                        className="px-3.5 py-2 rounded-lg border border-[#d4d4d4] dark:border-[#3a3a3a] text-[#101828] dark:text-[#f5f5f5] hover:bg-[#f5f5f5] dark:hover:bg-[#262626] transition-colors"
                    >
                        Sign In
                    </Link>
                </div>
            </header>

            <main className="flex-1 flex items-center justify-center px-4 py-10">
                <div className="w-full max-w-[460px]">
                    <div
                        className="bg-white dark:bg-[#1f1f1f] border border-[#e5e7eb] dark:border-[#2a2a2a] rounded-lg p-8"
                        style={{
                            boxShadow:
                                "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px",
                        }}
                    >
                        <div className="mb-6">
                            <span className="inline-block border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.3px] text-[#4a5565] dark:text-[#99a1af] mb-3">
                                NEW COMPANY WORKSPACE
                            </span>
                            <h1 className="text-[30px] leading-[1.2] font-normal tracking-[-0.025em] text-[#101828] dark:text-white">
                                Start with FieldZenPro<span className="text-[#e42b0c]">*</span>
                            </h1>
                            <p className="text-sm text-[#4a5565] dark:text-[#99a1af] mt-1.5">
                                Provision an isolated ERP command deck for your engineering or field company.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-4">
                            {error && (
                                <div
                                    role="alert"
                                    className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[#dc2626] dark:text-red-300 text-sm p-3.5 rounded-lg flex items-start gap-2.5"
                                >
                                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                    <span>{error}</span>
                                </div>
                            )}
                            {successMsg && (
                                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm p-3.5 rounded-lg flex items-center gap-2.5">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span>{successMsg}</span>
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-fullname"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                >
                                    Full Name
                                </label>
                                <input
                                    id="signup-fullname"
                                    type="text"
                                    required
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                    placeholder="Bilal Ahmed"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-company"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                >
                                    Company Name
                                </label>
                                <input
                                    id="signup-company"
                                    type="text"
                                    required
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                    placeholder="Atlas Engineering (Pvt) Ltd"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-country"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                >
                                    Country / Region
                                </label>
                                <select
                                    id="signup-country"
                                    data-testid="signup-country-select"
                                    value={countryCode}
                                    onChange={(e) => setCountryCode(e.target.value as CountryCode)}
                                    className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                >
                                    {COUNTRY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label.replace(" - ", " \u2014 ")}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-[11px] text-[#676767]">
                                    Sets your currency, tax terminology, and plan pricing. You can change it later in Company Settings.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-email"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                >
                                    Work Email
                                </label>
                                <input
                                    id="signup-email"
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                    placeholder="ceo@company.pk"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="signup-password"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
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
                                        className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg pl-4 pr-11 text-sm text-[#101828] dark:text-white placeholder:text-[#99a1af] focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                        placeholder="Create a strong password"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#676767] hover:text-[#101828] dark:hover:text-white p-1"
                                        tabIndex={-1}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                <p className="text-[11px] text-[#676767]">
                                    Must include uppercase, lowercase, number, and special character.
                                </p>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-12 mt-2 bg-[#e42b0c] hover:bg-[#c92409] disabled:opacity-60 text-white rounded-lg text-sm font-medium uppercase tracking-[0.025em] flex items-center justify-center gap-2 transition-colors cursor-pointer"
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

                        <div className="mt-6 pt-5 border-t border-[#e5e7eb] dark:border-[#2a2a2a] text-center text-sm text-[#4a5565] dark:text-[#99a1af]">
                            Already have a workspace?{" "}
                            <Link
                                to="/login"
                                className="font-medium text-[#101828] dark:text-white underline underline-offset-4 hover:text-[#e42b0c]"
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
