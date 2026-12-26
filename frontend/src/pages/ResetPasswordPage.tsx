import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Loader2, AlertTriangle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { authService } from "../services/authService";
import { isAxiosError } from "axios";

export const ResetPasswordPage = () => {
    const [searchParams] = useSearchParams();
    const email = searchParams.get("email") || "";
    const token = searchParams.get("token") || "";

    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [isSuccess, setIsSuccess] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!email || !token) {
            setMessage("Invalid password reset link. Please request a new one.");
            setIsSuccess(false);
            return;
        }

        if (newPassword !== confirmPassword) {
            setMessage("Passwords do not match.");
            setIsSuccess(false);
            return;
        }

        const hasUpperCase = /[A-Z]/.test(newPassword);
        const hasLowerCase = /[a-z]/.test(newPassword);
        const hasNumbers = /\d/.test(newPassword);
        const hasNonalphas = /[^a-zA-Z0-9]/.test(newPassword);

        if (newPassword.length < 6 || !hasUpperCase || !hasLowerCase || !hasNumbers || !hasNonalphas) {
            setMessage(
                "Password must be at least 6 characters and contain an uppercase letter, lowercase letter, number, and special character."
            );
            setIsSuccess(false);
            return;
        }

        setLoading(true);
        setMessage("");
        setIsSuccess(false);

        try {
            const res = await authService.resetPassword({ email, token, newPassword });
            setIsSuccess(true);
            setMessage(res.message || "Password has been successfully reset.");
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
                                SET NEW PASSWORD
                            </span>
                            <h1 className="text-[26px] leading-[1.2] font-extrabold tracking-[-0.025em] text-[#0F172A]">
                                Choose a new password
                            </h1>
                            <p className="text-sm text-slate-600 mt-1.5">
                                Enter and confirm your new FzpERP password.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-4">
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
                                    htmlFor="reset-new-password"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    New Password
                                </label>
                                <div className="relative">
                                    <input
                                        id="reset-new-password"
                                        type={showPassword ? "text" : "password"}
                                        required
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl pl-4 pr-11 text-sm text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                        placeholder="Enter new password"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-1"
                                        aria-label="Toggle password visibility"
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="reset-confirm-password"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Confirm Password
                                </label>
                                <input
                                    id="reset-confirm-password"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-4 text-sm text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                                    placeholder="Repeat new password"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-12 mt-2 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                                {loading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <>
                                        <span>Save New Password</span>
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
