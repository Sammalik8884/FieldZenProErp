import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { isAuthorizedWorkEmail } from "../utils/authorizedEmails";

interface RoleProtectedRouteProps {
    allowedRoles: string[];
    allowedEmails?: string[];
}

export const RoleProtectedRoute = ({ allowedRoles, allowedEmails }: RoleProtectedRouteProps) => {
    const { isAuthenticated, hasRole, user } = useAuth();

    if (!isAuthenticated) {
        return <Navigate to="/login" replace />;
    }

    const isEmailAllowed = (allowedEmails && user?.email && allowedEmails.map(e => e.toLowerCase()).includes(user.email.toLowerCase())) || isAuthorizedWorkEmail(user?.email);
    const isRoleAllowed = hasRole(allowedRoles) || isAuthorizedWorkEmail(user?.email);

    if (!isRoleAllowed && !isEmailAllowed) {
        return <Navigate to="/" replace />; // Redirect unauthorized users to dashboard
    }

    return <Outlet />;
};
