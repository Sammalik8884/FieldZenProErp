import axios, { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import toast from "react-hot-toast";
import {
    addToHttpOutbox,
    getCachedApiResponse,
    isEffectivelyOnline,
    setCachedApiResponse,
} from "./db";

// ─────────────────────────────────────────────────────────────────────────────
// Single source of truth for the API address. Every module (axios, SignalR,
// image URLs, platform control center) derives from these two constants.
// ─────────────────────────────────────────────────────────────────────────────
export const API_BASE_URL: string = import.meta.env.VITE_API_URL || "http://localhost:5269/api";
export const SERVER_BASE_URL: string = API_BASE_URL.replace(/\/api\/?$/, "").replace(/\/$/, "");

// ── Token storage ────────────────────────────────────────────────────────────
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

export const persistTokens = (data: { token?: string; refreshToken?: string | null }) => {
    if (data.token) sessionStorage.setItem(TOKEN_KEY, data.token);
    if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken);
};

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

sessionStorage.removeItem("erp_creds");
localStorage.removeItem("erp_creds");

// ── Offline Cache & Queue Helpers ────────────────────────────────────────────
function getUserScopePrefix(): string {
    try {
        const raw = sessionStorage.getItem(USER_KEY);
        if (!raw) return "anon";
        const u = JSON.parse(raw);
        return `${u.companyName || "t"}_${u.id || u.email || "u"}`;
    } catch {
        return "anon";
    }
}

function buildCacheKey(config: InternalAxiosRequestConfig): string {
    const url = (config.url || "").replace(/^https?:\/\/[^/]+\/api/i, "");
    const paramsStr = config.params ? `?${JSON.stringify(config.params)}` : "";
    return `${getUserScopePrefix()}::${url}${paramsStr}`;
}

function describeOfflineMutation(method: string, url: string): string {
    const clean = url.replace(/^\/+/, "").split("?")[0];
    const seg = clean.split("/")[0] || "Record";
    const friendly = seg
        .replace(/supplyquotation/i, "Supply Quotation")
        .replace(/salesinvoice/i, "Sales Invoice")
        .replace(/quotation/i, "Quotation")
        .replace(/workorders?/i, "Work Order")
        .replace(/cheques?/i, "Cheque")
        .replace(/employeeinfo/i, "Employee")
        .replace(/procurement/i, "Procurement Request")
        .replace(/amountrequestforms?/i, "Amount Request")
        .replace(/expenses?/i, "Expense")
        .replace(/customers?/i, "Client");
    const verb =
        method === "DELETE" ? "Delete" : method === "PUT" || method === "PATCH" ? "Update" : "Create";
    return `${verb} ${friendly}`;
}

function buildOfflineReadFallback(url: string): any {
    const low = url.toLowerCase();
    if (low.includes("/audit/logs")) {
        return {
            items: [],
            totalCount: 0,
            page: 1,
            pageSize: 25,
            hasNextPage: false,
            stats: { total: 0, created: 0, updated: 0, deleted: 0, activeUsers: 0 },
            users: [],
            entities: [],
        };
    }
    if (low.includes("/activity") && !low.includes("estimator") && !low.includes("sales")) {
        if (low.includes("/stats")) return { totalActivities: 0, activitiesByDate: {}, activitiesByAction: {} };
        return { data: [], totalCount: 0, page: 1, pageSize: 25 };
    }
    if (low.includes("estimator-activity")) {
        return { estimatorsSummary: [], startDate: new Date().toISOString(), endDate: new Date().toISOString() };
    }
    if (low.includes("/metrics") || low.includes("/company/")) {
        return {};
    }
    return [];
}

function canQueueOfflineMutation(method: string, url: string, data: any, responseType?: string): boolean {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return false;
    if (responseType === "blob" || data instanceof FormData) return false;
    const low = url.toLowerCase();
    if (low.includes("/auth/") || low.includes("/platform/") || low.includes("/ai/") || low.includes("/sync/")) {
        return false;
    }
    return true;
}

async function queueRequestOffline(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    const method = (config.method || "POST").toUpperCase() as "POST" | "PUT" | "PATCH" | "DELETE";
    const url = config.url || "/";
    let parsedBody = config.data;
    if (typeof parsedBody === "string") {
        try {
            parsedBody = JSON.parse(parsedBody);
        } catch {
            // Keep string body
        }
    }
    const id =
        typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const label = describeOfflineMutation(method, url);

    await addToHttpOutbox({
        id,
        method,
        url,
        data: parsedBody,
        label,
        createdAt: new Date().toISOString(),
    });

    toast.success(`Saved on this device (Offline Mode) — "${label}" will send automatically when back online.`, {
        id: `offline-save-${label}`,
        duration: 4500,
    });

    const echo =
        parsedBody && typeof parsedBody === "object"
            ? { id: Date.now(), ...parsedBody, _savedOffline: true }
            : { message: "Saved offline", _savedOffline: true };

    return {
        data: echo,
        status: 202,
        statusText: "Saved Offline",
        headers: { "x-fzp-offline-queued": "1" },
        config,
    };
}

// ── Axios instance ───────────────────────────────────────────────────────────
export const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        "Content-Type": "application/json",
    },
});

export type OfflineCapableConfig = InternalAxiosRequestConfig & {
    _retry?: boolean;
    _bypassOffline?: boolean;
};

apiClient.interceptors.request.use(
    (config: OfflineCapableConfig) => {
        const token = getAccessToken();
        if (token && config.headers) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        if (config.data instanceof FormData) {
            delete config.headers["Content-Type"];
        }

        // Intercept cleanly when device is offline or user enabled Work Offline Mode
        if (!config._bypassOffline && !isEffectivelyOnline()) {
            const method = (config.method || "get").toUpperCase();
            const url = config.url || "";

            if (method === "GET" && config.responseType !== "blob") {
                config.adapter = async (cfg) => {
                    const cached = await getCachedApiResponse(buildCacheKey(cfg));
                    return {
                        data: cached ? cached.data : buildOfflineReadFallback(url),
                        status: 200,
                        statusText: cached ? "OK (Offline Copy)" : "OK (Offline Empty)",
                        headers: { "x-fzp-offline": "1" },
                        config: cfg,
                    };
                };
            } else if (canQueueOfflineMutation(method, url, config.data, config.responseType)) {
                config.adapter = async (cfg) => queueRequestOffline(cfg);
            }
        }

        return config;
    },
    (error) => Promise.reject(error)
);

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

    if (refreshToken && !wasImpersonating && isEffectivelyOnline()) {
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

let refreshInFlight: Promise<string | null> | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const callRefresh = async (refreshToken: string, allowRetry: boolean): Promise<string | null> => {
    try {
        const res = await axios.post(`${API_BASE_URL}/Auth/refresh`, { refreshToken }, { timeout: 15000 });
        persistTokens(res.data);
        return res.data?.token ?? null;
    } catch (e) {
        const err = e as AxiosError<{ code?: string }>;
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

apiClient.interceptors.response.use(
    (response) => {
        const method = (response.config.method || "get").toUpperCase();
        const isOfflineSynthetic = response.headers?.["x-fzp-offline"] === "1";
        if (
            method === "GET" &&
            !isOfflineSynthetic &&
            response.config.responseType !== "blob" &&
            response.status >= 200 &&
            response.status < 300
        ) {
            setCachedApiResponse(buildCacheKey(response.config), response.config.url || "", response.data);
        }
        return response;
    },
    async (error: AxiosError<any>) => {
        const originalRequest = error.config as OfflineCapableConfig | undefined;
        const status = error.response?.status;
        const data = error.response?.data;

        // Real network drop fallback mid-request
        if (originalRequest && !originalRequest._bypassOffline && !error.response && error.code === "ERR_NETWORK") {
            const method = (originalRequest.method || "get").toUpperCase();
            const url = originalRequest.url || "";
            if (method === "GET" && originalRequest.responseType !== "blob") {
                const cached = await getCachedApiResponse(buildCacheKey(originalRequest));
                if (cached) {
                    return {
                        data: cached.data,
                        status: 200,
                        statusText: "OK (Offline Fallback)",
                        headers: { "x-fzp-offline": "1" },
                        config: originalRequest,
                    };
                }
            } else if (canQueueOfflineMutation(method, url, originalRequest.data, originalRequest.responseType)) {
                return queueRequestOffline(originalRequest);
            }
        }

        if (status === 400) {
            if (data && data.errors) {
                const errorMessages = Object.values(data.errors).flat().join("\n");
                if (errorMessages) toast.error(errorMessages);
                else if (data.title) toast.error(data.title);
            } else if (typeof data === "string") {
                toast.error(data);
            } else if (data && data.message) {
                toast.error(data.message);
            }
        }

        if (status === 409 && data?.code === "concurrency_conflict") {
            toast.error(
                data?.error ||
                    "This record was modified by another user. Please refresh to load the latest version.",
                { id: "concurrency-conflict", duration: 7000 }
            );
        }

        const code: string | undefined =
            data?.code ?? (error.response?.headers?.["x-auth-error"] as string | undefined);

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

        if (originalRequest.url?.includes("/Auth/")) {
            return Promise.reject(error);
        }

        if ((status === 401 || status === 403) && code && FORCED_LOGOUT_CODES.has(code)) {
            forceLogout(data?.error || data?.message || "Your session has ended. Please sign in again.");
            return Promise.reject(error);
        }

        if (status === 401 && !originalRequest._retry) {
            originalRequest._retry = true;

            if (isImpersonating()) {
                forceLogout("The support session has ended.");
                return Promise.reject(error);
            }

            if (!isEffectivelyOnline()) {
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
