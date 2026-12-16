import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";

interface RoleProtectedRouteProps {
    allowedRoles: string[];
    requiredCapabilities?: string[];
}

export const RoleProtectedRoute = ({ allowedRoles, requiredCapabilities }: RoleProtectedRouteProps) => {
    const { isAuthenticated, hasRole, hasCapability } = useAuth();

    if (!isAuthenticated) {
        return <Navigate to="/login" replace />;
    }

    const isRoleAllowed = allowedRoles.length > 0 && hasRole(allowedRoles);
    const isCapabilityAllowed = Boolean(
        requiredCapabilities && requiredCapabilities.length > 0 && hasCapability(requiredCapabilities)
    );

    if (!isRoleAllowed && !isCapabilityAllowed) {
        return <Navigate to="/" replace />;
    }

    return <Outlet />;
};
