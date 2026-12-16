import React from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { isPlatformAuthenticated } from "./platformApi";
import { PlatformLoginPage } from "./PlatformLoginPage";
import { PlatformLayout } from "./PlatformLayout";
import { PlatformOverviewPage } from "./PlatformOverviewPage";
import { PlatformCompaniesPage } from "./PlatformCompaniesPage";
import { PlatformCompanyDetailPage } from "./PlatformCompanyDetailPage";
import { PlatformBillingPage } from "./PlatformBillingPage";
import { PlatformAnnouncementsPage } from "./PlatformAnnouncementsPage";
import { PlatformAuditPage } from "./PlatformAuditPage";

const PlatformRequireAuth: React.FC = () => {
    if (!isPlatformAuthenticated()) {
        return <Navigate to="/platform/login" replace />;
    }
    return <Outlet />;
};

const PlatformApp: React.FC = () => {
    return (
        <Routes>
            <Route path="login" element={<PlatformLoginPage />} />
            <Route element={<PlatformRequireAuth />}>
                <Route element={<PlatformLayout />}>
                    <Route index element={<PlatformOverviewPage />} />
                    <Route path="companies" element={<PlatformCompaniesPage />} />
                    <Route path="companies/:id" element={<PlatformCompanyDetailPage />} />
                    <Route path="billing" element={<PlatformBillingPage />} />
                    <Route path="announcements" element={<PlatformAnnouncementsPage />} />
                    <Route path="audit" element={<PlatformAuditPage />} />
                </Route>
            </Route>
            <Route path="*" element={<Navigate to="/platform" replace />} />
        </Routes>
    );
};

export default PlatformApp;
