import { useState, useEffect, Suspense, lazy } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { TrialBanner, TrialExpiredWall, useTrialEnforcement } from "../components/TrialBanner";
import { ImpersonationBanner } from "../components/ImpersonationBanner";
import { PlatformAnnouncementBanner } from "../components/PlatformAnnouncementBanner";
import { MeetingAlertModal } from "../components/common/MeetingAlertModal";
import { CommandPalette } from "../components/navigation/CommandPalette";
import { recordRecentPage } from "../components/navigation/navRegistry";
import { OrderfulPageSkeleton } from "../App";
import { useAuth } from "../auth/AuthContext";

const ZenCopilotDrawer = lazy(() => import("../components/ai/ZenCopilotDrawer"));

export const DashboardLayout = () => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth >= 1024 : true
    );
    const isTrialExpired = useTrialEnforcement();
    const location = useLocation();
    const { isModuleEnabled } = useAuth();

    // Auto-close sidebar on mobile navigation & record recent workspace visit
    useEffect(() => {
        if (window.innerWidth < 1024) {
            setIsSidebarOpen(false);
        }
        recordRecentPage(location.pathname);
    }, [location.pathname]);

    // Handle resize (Chromebooks, split-screen, mobile rotation) & buffer early Zen AI open events while lazy chunk downloads
    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1024) {
                setIsSidebarOpen(true);
            } else {
                setIsSidebarOpen(false);
            }
        };

        const handleEarlyZenOpen = (event: Event) => {
            if (!(window as any).__fzpZenReady) {
                const custom = event as CustomEvent;
                (window as any).__fzpPendingZenOpen = custom.detail || { open: true };
            }
        };

        window.addEventListener("resize", handleResize);
        const handleCloseSidebar = () => setIsSidebarOpen(false);
        window.addEventListener("closeSidebar", handleCloseSidebar);
        window.addEventListener("fzp:open-zen-ai", handleEarlyZenOpen);

        return () => {
            window.removeEventListener("resize", handleResize);
            window.removeEventListener("closeSidebar", handleCloseSidebar);
            window.removeEventListener("fzp:open-zen-ai", handleEarlyZenOpen);
        };
    }, []);

    return (
        <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden w-full max-w-[100vw]">
            <ImpersonationBanner />
            <CommandPalette />
            {isModuleEnabled("ai_copilot") && (
                <Suspense fallback={null}>
                    <ZenCopilotDrawer />
                </Suspense>
            )}

            <div className="flex flex-1 min-h-0 overflow-hidden w-full">
                {/* Blocking wall for expired trials */}
                {isTrialExpired && <TrialExpiredWall />}

                {/* Mobile Sidebar Overlay */}
                {isSidebarOpen && (
                    <div
                        className="fixed inset-0 bg-black/35 backdrop-blur-[1px] z-40 lg:hidden transition-opacity duration-200"
                        onClick={() => setIsSidebarOpen(false)}
                    />
                )}

                <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

                <div className="flex-1 flex flex-col relative w-full h-full min-w-0 overflow-hidden">
                    <Header onMenuClick={() => setIsSidebarOpen((prev) => !prev)} />
                    <TrialBanner />
                    <main className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-6 lg:p-8 relative z-10 custom-scrollbar bg-background w-full">
                        <div className="max-w-[1600px] mx-auto w-full">
                            <PlatformAnnouncementBanner />
                            <Suspense fallback={<OrderfulPageSkeleton />}>
                                <Outlet />
                            </Suspense>
                        </div>
                    </main>
                </div>

                <MeetingAlertModal />
            </div>
        </div>
    );
};
