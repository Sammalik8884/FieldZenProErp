import axios, { AxiosError } from "axios";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../services/apiClient";
import {
    CreatePlatformTenantPayload,
    PlatformAnnouncementDto,
    PlatformAuditLogDto,
    PlatformConfirmTotpResponse,
    PlatformImpersonateResponse,
    PlatformInvoiceDto,
    PlatformLoginResponse,
    PlatformOverviewDto,
    PlatformOwnerMeDto,
    PlatformPagedTenants,
    PlatformTenantDetail,
    PlatformTenantUserDto,
    PlatformVerifyTotpResponse,
    UpdatePlatformTenantPayload,
} from "./platformTypes";

export const PLATFORM_TOKEN_KEY = "fzp_platform_token";
export const PLATFORM_EMAIL_KEY = "fzp_platform_email";

export const getPlatformToken = (): string | null => sessionStorage.getItem(PLATFORM_TOKEN_KEY);
export const getPlatformEmail = (): string | null => sessionStorage.getItem(PLATFORM_EMAIL_KEY);
export const isPlatformAuthenticated = (): boolean => Boolean(getPlatformToken());

export const setPlatformSession = (token: string, email?: string) => {
    sessionStorage.setItem(PLATFORM_TOKEN_KEY, token);
    if (email) {
        sessionStorage.setItem(PLATFORM_EMAIL_KEY, email);
    }
};

export const clearPlatformSession = () => {
    sessionStorage.removeItem(PLATFORM_TOKEN_KEY);
    sessionStorage.removeItem(PLATFORM_EMAIL_KEY);
};

export const platformHttp = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        "Content-Type": "application/json",
    },
});

platformHttp.interceptors.request.use(
    (config) => {
        const token = getPlatformToken();
        if (token && config.headers) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (err) => Promise.reject(err)
);

platformHttp.interceptors.response.use(
    (res) => res,
    (error: AxiosError<any>) => {
        const status = error.response?.status;
        const url = error.config?.url || "";
        const isAuthFlow =
            url.includes("/platform/auth/login") ||
            url.includes("/platform/auth/confirm-totp") ||
            url.includes("/platform/auth/verify-totp");

        if (status === 401 && !isAuthFlow) {
            clearPlatformSession();
            toast.error("Platform Control session expired. Please verify TOTP to continue.", {
                id: "platform-auth-expired",
            });
            if (!window.location.pathname.startsWith("/platform/login")) {
                window.location.href = "/platform/login";
            }
        }
        return Promise.reject(error);
    }
);

export const extractPlatformError = (err: unknown, fallback = "Operation failed."): string => {
    const axiosErr = err as AxiosError<any>;
    const data = axiosErr?.response?.data;
    if (!data) return axiosErr?.message || fallback;
    if (typeof data === "string") return data;
    if (data.error) return data.error;
    if (data.message) return data.message;
    if (data.errors && typeof data.errors === "object") {
        const joined = Object.values(data.errors).flat().join(" ");
        if (joined) return joined;
    }
    if (data.title) return data.title;
    return fallback;
};

const unwrapArray = <T>(raw: any): T[] => {
    if (Array.isArray(raw)) return raw;
    if (raw && Array.isArray(raw.items)) return raw.items;
    return [];
};

export const platformApi = {
    // ── 1. Auth ──────────────────────────────────────────────────────────────
    login: async (email: string, password: string): Promise<PlatformLoginResponse> => {
        const res = await platformHttp.post<PlatformLoginResponse>("/platform/auth/login", {
            email,
            password,
        });
        return res.data;
    },

    confirmTotp: async (
        enrollmentToken: string,
        code: string
    ): Promise<PlatformConfirmTotpResponse> => {
        const res = await platformHttp.post<PlatformConfirmTotpResponse>(
            "/platform/auth/confirm-totp",
            { enrollmentToken, code }
        );
        return res.data;
    },

    verifyTotp: async (
        challengeToken: string,
        code: string
    ): Promise<PlatformVerifyTotpResponse> => {
        const res = await platformHttp.post<PlatformVerifyTotpResponse>(
            "/platform/auth/verify-totp",
            { challengeToken, code }
        );
        return res.data;
    },

    getMe: async (): Promise<PlatformOwnerMeDto> => {
        const res = await platformHttp.get<PlatformOwnerMeDto>("/platform/auth/me");
        if (res.data?.email) {
            sessionStorage.setItem(PLATFORM_EMAIL_KEY, res.data.email);
        }
        return res.data;
    },

    logout: async (): Promise<void> => {
        try {
            if (getPlatformToken()) {
                await platformHttp.post("/platform/auth/logout");
            }
        } catch {
            // Best-effort revocation
        } finally {
            clearPlatformSession();
        }
    },

    // ── 2. Overview ──────────────────────────────────────────────────────────
    getOverview: async (): Promise<PlatformOverviewDto> => {
        const res = await platformHttp.get<PlatformOverviewDto>("/platform/overview");
        return res.data;
    },

    // ── 3. Tenants ───────────────────────────────────────────────────────────
    listTenants: async (params: {
        search?: string;
        status?: string;
        plan?: string;
        page?: number;
        pageSize?: number;
    }): Promise<PlatformPagedTenants> => {
        const res = await platformHttp.get<PlatformPagedTenants>("/platform/tenants", {
            params: {
                search: params.search || "",
                status: params.status || "all",
                plan: params.plan || "",
                page: params.page ?? 1,
                pageSize: params.pageSize ?? 25,
            },
        });
        const data = res.data;
        if (Array.isArray(data)) {
            return {
                items: data,
                totalCount: data.length,
                page: params.page ?? 1,
                pageSize: params.pageSize ?? 25,
            };
        }
        return {
            items: Array.isArray(data?.items) ? data.items : [],
            totalCount: data?.totalCount ?? 0,
            page: data?.page ?? (params.page ?? 1),
            pageSize: data?.pageSize ?? (params.pageSize ?? 25),
        };
    },

    createTenant: async (payload: CreatePlatformTenantPayload): Promise<any> => {
        const res = await platformHttp.post("/platform/tenants", payload);
        return res.data;
    },

    getTenant: async (id: number): Promise<PlatformTenantDetail> => {
        const res = await platformHttp.get<PlatformTenantDetail>(`/platform/tenants/${id}`);
        return res.data;
    },

    updateTenant: async (
        id: number,
        payload: UpdatePlatformTenantPayload
    ): Promise<PlatformTenantDetail> => {
        const res = await platformHttp.put<PlatformTenantDetail>(
            `/platform/tenants/${id}`,
            payload
        );
        return res.data;
    },

    suspendTenant: async (id: number, reason: string): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/suspend`, { reason });
        return res.data;
    },

    reactivateTenant: async (id: number): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/reactivate`);
        return res.data;
    },

    softDeleteTenant: async (id: number, reason?: string): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/soft-delete`, {
            reason: reason || undefined,
        });
        return res.data;
    },

    restoreTenant: async (id: number): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/restore`);
        return res.data;
    },

    purgeTenant: async (
        id: number,
        payload: { totpCode: string; confirmCompanyName: string }
    ): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/purge`, payload);
        return res.data;
    },

    exportTenantZip: async (id: number): Promise<void> => {
        const res = await platformHttp.get(`/platform/tenants/${id}/export`, {
            responseType: "blob",
        });
        const blob = new Blob([res.data], { type: "application/zip" });
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute("download", `company-${id}-export.zip`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    },

    listTenantUsers: async (id: number): Promise<PlatformTenantUserDto[]> => {
        const res = await platformHttp.get(`/platform/tenants/${id}/users`);
        return unwrapArray<PlatformTenantUserDto>(res.data);
    },

    createTenantUser: async (
        id: number,
        payload: {
            fullName: string;
            email: string;
            password: string;
            role: string;
            designation?: string;
        }
    ): Promise<any> => {
        const res = await platformHttp.post(`/platform/tenants/${id}/users`, payload);
        return res.data;
    },

    toggleTenantUserActive: async (id: number, userId: string): Promise<any> => {
        const res = await platformHttp.post(
            `/platform/tenants/${id}/users/${encodeURIComponent(userId)}/toggle-active`
        );
        return res.data;
    },

    resetTenantUserPassword: async (
        id: number,
        userId: string,
        newPassword: string
    ): Promise<any> => {
        const res = await platformHttp.post(
            `/platform/tenants/${id}/users/${encodeURIComponent(userId)}/reset-password`,
            { newPassword }
        );
        return res.data;
    },

    impersonateTenantUser: async (
        id: number,
        payload: { userId: string; reason: string; readOnly: boolean }
    ): Promise<PlatformImpersonateResponse> => {
        const res = await platformHttp.post<PlatformImpersonateResponse>(
            `/platform/tenants/${id}/impersonate`,
            payload
        );
        return res.data;
    },

    // ── 4. Subscriptions & Multi-Currency Billing ────────────────────────────
    listInvoices: async (params?: {
        tenantId?: number | string;
        status?: string;
    }): Promise<PlatformInvoiceDto[]> => {
        const res = await platformHttp.get("/platform/billing/invoices", {
            params: {
                tenantId: params?.tenantId || undefined,
                status: params?.status && params.status !== "all" ? params.status : undefined,
            },
        });
        return unwrapArray<PlatformInvoiceDto>(res.data);
    },

    createInvoice: async (payload: {
        tenantId: number;
        periodLabel: string;
        amountPkr: number;
        /** Invoice currency (PKR/USD/AED/SAR/GBP). */
        currency?: string;
        /** Amount in `currency`; amountPkr is kept for backward compatibility. */
        amount?: number;
        dueDate: string;
        notes?: string;
    }): Promise<PlatformInvoiceDto> => {
        const res = await platformHttp.post<PlatformInvoiceDto>(
            "/platform/billing/invoices",
            payload
        );
        return res.data;
    },

    markInvoicePaid: async (
        id: number,
        payload: {
            paymentMethod: string;
            paymentReference: string;
            extendDays?: number;
        }
    ): Promise<any> => {
        const res = await platformHttp.post(
            `/platform/billing/invoices/${id}/mark-paid`,
            payload
        );
        return res.data;
    },

    // ── 5. Announcements ─────────────────────────────────────────────────────
    listAnnouncements: async (): Promise<PlatformAnnouncementDto[]> => {
        const res = await platformHttp.get("/platform/announcements");
        return unwrapArray<PlatformAnnouncementDto>(res.data);
    },

    createAnnouncement: async (payload: {
        title: string;
        message: string;
        severity: string;
        expiresAt?: string | null;
    }): Promise<PlatformAnnouncementDto> => {
        const res = await platformHttp.post<PlatformAnnouncementDto>(
            "/platform/announcements",
            payload
        );
        return res.data;
    },

    deleteAnnouncement: async (id: number): Promise<void> => {
        await platformHttp.delete(`/platform/announcements/${id}`);
    },

    // ── 6. Audit Logs ────────────────────────────────────────────────────────
    listAuditLogs: async (params?: {
        search?: string;
        tenantId?: number | string;
        limit?: number;
    }): Promise<PlatformAuditLogDto[]> => {
        const res = await platformHttp.get("/platform/audit-logs", {
            params: {
                search: params?.search || undefined,
                tenantId: params?.tenantId || undefined,
                limit: params?.limit ?? 100,
            },
        });
        return unwrapArray<PlatformAuditLogDto>(res.data);
    },
};
