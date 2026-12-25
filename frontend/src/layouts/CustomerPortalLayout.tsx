import { Outlet, NavLink } from "react-router-dom";
import { LogOut, LayoutDashboard, Receipt } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { ImpersonationBanner } from "../components/ImpersonationBanner";
import { PlatformAnnouncementBanner } from "../components/PlatformAnnouncementBanner";

export const CustomerPortalLayout = () => {
    const { user, logout } = useAuth();

    return (
        <div className="min-h-screen bg-background text-foreground flex flex-col w-full">
            <ImpersonationBanner />
            {/* Top Navigation Bar */}
            <header className="sticky top-0 z-40 border-b border-border bg-card px-4 sm:px-6 py-3.5 flex items-center justify-between elevation-1">
                <div className="flex items-center space-x-3">
                    <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-black text-sm tracking-tighter shadow-sm">
                        FZ
                    </div>
                    <div>
                        <div className="text-sm font-extrabold tracking-tight flex items-baseline">
                            <span className="text-primary">Fzp</span>
                            <span className="text-orange-500">ERP</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Customer Portal</div>
                    </div>
                </div>

                <nav className="hidden md:flex items-center space-x-1">
                    <NavLink
                        to="/portal"
                        end
                        className={({ isActive }) =>
                            `flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                            }`
                        }
                    >
                        <LayoutDashboard className="h-4 w-4" />
                        <span>Dashboard</span>
                    </NavLink>
                    <NavLink
                        to="/portal/invoices"
                        className={({ isActive }) =>
                            `flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                            }`
                        }
                    >
                        <Receipt className="h-4 w-4" />
                        <span>My Invoices</span>
                    </NavLink>
                </nav>

                <div className="flex items-center space-x-3">
                    <div className="text-right hidden sm:block">
                        <div className="text-sm font-medium leading-none">{user?.fullName || "Customer"}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{user?.email}</div>
                    </div>
                    <div className="h-8 w-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-xs">
                        {user?.fullName?.[0] || "C"}
                    </div>
                    <button
                        onClick={logout}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-destructive hover:bg-destructive/10 transition-all border border-transparent hover:border-destructive/30"
                        title="Sign out"
                    >
                        <LogOut className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Sign out</span>
                    </button>
                </div>
            </header>

            {/* Mobile Sub-Navigation Bar */}
            <div className="md:hidden flex border-b border-border bg-card px-4 py-2 gap-2">
                <NavLink
                    to="/portal"
                    end
                    className={({ isActive }) =>
                        `flex-1 flex items-center justify-center space-x-2 py-2 rounded-lg text-xs font-semibold transition-all ${isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
                        }`
                    }
                >
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    <span>Dashboard</span>
                </NavLink>
                <NavLink
                    to="/portal/invoices"
                    className={({ isActive }) =>
                        `flex-1 flex items-center justify-center space-x-2 py-2 rounded-lg text-xs font-semibold transition-all ${isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
                        }`
                    }
                >
                    <Receipt className="h-3.5 w-3.5" />
                    <span>My Invoices</span>
                </NavLink>
            </div>

            {/* Page Content */}
            <main className="flex-1 px-3 sm:px-6 py-6 md:px-8 max-w-7xl mx-auto w-full">
                <PlatformAnnouncementBanner />
                <Outlet />
            </main>

            {/* Footer */}
            <footer className="border-t border-border py-4 text-center text-xs text-muted-foreground">
                &copy; {new Date().getFullYear()} FzpERP — Secure Customer Portal
            </footer>
        </div>
    );
};
