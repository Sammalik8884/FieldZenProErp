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
        <div className="min-h-[100dvh] bg-[#f5f5f5] dark:bg-[#141414] text-[#101828] dark:text-[#f5f5f5] flex flex-col">
            <header className="h-16 bg-white dark:bg-[#1f1f1f] border-b border-[#e5e7eb] dark:border-[#2a2a2a] px-6 flex items-center justify-between">
                <a href="/landing" className="text-xl font-semibold tracking-tight text-black dark:text-white">
                    FieldZenPro<span className="text-[#e42b0c]">*</span>
                </a>
                <Link
                    to="/login"
                    className="px-3.5 py-2 rounded-lg border border-[#d4d4d4] dark:border-[#3a3a3a] text-xs font-medium uppercase tracking-[0.025em] text-[#101828] dark:text-[#f5f5f5] hover:bg-[#f5f5f5] dark:hover:bg-[#262626]"
                >
                    Sign In
                </Link>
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
                        <div className="mb-6">
                            <span className="inline-block border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.3px] text-[#4a5565] dark:text-[#99a1af] mb-3">
                                SET NEW PASSWORD
                            </span>
                            <h1 className="text-[28px] leading-[1.2] font-normal tracking-[-0.025em] text-[#101828] dark:text-white">
                                Choose a new password
                            </h1>
                            <p className="text-sm text-[#4a5565] dark:text-[#99a1af] mt-1.5">
                                Enter and confirm your new FieldZenPro password.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-4">
                            {message && (
                                <div
                                    className={`border text-sm p-3.5 rounded-lg flex items-start gap-2.5 ${
                                        isSuccess
                                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                                            : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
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
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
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
                                        className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg pl-4 pr-11 text-sm text-[#101828] dark:text-white focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                        placeholder="Enter new password"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#676767] hover:text-[#101828] p-1"
                                        aria-label="Toggle password visibility"
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="reset-confirm-password"
                                    className="block text-xs font-medium uppercase tracking-[0.3px] text-[#364153] dark:text-[#d4d4d4]"
                                >
                                    Confirm Password
                                </label>
                                <input
                                    id="reset-confirm-password"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="w-full h-11 bg-white dark:bg-[#141414] border border-[#d4d4d4] dark:border-[#3a3a3a] rounded-lg px-4 text-sm text-[#101828] dark:text-white focus:outline-none focus:border-[#101828] dark:focus:border-white"
                                    placeholder="Repeat new password"
                                />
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
