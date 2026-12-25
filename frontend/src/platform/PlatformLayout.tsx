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
            .catch(() => {});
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
        <div className="flex h-screen w-full overflow-hidden bg-[#F8FAFC] text-[#0F172A]">
            {mobileOpen && (
                <div
                    className="fixed inset-0 bg-slate-900/35 z-40 lg:hidden"
                    onClick={() => setMobileOpen(false)}
                />
            )}

            {/* Clean White FieldZenPro Navigation Sidebar */}
            <aside
                className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 text-slate-900 flex flex-col justify-between shrink-0 transition-transform duration-200 ${
                    mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
                }`}
            >
                <div>
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="h-8 w-8 rounded-lg bg-[#1E3A8A] text-white font-extrabold text-xs inline-flex items-center justify-center">
                                    FZ
                                </span>
                                <span className="text-lg font-extrabold tracking-tight">
                                    <span className="text-[#1E3A8A]">Fzp</span>
                                    <span className="text-[#F97316]">ERP</span>
                                </span>
                            </div>
                            <div className="mt-2 inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[10px] font-extrabold uppercase tracking-wider text-[#1E3A8A]">
                                PLATFORM HQ
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMobileOpen(false)}
                            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <nav className="px-3 py-4 space-y-1">
                        <div className="px-3 pb-2 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                            Super Admin Control
                        </div>
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon;
                            return (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    end={item.end}
                                    className={({ isActive }) =>
                                        `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-colors border ${
                                            isActive
                                                ? "bg-blue-50 text-[#1E3A8A] border-blue-200"
                                                : "text-slate-700 border-transparent hover:bg-slate-100 hover:text-slate-950"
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

                <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
                    <div className="rounded-xl bg-white border border-slate-200 px-3 py-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>TOTP Verified Session</span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate mt-1" title={owner?.email}>
                            {owner?.email || "Platform Owner"}
                        </div>
                        {owner?.lastLoginAt && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                                Last login: {formatPlatformDateTime(owner.lastLoginAt)}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                    >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
                <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => setMobileOpen(true)}
                            className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                        >
                            <Menu className="w-4 h-4" />
                        </button>
                        <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] truncate">
                            {currentSection}
                        </h2>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-600" />
                            <span className="font-bold text-emerald-900">
                                {owner?.email || "Platform Owner"}
                            </span>
                        </div>
                    </div>
                </header>

                <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
                    <div className="max-w-[1360px] mx-auto w-full">
                        <Outlet />
                    </div>
                </main>
            </div>
        </div>
    );
};
