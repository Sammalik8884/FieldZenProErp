import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";
import { authService } from "../services/authService";
import { isAxiosError } from "axios";

export const ForgotPasswordPage = () => {
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [isSuccess, setIsSuccess] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setMessage("");
        setIsSuccess(false);

        try {
            const res = await authService.forgotPassword({ email });
            setIsSuccess(true);
            setMessage(res.message || "Reset link has been sent to your inbox.");
        } catch (error: any) {
            setIsSuccess(false);
            if (isAxiosError(error) && error.response?.data?.error) {
                setMessage(error.response.data.error);
            } else {
                setMessage("An error occurred. Please try again later.");
            }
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
                    <Link
                        to="/login"
                        className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-900 hover:border-[#1E3A8A] hover:text-[#1E3A8A] shrink-0"
                    >
                        Sign In
                    </Link>
                </div>
            </header>

            <main className="flex-1 flex items-center justify-center px-4 py-12">
                <div className="w-full max-w-[440px]">
                    <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
                        <div className="mb-6">
                            <span className="inline-block bg-[#EFF6FF] border border-[#BFDBFE] rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A8A] mb-3">
                                ACCOUNT RECOVERY
                            </span>
                            <h1 className="text-[26px] leading-[1.2] font-extrabold tracking-[-0.025em] text-[#0F172A]">
                                Reset your password
                            </h1>
                            <p className="text-sm text-slate-600 mt-1.5">
                                Enter your work email to receive a password reset link.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-5">
                            {message && (
                                <div
                                    className={`border text-sm p-3.5 rounded-xl flex items-start gap-2.5 font-medium ${
                                        isSuccess
                                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                            : "bg-amber-50 border-amber-200 text-amber-900"
                                    }`}
                                >
                                    {isSuccess ? (
                                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                                    ) : (
                                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                    )}
                                    <span>{message}</span>
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="forgot-email"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Work Email
                                </label>
                                <input
                                    id="forgot-email"
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full h-12 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                    placeholder="name@company.com"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-12 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                                {loading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <>
                                        <span>Send Reset Link</span>
                                        <ArrowRight className="h-4 w-4" />
                                    </>
                                )}
                            </button>
                        </form>
                    </div>
                </div>
            </main>
        </div>
    );
};
