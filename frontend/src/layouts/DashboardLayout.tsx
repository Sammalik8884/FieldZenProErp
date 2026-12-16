import { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { TrialBanner, TrialExpiredWall, useTrialEnforcement } from "../components/TrialBanner";
import { ImpersonationBanner } from "../components/ImpersonationBanner";
import { PlatformAnnouncementBanner } from "../components/PlatformAnnouncementBanner";
import { MeetingAlertModal } from "../components/common/MeetingAlertModal";

export const DashboardLayout = () => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth >= 1024 : true
    );
    const isTrialExpired = useTrialEnforcement();
    const location = useLocation();

    // Auto-close sidebar on mobile navigation
    useEffect(() => {
        if (window.innerWidth < 1024) {
            setIsSidebarOpen(false);
        }
    }, [location.pathname]);

    // Handle resize (Chromebooks, split-screen, mobile rotation)
    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1024) {
                setIsSidebarOpen(true);
            } else {
                setIsSidebarOpen(false);
            }
        };

        window.addEventListener("resize", handleResize);
        const handleCloseSidebar = () => setIsSidebarOpen(false);
        window.addEventListener("closeSidebar", handleCloseSidebar);

        return () => {
            window.removeEventListener("resize", handleResize);
            window.removeEventListener("closeSidebar", handleCloseSidebar);
        };
    }, []);

    return (
        <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden w-full max-w-[100vw]">
            <ImpersonationBanner />

            <div className="flex flex-1 min-h-0 overflow-hidden w-full">
                {/* Blocking wall for expired trials */}
                {isTrialExpired && <TrialExpiredWall />}

                {/* Mobile Sidebar Overlay */}
                {isSidebarOpen && (
                    <div
                        className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40 lg:hidden transition-all duration-300"
                        onClick={() => setIsSidebarOpen(false)}
                    />
                )}

                <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

                <div className="flex-1 flex flex-col relative w-full h-full min-w-0 overflow-hidden">
                    <Header onMenuClick={() => setIsSidebarOpen((prev) => !prev)} />
                    <TrialBanner />
                    <main className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-8 relative z-10 custom-scrollbar bg-background w-full">
                        <div className="animate-fade-in max-w-[1600px] mx-auto w-full">
                            <PlatformAnnouncementBanner />
                            <Outlet />
                        </div>
                    </main>
                </div>

                <MeetingAlertModal />
            </div>
        </div>
    );
};
