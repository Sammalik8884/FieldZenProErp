import { createContext, useContext, useState, useEffect, useMemo, ReactNode, useCallback } from "react";
import { CountryCode, CountryProfileConfig, FormatMoneyOptions, formatCompanyMoney, getCountryProfile, normalizeCountryCode } from "../utils/countryProfile";
import { UserDto, LoginDto, RegisterDto, PlanFeature } from "../types/auth";
import { authService } from "../services/authService";
import { apiClient, isImpersonating } from "../services/apiClient";
import { clearTrialCache } from "../components/TrialBanner";

interface AuthContextType {
    user: UserDto | null;
    isAuthenticated: boolean;
    login: (credentials: LoginDto) => Promise<any | void>;
    loginStepTwo: (tempToken: string, tenantId: number, credentials?: LoginDto) => Promise<void>;
    register: (credentials: RegisterDto) => Promise<any>;
    logout: () => void;
    hasRole: (allowedRoles: string[]) => boolean;
    hasCapability: (cap: string | string[]) => boolean;
    hasFeature: (feature: PlanFeature) => boolean;
    isModuleEnabled: (moduleKey?: string) => boolean;
    refreshPlanFeatures: () => Promise<void>;
    refreshCompanyMe: () => Promise<void>;
    countryCode: CountryCode;
    companyCurrency: string;
    countryProfile: CountryProfileConfig;
    formatMoney: (amount: number | string | null | undefined, options?: FormatMoneyOptions & { currencyOverride?: string | null }) => string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Reasons the server only reveals AFTER the password has been verified, so they are safe to show to the user.
const SAFE_LOGIN_ERROR_CODES = ["account_inactive", "company_suspended", "account_locked", "rate_limited"];

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<UserDto | null>(() => authService.getCurrentUser());
    const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => authService.isAuthenticated());

    // Silently refresh planFeatures from the backend on every app load.
    const refreshPlanFeatures = useCallback(async () => {
        if (!authService.isAuthenticated()) return;
        // Skip for platform owner impersonation sessions
        if (isImpersonating()) return;
        try {
            const response = await apiClient.get<{ planFeatures: number; planName: string; status: string }>(
                "/subscription/refresh-features"
            );
            const { planFeatures } = response.data;
            setUser((prev) => {
                if (!prev) return prev;
                const updated = { ...prev, planFeatures };
                sessionStorage.setItem("user", JSON.stringify(updated));
                return updated;
            });
        } catch {
            // Silently swallow - the user's cached planFeatures are still functional
        }
    }, []);

    // Refresh tenant capabilities, enabledModules, impersonation flags, and company profile on mount/login
    const refreshCompanyMe = useCallback(async () => {
        if (!authService.isAuthenticated()) return;
        try {
            const response = await apiClient.get<{
                tenantId?: number;
                userId?: string;
                email?: string;
                roles?: string[];
                capabilities?: string[];
                enabledModules?: string[];
                impersonatedBy?: string | null;
                impersonationReadOnly?: boolean;
                company?: {
                    displayName?: string;
                    legalName?: string;
                    logoUrl?: string;
                    countryCode?: string;
                    currency?: string;
                    timeZone?: string;
                };
            }>("/company/me");
            const data = response.data;

            if (data?.impersonatedBy) {
                sessionStorage.setItem("fzp_impersonating", "1");
                sessionStorage.setItem("fzp_impersonated_by", data.impersonatedBy);
                sessionStorage.setItem("fzp_impersonation_readonly", data.impersonationReadOnly ? "1" : "0");
            }

            setUser((prev) => {
                if (!prev) return prev;
                const resolvedCompanyName =
                    data?.company?.displayName ||
                    data?.company?.legalName ||
                    prev.companyName;
                const updated: UserDto = {
                    ...prev,
                    id: data?.userId || prev.id,
                    email: data?.email || prev.email,
                    roles: Array.isArray(data?.roles) && data.roles.length > 0 ? data.roles : prev.roles,
                    capabilities: Array.isArray(data?.capabilities) ? data.capabilities : (prev.capabilities ?? []),
                    companyName: resolvedCompanyName,
                    countryCode: data?.company?.countryCode || prev.countryCode,
                    currency: data?.company?.currency || prev.currency,
                    timeZone: data?.company?.timeZone || prev.timeZone,
                    enabledModules: Array.isArray(data?.enabledModules) ? data.enabledModules : prev.enabledModules,
                    impersonatedBy: data?.impersonatedBy !== undefined ? data.impersonatedBy : prev.impersonatedBy,
                    impersonationReadOnly:
                        data?.impersonationReadOnly !== undefined
                            ? data.impersonationReadOnly
                            : prev.impersonationReadOnly,
                };
                sessionStorage.setItem("user", JSON.stringify(updated));
                return updated;
            });
        } catch {
            // Silently swallow - cached user metadata remains intact
        }
    }, []);

    // Refresh on app load & login
    useEffect(() => {
        if (isAuthenticated) {
            refreshPlanFeatures();
            refreshCompanyMe();
        }
    }, [isAuthenticated, refreshPlanFeatures, refreshCompanyMe]);

    const completeSignIn = (data: any) => {
        // Access token (per tab) + rotating refresh token (shared). The password is never stored.
        authService.persistSession(data);

        const userObj: UserDto = {
            email: data.email,
            fullName: data.fullName,
            designation: data.designation,
            roles: data.roles,
            planFeatures: data.planFeatures,
            capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
            companyName: data.companyName,
            enabledModules: Array.isArray(data.enabledModules) ? data.enabledModules : undefined,
            countryCode: data.countryCode,
            currency: data.currency,
            timeZone: data.timeZone,
        };
        sessionStorage.setItem("user", JSON.stringify(userObj));
        setUser(userObj);
        setIsAuthenticated(true);
    };

    const login = async (credentials: LoginDto) => {
        try {
            const data = await authService.login(credentials);
            if (data.requiresTenantSelection) {
                return data;
            }
            if (data.token) {
                completeSignIn(data);
            } else {
                throw new Error("Invalid email or password.");
            }
        } catch (error: any) {
            const code = error.response?.data?.code;
            if (SAFE_LOGIN_ERROR_CODES.includes(code)) {
                throw new Error(
                    error.response?.data?.error ||
                        error.response?.data?.message ||
                        "Sign in is not possible right now."
                );
            }
            if (error.response && error.response.status === 401) {
                throw new Error("Invalid email or password.");
            }
            throw new Error(
                error.response?.data?.message ||
                    error.response?.data?.error ||
                    error.message ||
                    "Login failed. Please check your credentials."
            );
        }
    };

    const loginStepTwo = async (tempToken: string, tenantId: number, _credentials?: LoginDto) => {
        try {
            const data = await authService.loginStepTwo(tempToken, tenantId);
            if (data.token) {
                completeSignIn(data);
            } else {
                throw new Error("Invalid workspace selection.");
            }
        } catch (error: any) {
            throw new Error(error.response?.data?.error || error.message || "Login failed during workspace selection.");
        }
    };

    const register = async (credentials: RegisterDto) => {
        const data = await authService.register(credentials);
        return data;
    };

    const logout = () => {
        authService.logout();
        clearTrialCache();
        setUser(null);
        setIsAuthenticated(false);
    };

    const hasRole = (allowedRoles: string[]) => {
        if (!user || !user.roles || user.roles.length === 0) return false;
        return user.roles.some((role: string) => allowedRoles.includes(role));
    };

    const hasCapability = useCallback(
        (cap: string | string[]) => {
            if (!user) return false;
            if (user.roles?.some((role: string) => role === "CEO" || role === "Admin")) {
                return true;
            }
            const userCaps = user.capabilities ?? [];
            if (userCaps.length === 0) return false;
            const requested = Array.isArray(cap) ? cap : [cap];
            return requested.some((c) => userCaps.includes(c));
        },
        [user]
    );

    const hasFeature = (feature: PlanFeature) => {
        if (!user || user.planFeatures === undefined || user.planFeatures === null) return false;
        return (user.planFeatures & feature) === feature;
    };

    const isModuleEnabled = useCallback(
        (moduleKey?: string) => {
            if (!moduleKey) return true;
            if (!Array.isArray(user?.enabledModules)) return true;
            const normalized = moduleKey.trim().toLowerCase();
            return user.enabledModules.some((m) => m.trim().toLowerCase() === normalized);
        },
        [user?.enabledModules]
    );

    const countryCode = normalizeCountryCode(user?.countryCode);
    const countryProfile = useMemo(() => getCountryProfile(countryCode), [countryCode]);
    const companyCurrency = (user?.currency || countryProfile.defaultCurrency || "PKR").toUpperCase();
    const formatMoney = useCallback(
        (amount: number | string | null | undefined, options?: FormatMoneyOptions & { currencyOverride?: string | null }) =>
            formatCompanyMoney(amount, options?.currencyOverride || companyCurrency, options),
        [companyCurrency]
    );

    return (
        <AuthContext.Provider
            value={{
                user,
                isAuthenticated,
                login,
                loginStepTwo,
                register,
                logout,
                hasRole,
                hasCapability,
                hasFeature,
                isModuleEnabled,
                refreshPlanFeatures,
                refreshCompanyMe,
                countryCode,
                companyCurrency,
                countryProfile,
                formatMoney,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
};
