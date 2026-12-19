import React, { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
    Banknote,
    Building2,
    LayoutDashboard,
    LogOut,
    Megaphone,
    Menu,
    ScrollText,
    ShieldCheck,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { getPlatformEmail, platformApi } from "./platformApi";
import { PlatformOwnerMeDto, formatPlatformDateTime } from "./platformTypes";

const NAV_ITEMS = [
    { label: "Overview", to: "/platform", end: true, icon: LayoutDashboard },
    { label: "Companies", to: "/platform/companies", end: false, icon: Building2 },
    { label: "Subscriptions & Billing", to: "/platform/billing", end: false, icon: Banknote },
    { label: "Announcements", to: "/platform/announcements", end: false, icon: Megaphone },
    { label: "Audit Trail", to: "/platform/audit", end: false, icon: ScrollText },
];

export const PlatformLayout: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const [mobileOpen, setMobileOpen] = useState(false);
    const [owner, setOwner] = useState<PlatformOwnerMeDto | null>(() => {
        const cachedEmail = getPlatformEmail();
        return cachedEmail ? { email: cachedEmail } : null;
    });

    useEffect(() => {
        let cancelled = false;
        platformApi
            .getMe()
            .then((me) => {
                if (!cancelled) setOwner(me);
            })
            .catch(() => {
                // Handled by 401 interceptor if session expired
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        setMobileOpen(false);
    }, [location.pathname]);

    const handleSignOut = async () => {
        await platformApi.logout();
        toast.success("Signed out of Platform Control Center.");
        navigate("/platform/login", { replace: true });
    };

    const currentSection = (() => {
        if (location.pathname.startsWith("/platform/companies")) return "Companies & Subscriptions";
        if (location.pathname.startsWith("/platform/billing")) return "Subscriptions & Multi-Currency Billing";
        if (location.pathname.startsWith("/platform/announcements")) return "Workspace Announcements";
        if (location.pathname.startsWith("/platform/audit")) return "Immutable Audit Trail";
        return "Platform Overview";
    })();

    return (
        <div className="flex h-screen w-full overflow-hidden bg-[#f5f5f5] text-[#101828]">
            {/* Mobile Backdrop */}
            {mobileOpen && (
                <div
                    className="fixed inset-0 bg-black/50 z-40 lg:hidden"
                    onClick={() => setMobileOpen(false)}
                />
            )}

            {/* Carbon Left Navigation Rail (#1f1f1f) */}
            <aside
                className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#1f1f1f] text-white flex flex-col justify-between shrink-0 transition-transform duration-200 ${
                    mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
                }`}
            >
                <div>
                    {/* Brand Header */}
                    <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
                        <div>
                            <div className="text-xl font-extrabold tracking-tight text-white flex items-baseline">
                                FieldZenPro<span className="text-[#e42b0c] ml-0.5">*</span>
                            </div>
                            <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold uppercase tracking-widest text-white/90">
                                PLATFORM CONTROL
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMobileOpen(false)}
                            className="lg:hidden p-1.5 rounded-lg text-[#99a1af] hover:text-white hover:bg-white/10"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {/* Nav Links */}
                    <nav className="px-3 py-4 space-y-1">
                        <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-[#8a8a8a]">
                            Command Deck
                        </div>
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon;
                            return (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    end={item.end}
                                    className={({ isActive }) =>
                                        `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                                            isActive
                                                ? "bg-[#e42b0c] text-white font-semibold shadow-xs"
                                                : "text-[#d4d4d4] hover:bg-white/10 hover:text-white"
                                        }`
                                    }
                                >
                                    <Icon className="w-4 h-4 shrink-0" />
                                    <span>{item.label}</span>
                                </NavLink>
                            );
                        })}
                    </nav>
                </div>

                {/* Bottom Owner Badge & Sign Out */}
                <div className="p-4 border-t border-white/10 space-y-3">
                    <div className="rounded-lg bg-white/5 border border-white/10 px-3 py-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>TOTP Verified Session</span>
                        </div>
                        <div className="text-xs font-medium text-white truncate mt-1" title={owner?.email}>
                            {owner?.email || "Platform Owner"}
                        </div>
                        {owner?.lastLoginAt && (
                            <div className="text-[10px] text-[#99a1af] mt-0.5">
                                Last login: {formatPlatformDateTime(owner.lastLoginAt)}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-red-600/20 hover:border-red-500/40 hover:text-red-200 text-xs font-semibold text-[#d4d4d4] transition-colors cursor-pointer"
                    >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            {/* Right Main Workspace */}
            <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
                {/* Crisp Top Bar */}
                <header className="h-14 bg-white border-b border-[#e5e7eb] px-4 sm:px-8 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => setMobileOpen(true)}
                            className="lg:hidden p-2 rounded-lg border border-[#e5e7eb] text-[#364153] hover:bg-[#f5f5f5]"
                        >
                            <Menu className="w-4 h-4" />
                        </button>
                        <h2 className="text-sm sm:text-base font-bold text-[#101828] truncate">
                            {currentSection}
                        </h2>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#f5f5f5] border border-[#e5e7eb] text-xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span className="font-medium text-[#364153]">
                                {owner?.email || "Platform Owner"}
                            </span>
                        </div>
                    </div>
                </header>

                {/* Vellum Canvas (#f5f5f5) */}
                <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
                    <div className="max-w-[1360px] mx-auto w-full">
                        <Outlet />
                    </div>
                </main>
            </div>
        </div>
    );
};
