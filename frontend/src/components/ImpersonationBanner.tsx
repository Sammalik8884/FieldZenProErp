import React from "react";
import { ShieldAlert, Eye, ArrowLeft, LogOut } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import {
    clearAuthStorage,
    getImpersonatedBy,
    isImpersonating,
    isImpersonationReadOnly,
} from "../services/apiClient";
import { clearTrialCache } from "./TrialBanner";

export const ImpersonationBanner: React.FC = () => {
    const { user } = useAuth();
    const active = isImpersonating() || Boolean(user?.impersonatedBy);

    if (!active) return null;

    const readOnly =
        user?.impersonationReadOnly !== undefined
            ? user.impersonationReadOnly
            : isImpersonationReadOnly();

    const actor = user?.impersonatedBy || getImpersonatedBy();
    const hasPlatformSession = Boolean(sessionStorage.getItem("fzp_platform_token"));

    const handleEndSession = () => {
        clearAuthStorage();
        clearTrialCache();
        window.location.href = hasPlatformSession ? "/platform/companies" : "/login";
    };

    return (
        <div
            className={`w-full z-50 px-4 py-2 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 border-b ${
                readOnly
                    ? "bg-[#1E3A8A] text-white border-[#364153]"
                    : "bg-[#1E3A8A] text-white border-[#b91c1c]"
            }`}
        >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
                {readOnly ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-400/20 text-amber-300 border border-amber-400/40 text-[11px] font-bold uppercase tracking-wider shrink-0">
                        <Eye className="w-3.5 h-3.5" />
                        READ-ONLY
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-black/30 text-white border border-white/30 text-[11px] font-bold uppercase tracking-wider shrink-0">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        FULL ACCESS
                    </span>
                )}

                <span className="truncate">
                    Audited Support Session:{" "}
                    <strong className="font-semibold">
                        {user?.fullName || user?.email || "Tenant User"}
                    </strong>
                    {user?.email && user?.fullName ? ` (${user.email})` : ""}
                    {user?.companyName ? (
                        <>
                            {" "}
                            · <span className="underline decoration-white/40">{user.companyName}</span>
                        </>
                    ) : null}
                    {actor ? (
                        <span className="opacity-80 hidden md:inline"> · Operator: {actor}</span>
                    ) : null}
                </span>
            </div>

            <button
                type="button"
                onClick={handleEndSession}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    readOnly
                        ? "bg-[#1E3A8A] hover:bg-[#1E40AF] text-white"
                        : "bg-[#1E3A8A] hover:bg-[#1E40AF] text-white"
                }`}
            >
                {hasPlatformSession ? (
                    <>
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>End Support Session & Return to Control Center</span>
                    </>
                ) : (
                    <>
                        <LogOut className="w-3.5 h-3.5" />
                        <span>End Support Session</span>
                    </>
                )}
            </button>
        </div>
    );
};
