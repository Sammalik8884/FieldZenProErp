import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
    Check,
    Copy,
    Download,
    ExternalLink,
    KeyRound,
    Loader2,
    Lock,
    ShieldCheck,
} from "lucide-react";
import toast from "react-hot-toast";
import {
    extractPlatformError,
    isPlatformAuthenticated,
    platformApi,
    setPlatformSession,
} from "./platformApi";
import { QrCodeSvg } from "./QrCodeSvg";

type LoginPhase =
    | { step: "credentials" }
    | {
          step: "enroll_totp";
          enrollmentToken: string;
          secretBase32: string;
          otpauthUri: string;
          email: string;
      }
    | {
          step: "require_totp";
          challengeToken: string;
          email: string;
      }
    | {
          step: "recovery_codes";
          email: string;
          recoveryCodes: string[];
      };

const formatSecretKey = (secret: string): string =>
    secret
        .replace(/\s+/g, "")
        .toUpperCase()
        .replace(/(.{4})/g, "$1 ")
        .trim();

export const PlatformLoginPage: React.FC = () => {
    const navigate = useNavigate();
    const [phase, setPhase] = useState<LoginPhase>({ step: "credentials" });

    // Credentials
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");

    // TOTP / Recovery code
    const [code, setCode] = useState("");
    const [useRecoveryMode, setUseRecoveryMode] = useState(false);

    // Recovery vault acknowledgement
    const [savedConfirmed, setSavedConfirmed] = useState(false);
    const [copiedSecret, setCopiedSecret] = useState(false);
    const [copiedCodes, setCopiedCodes] = useState(false);

    // Request status
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    // If already authenticated and not currently viewing freshly minted recovery codes, go to /platform
    if (isPlatformAuthenticated() && phase.step !== "recovery_codes") {
        return <Navigate to="/platform" replace />;
    }

    const handleCredentialsSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const res = await platformApi.login(email.trim(), password);
            setCode("");
            if (res.status === "enroll_totp") {
                setPhase({
                    step: "enroll_totp",
                    enrollmentToken: res.enrollmentToken,
                    secretBase32: res.secretBase32,
                    otpauthUri: res.otpauthUri,
                    email: res.email,
                });
            } else {
                setPhase({
                    step: "require_totp",
                    challengeToken: res.challengeToken,
                    email: res.email,
                });
            }
        } catch (err) {
            setError(extractPlatformError(err, "Invalid platform owner credentials."));
        } finally {
            setLoading(false);
        }
    };

    const handleConfirmEnrollment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (phase.step !== "enroll_totp") return;
        const cleanCode = code.replace(/\s+/g, "");
        if (!cleanCode) {
            setError("Enter the 6-digit code from your authenticator app.");
            return;
        }
        setError("");
        setLoading(true);
        try {
            const res = await platformApi.confirmTotp(phase.enrollmentToken, cleanCode);
            setPlatformSession(res.token, res.email);
            if (Array.isArray(res.recoveryCodes) && res.recoveryCodes.length > 0) {
                setPhase({
                    step: "recovery_codes",
                    email: res.email,
                    recoveryCodes: res.recoveryCodes,
                });
            } else {
                toast.success("Authenticator enrolled. Welcome to Control Center.");
                navigate("/platform", { replace: true });
            }
        } catch (err) {
            setError(extractPlatformError(err, "Invalid verification code. Check your device clock and try again."));
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyChallenge = async (e: React.FormEvent) => {
        e.preventDefault();
        if (phase.step !== "require_totp") return;
        const cleanCode = code.trim();
        if (!cleanCode) {
            setError("Enter your 6-digit TOTP code or a single-use recovery code.");
            return;
        }
        setError("");
        setLoading(true);
        try {
            const res = await platformApi.verifyTotp(phase.challengeToken, cleanCode);
            setPlatformSession(res.token, res.email);
            toast.success("Platform Control Center unlocked.");
            navigate("/platform", { replace: true });
        } catch (err) {
            setError(extractPlatformError(err, "Verification failed. Please check your TOTP or recovery code."));
        } finally {
            setLoading(false);
        }
    };

    const handleCopySecret = async (secret: string) => {
        try {
            await navigator.clipboard.writeText(secret.replace(/\s+/g, ""));
            setCopiedSecret(true);
            toast.success("Secret key copied to clipboard.");
            setTimeout(() => setCopiedSecret(false), 2000);
        } catch {
            toast.error("Unable to copy automatically. Please select and copy the key.");
        }
    };

    const handleCopyRecoveryCodes = async (codes: string[]) => {
        try {
            await navigator.clipboard.writeText(codes.join("\n"));
            setCopiedCodes(true);
            toast.success("Recovery codes copied to clipboard.");
            setTimeout(() => setCopiedCodes(false), 2000);
        } catch {
            toast.error("Unable to copy automatically.");
        }
    };

    const handleDownloadRecoveryCodes = (ownerEmail: string, codes: string[]) => {
        const content = [
            "FIELDZENPRO PLATFORM CONTROL CENTER — SINGLE-USE RECOVERY CODES",
            `Owner Account: ${ownerEmail}`,
            `Generated At: ${new Date().toISOString()}`,
            "---------------------------------------------------------------",
            "Keep these codes offline in an encrypted password manager.",
            "Each recovery code can only be used ONCE.",
            "",
            ...codes.map((c, idx) => `${String(idx + 1).padStart(2, "0")}. ${c}`),
            "",
        ].join("\r\n");

        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "fieldzenpro-platform-recovery-codes.txt";
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        setSavedConfirmed(true);
    };

    return (
        <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-between">
            {/* Top Carbon Bar */}
            <header className="bg-white text-[#0F172A] border-b border-slate-200 px-6 py-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="text-lg font-extrabold tracking-tight">
                        <span className="text-[#1E3A8A]">Fzp</span><span className="text-[#F97316]">ERP</span>
                    </div>
                    <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest rounded-md bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]">
                        PLATFORM CONTROL
                    </span>
                </div>
                <span className="text-xs text-slate-500 hidden sm:inline">
                    Multi-Tenant Command Deck · Hardware/TOTP Protected
                </span>
            </header>

            {/* Centered Paper Card */}
            <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
                <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-sm p-6 sm:p-8">
                    {phase.step === "credentials" && (
                        <>
                            <div className="mb-6">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-[#4a5565] mb-3">
                                    <Lock className="w-3.5 h-3.5 text-[#1E3A8A]" />
                                    Super Admin Authentication
                                </div>
                                <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
                                    Platform Control Center
                                </h1>
                                <p className="text-sm text-[#4a5565] mt-1">
                                    Sign in with your platform owner credentials to manage global multi-tenant workspaces &amp; subscriptions.
                                </p>
                            </div>

                            {error && (
                                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#364153] mb-1.5">
                                        Owner Email
                                    </label>
                                    <input
                                        type="email"
                                        required
                                        autoFocus
                                        autoComplete="username"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder="owner@fieldzenpro.com"
                                        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#364153] mb-1.5">
                                        Password
                                    </label>
                                    <input
                                        type="password"
                                        required
                                        autoComplete="current-password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="••••••••••••"
                                        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                                    />
                                </div>

                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="w-full mt-2 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    {loading ? (
                                        <>
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                            Verifying Credentials...
                                        </>
                                    ) : (
                                        "Continue to 2FA Verification"
                                    )}
                                </button>
                            </form>
                        </>
                    )}

                    {phase.step === "enroll_totp" && (
                        <>
                            <div className="mb-5">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-[#4a5565] mb-3">
                                    <ShieldCheck className="w-3.5 h-3.5 text-[#1E3A8A]" />
                                    Mandatory Authenticator Setup
                                </div>
                                <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
                                    Enroll Two-Factor Authentication
                                </h1>
                                <p className="text-xs text-[#4a5565] mt-1 leading-relaxed">
                                    Scan the offline QR code below using Google Authenticator, Microsoft Authenticator, or 1Password for{" "}
                                    <strong className="text-[#0F172A]">{phase.email}</strong>.
                                </p>
                            </div>

                            <div className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-4 mb-4 flex flex-col items-center gap-3">
                                <QrCodeSvg value={phase.otpauthUri} size={176} />

                                <div className="w-full">
                                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#4a5565] mb-1">
                                        <span>Manual Base32 Setup Key</span>
                                        <a
                                            href={phase.otpauthUri}
                                            className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline normal-case font-semibold"
                                        >
                                            Open App
                                            <ExternalLink className="w-3 h-3" />
                                        </a>
                                    </div>
                                    <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                                        <code className="flex-1 text-xs font-mono font-semibold text-[#0F172A] select-all break-all">
                                            {formatSecretKey(phase.secretBase32)}
                                        </code>
                                        <button
                                            type="button"
                                            onClick={() => handleCopySecret(phase.secretBase32)}
                                            className="p-1.5 rounded-md border border-slate-200 hover:bg-[#F8FAFC] text-[#364153] shrink-0 cursor-pointer"
                                            title="Copy Base32 Secret"
                                        >
                                            {copiedSecret ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {error && (
                                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleConfirmEnrollment} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#364153] mb-1.5">
                                        6-Digit Authenticator Code
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9\s]{6,8}"
                                        maxLength={7}
                                        required
                                        autoFocus
                                        value={code}
                                        onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))}
                                        placeholder="000000"
                                        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                                    />
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPhase({ step: "credentials" });
                                            setError("");
                                        }}
                                        className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#364153] cursor-pointer"
                                    >
                                        Back
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={loading || code.length < 6}
                                        className="flex-1 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {loading ? (
                                            <>
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                                Activating 2FA...
                                            </>
                                        ) : (
                                            "Confirm & Generate Recovery Codes"
                                        )}
                                    </button>
                                </div>
                            </form>
                        </>
                    )}

                    {phase.step === "require_totp" && (
                        <>
                            <div className="mb-6">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-[#4a5565] mb-3">
                                    <KeyRound className="w-3.5 h-3.5 text-[#1E3A8A]" />
                                    Step 2 of 2 · TOTP Challenge
                                </div>
                                <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
                                    Two-Factor Verification
                                </h1>
                                <p className="text-xs text-[#4a5565] mt-1">
                                    Signed in as <strong className="text-[#0F172A]">{phase.email}</strong>.{" "}
                                    {useRecoveryMode
                                        ? "Enter one of your 10 single-use recovery codes."
                                        : "Enter the 6-digit code from your authenticator app."}
                                </p>
                            </div>

                            {error && (
                                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleVerifyChallenge} className="space-y-4">
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-xs font-semibold uppercase tracking-wider text-[#364153]">
                                            {useRecoveryMode ? "Single-Use Recovery Code" : "6-Digit TOTP Code"}
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setUseRecoveryMode((prev) => !prev);
                                                setCode("");
                                                setError("");
                                            }}
                                            className="text-xs font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                                        >
                                            {useRecoveryMode ? "Use 6-digit TOTP instead" : "Use a recovery code"}
                                        </button>
                                    </div>

                                    {useRecoveryMode ? (
                                        <input
                                            type="text"
                                            required
                                            autoFocus
                                            value={code}
                                            onChange={(e) => setCode(e.target.value.toUpperCase())}
                                            placeholder="XXXX-XXXX"
                                            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                                        />
                                    ) : (
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={12}
                                            required
                                            autoFocus
                                            value={code}
                                            onChange={(e) => setCode(e.target.value.trim())}
                                            placeholder="000000"
                                            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                                        />
                                    )}
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPhase({ step: "credentials" });
                                            setCode("");
                                            setError("");
                                        }}
                                        className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#364153] cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={loading || !code.trim()}
                                        className="flex-1 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {loading ? (
                                            <>
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                                Verifying...
                                            </>
                                        ) : (
                                            "Verify & Enter Control Center"
                                        )}
                                    </button>
                                </div>
                            </form>
                        </>
                    )}

                    {phase.step === "recovery_codes" && (
                        <>
                            <div className="mb-4">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-bold uppercase tracking-wider text-emerald-800 mb-3">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Save Emergency Recovery Codes
                                </div>
                                <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
                                    10 Single-Use Recovery Codes
                                </h1>
                                <p className="text-xs text-[#4a5565] mt-1 leading-relaxed">
                                    Store these codes in a secure vault now. They will <strong>never be shown again</strong>, and each code works once if you lose your authenticator device.
                                </p>
                            </div>

                            <div className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-3.5 mb-4">
                                <div className="grid grid-cols-2 gap-2">
                                    {phase.recoveryCodes.map((rc, idx) => (
                                        <div
                                            key={rc}
                                            className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5 font-mono text-xs font-semibold text-[#0F172A] flex items-center justify-between"
                                        >
                                            <span className="text-[#8a8a8a] text-[10px] mr-1.5">
                                                {String(idx + 1).padStart(2, "0")}.
                                            </span>
                                            <span className="tracking-wider select-all">{rc}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 mb-4">
                                <button
                                    type="button"
                                    onClick={() => handleCopyRecoveryCodes(phase.recoveryCodes)}
                                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                                >
                                    {copiedCodes ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                    )}
                                    Copy Codes
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        handleDownloadRecoveryCodes(phase.email, phase.recoveryCodes)
                                    }
                                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    Download .txt
                                </button>
                            </div>

                            <label className="flex items-start gap-2.5 text-xs text-[#364153] mb-4 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={savedConfirmed}
                                    onChange={(e) => setSavedConfirmed(e.target.checked)}
                                    className="mt-0.5 rounded border-slate-300 accent-[#1E3A8A]"
                                />
                                <span>
                                    I have copied or downloaded these 10 single-use recovery codes to a safe offline location.
                                </span>
                            </label>

                            <button
                                type="button"
                                disabled={!savedConfirmed}
                                onClick={() => navigate("/platform", { replace: true })}
                                className="w-full bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold text-sm py-2.5 px-4 rounded-lg transition-colors cursor-pointer"
                            >
                                Enter Platform Control Center
                            </button>
                        </>
                    )}
                </div>
            </main>

            <footer className="py-4 text-center text-xs text-[#676767]">
                FzpERP Multi-Tenant Platform Control · Restricted Super Admin Surface
            </footer>
        </div>
    );
};
