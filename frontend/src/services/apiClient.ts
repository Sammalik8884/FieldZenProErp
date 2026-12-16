import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import toast from "react-hot-toast";

// ─────────────────────────────────────────────────────────────────────────────
// Single source of truth for the API address. Every module (axios, SignalR,
// image URLs, platform control center) derives from these two constants.
// ─────────────────────────────────────────────────────────────────────────────
export const API_BASE_URL: string = import.meta.env.VITE_API_URL || "http://localhost:5269/api";
export const SERVER_BASE_URL: string = API_BASE_URL.replace(/\/api\/?$/, "").replace(/\/$/, "");

// ── Token storage ────────────────────────────────────────────────────────────
// access token + user: per tab (sessionStorage)   |   refresh token: shared (localStorage)
const TOKEN_KEY = "token";
const USER_KEY = "user";
const REFRESH_KEY = "fzp_refresh";
const IMPERSONATING_KEY = "fzp_impersonating";
const IMPERSONATION_READONLY_KEY = "fzp_impersonation_readonly";
const IMPERSONATED_BY_KEY = "fzp_impersonated_by";

export const getAccessToken = (): string | null => sessionStorage.getItem(TOKEN_KEY);
export const getRefreshToken = (): string | null => localStorage.getItem(REFRESH_KEY);
export const isImpersonating = (): boolean => sessionStorage.getItem(IMPERSONATING_KEY) === "1";
export const isImpersonationReadOnly = (): boolean => sessionStorage.getItem(IMPERSONATION_READONLY_KEY) === "1";
export const getImpersonatedBy = (): string | null => sessionStorage.getItem(IMPERSONATED_BY_KEY);

/** Persist the tokens returned by login / login-step-two / refresh. */
export const persistTokens = (data: { token?: string; refreshToken?: string | null }) => {
    if (data.token) sessionStorage.setItem(TOKEN_KEY, data.token);
    if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken);
};

/**
 * Starts an audited platform impersonation session in tenant sessionStorage
 * without disturbing fzp_platform_token or any normal owner refresh token.
 */
export const setImpersonationSession = (payload: {
    token: string;
    readOnly?: boolean;
    impersonatedBy?: string;
    user?: any;
    [key: string]: any;
}) => {
    const rawUser = payload.user || payload;
    const readOnly = Boolean(payload.readOnly);
    sessionStorage.setItem(TOKEN_KEY, payload.token);
    sessionStorage.setItem(IMPERSONATING_KEY, "1");
    sessionStorage.setItem(IMPERSONATION_READONLY_KEY, readOnly ? "1" : "0");
    if (payload.impersonatedBy) {
        sessionStorage.setItem(IMPERSONATED_BY_KEY, payload.impersonatedBy);
    } else {
        sessionStorage.removeItem(IMPERSONATED_BY_KEY);
    }

    const userObj = {
        id: rawUser.id || rawUser.userId,
        email: rawUser.email || "",
        fullName: rawUser.fullName || rawUser.name || rawUser.email || "Support Session",
        designation: rawUser.designation || "",
        roles: Array.isArray(rawUser.roles)
            ? rawUser.roles
            : rawUser.role
            ? [rawUser.role]
            : ["CEO"],
        planFeatures: typeof rawUser.planFeatures === "number" ? rawUser.planFeatures : 31,
        capabilities: Array.isArray(rawUser.capabilities) ? rawUser.capabilities : [],
        companyName: rawUser.companyName || payload.companyName || undefined,
        enabledModules: Array.isArray(rawUser.enabledModules) ? rawUser.enabledModules : undefined,
        impersonatedBy: payload.impersonatedBy || rawUser.impersonatedBy || null,
        impersonationReadOnly: readOnly,
    };
    sessionStorage.setItem(USER_KEY, JSON.stringify(userObj));
};

/** Removes everything tenant-auth-related. Impersonation sessions never touch platform tokens or owner refresh tokens. */
export const clearAuthStorage = () => {
    const impersonating = isImpersonating();
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(IMPERSONATING_KEY);
    sessionStorage.removeItem(IMPERSONATION_READONLY_KEY);
    sessionStorage.removeItem(IMPERSONATED_BY_KEY);
    sessionStorage.removeItem("fzp_dismissed_announcements");
    sessionStorage.removeItem("erp_creds");
    localStorage.removeItem("erp_creds");
    if (!impersonating) localStorage.removeItem(REFRESH_KEY);
};

// Security: older versions stored the user's password (base64) in the browser. Purge it unconditionally.
sessionStorage.removeItem("erp_creds");
localStorage.removeItem("erp_creds");

// ── Axios instance ───────────────────────────────────────────────────────────
export const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        "Content-Type": "application/json",
    },
});

apiClient.interceptors.request.use(
    (config) => {
        const token = getAccessToken();
        if (token && config.headers) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        // If sending FormData, remove the default Content-Type so axios
        // can auto-set multipart/form-data with the correct boundary
        if (config.data instanceof FormData) {
            delete config.headers["Content-Type"];
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Server codes that mean "this login is over - do not try to refresh".
const FORCED_LOGOUT_CODES = new Set([
    "session_revoked",
    "account_inactive",
    "company_suspended",
    "invalid_refresh_token",
    "session_expired",
]);

let loggingOut = false;
const forceLogout = (message?: string) => {
    if (loggingOut) return;
    loggingOut = true;

    const wasImpersonating = isImpersonating();
    const hasPlatformSession = Boolean(sessionStorage.getItem("fzp_platform_token"));
    const refreshToken = getRefreshToken();

    if (refreshToken && !wasImpersonating) {
        // Best effort - tell the server to revoke the session. Bare axios: no interceptors, no loops.
        axios.post(`${API_BASE_URL}/Auth/logout`, { refreshToken }, { timeout: 5000 }).catch(() => undefined);
    }

    clearAuthStorage();
    if (message) toast.error(message, { id: "auth-logout", duration: 6000 });

    const targetPath = wasImpersonating && hasPlatformSession ? "/platform/companies" : "/login";

    if (window.location.pathname !== targetPath) {
        window.location.href = targetPath;
    } else {
        loggingOut = false;
    }
};

// ── Refresh (single-flight, safe across tabs) ────────────────────────────────
let refreshInFlight: Promise<string | null> | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const callRefresh = async (refreshToken: string, allowRetry: boolean): Promise<string | null> => {
    try {
        const res = await axios.post(`${API_BASE_URL}/Auth/refresh`, { refreshToken }, { timeout: 15000 });
        persistTokens(res.data);
        return res.data?.token ?? null;
    } catch (e) {
        const err = e as AxiosError<{ code?: string }>;
        // 409 concurrent_refresh: another tab rotated the token a moment ago. Pick up its result and retry once.
        if (err.response?.status === 409 && allowRetry) {
            await sleep(600);
            const latest = getRefreshToken();
            if (latest) return callRefresh(latest, false);
        }
        return null;
    }
};

const refreshAccessToken = (): Promise<string | null> => {
    if (!refreshInFlight) {
        const refreshToken = getRefreshToken();
        refreshInFlight = (refreshToken ? callRefresh(refreshToken, true) : Promise.resolve(null)).finally(() => {
            refreshInFlight = null;
        });
    }
    return refreshInFlight;
};

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

apiClient.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<any>) => {
        const originalRequest = error.config as RetriableConfig | undefined;
        const status = error.response?.status;
        const data = error.response?.data;

        if (status === 400) {
            if (data && data.errors) {
                // Standard .NET validation error response
                const errorMessages = Object.values(data.errors).flat().join("\n");
                if (errorMessages) toast.error(errorMessages);
                else if (data.title) toast.error(data.title);
            } else if (typeof data === "string") {
                toast.error(data);
            } else if (data && data.message) {
                toast.error(data.message);
            }
        }

        // Someone else saved this record after it was opened here: tell the user instead of failing silently.
        if (status === 409 && data?.code === "concurrency_conflict") {
            toast.error(
                data?.error || "This record was modified by another user. Please refresh to load the latest version.",
                { id: "concurrency-conflict", duration: 7000 }
            );
        }

        const code: string | undefined =
            data?.code ?? (error.response?.headers?.["x-auth-error"] as string | undefined);

        // Friendly toast handling for Read-Only Support Impersonation and Disabled Modules
        if (status === 403 && code === "impersonation_readonly") {
            toast.error(
                data?.error ||
                    data?.message ||
                    "Read-Only Support Session: Write operations are disabled while inspecting this workspace.",
                { id: "impersonation-readonly", duration: 5000 }
            );
            return Promise.reject(error);
        }

        if (status === 403 && code === "module_disabled") {
            toast.error(
                data?.error ||
                    data?.message ||
                    "This module is currently disabled for your company's subscription plan.",
                { id: "module-disabled", duration: 5000 }
            );
            return Promise.reject(error);
        }

        if (!originalRequest) return Promise.reject(error);

        // Login / refresh / logout calls report their own errors to the caller.
        if (originalRequest.url?.includes("/Auth/")) {
            return Promise.reject(error);
        }

        // The server told us this login is finished (revoked, deactivated, company suspended...).
        if ((status === 401 || status === 403) && code && FORCED_LOGOUT_CODES.has(code)) {
            forceLogout(data?.error || data?.message || "Your session has ended. Please sign in again.");
            return Promise.reject(error);
        }

        if (status === 401 && !originalRequest._retry) {
            originalRequest._retry = true;

            // Impersonation sessions have no refresh token - when they expire the support session is simply over.
            if (isImpersonating()) {
                forceLogout("The support session has ended.");
                return Promise.reject(error);
            }

            const newToken = await refreshAccessToken();
            if (newToken) {
                originalRequest.headers.Authorization = `Bearer ${newToken}`;
                return apiClient(originalRequest);
            }

            forceLogout();
        }
        return Promise.reject(error);
    }
);

// If another tab signs out (refresh token removed), sign this tab out too (never affects /platform/* or impersonation).
window.addEventListener("storage", (e) => {
    if (
        e.key === REFRESH_KEY &&
        e.newValue === null &&
        getAccessToken() &&
        !isImpersonating() &&
        !window.location.pathname.startsWith("/platform")
    ) {
        clearAuthStorage();
        if (window.location.pathname !== "/login") window.location.href = "/login";
    }
});
