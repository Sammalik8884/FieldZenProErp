import { apiClient } from "./apiClient";
import { AuditLogDto } from "../types/system";

export interface AuditLogItemDto extends AuditLogDto {
    friendlyEntityName?: string;
    changedByEmail?: string;
    changedByDesignation?: string;
}

export interface PaginatedAuditLogsResponse {
    items: AuditLogItemDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    hasNextPage: boolean;
    stats: {
        total: number;
        created: number;
        updated: number;
        deleted: number;
        activeUsers: number;
    };
    users: { id: string; fullName: string; email: string; designation?: string }[];
    entities: { key: string; label: string }[];
}

export interface AuditLogsQuery {
    page?: number;
    pageSize?: number;
    userId?: string;
    entityName?: string;
    action?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    onlyUserActions?: boolean;
}

export const auditService = {
    getQuotationHistory: async (id: number): Promise<AuditLogDto[]> => {
        try {
            const response = await apiClient.get<AuditLogDto[]>(`/Audit/quotation/${id}`);
            return response.data;
        } catch (error: any) {
            if (error.response?.status === 404) return [];
            throw error;
        }
    },
    getRecentLogs: async (entityName?: string): Promise<AuditLogDto[]> => {
        try {
            const url = entityName ? `/Audit/recent?entityName=${encodeURIComponent(entityName)}` : `/Audit/recent`;
            const response = await apiClient.get<AuditLogDto[]>(url);
            return response.data;
        } catch (error: any) {
            if (error.response?.status === 404) return [];
            throw error;
        }
    },
    getPaginatedLogs: async (query: AuditLogsQuery): Promise<PaginatedAuditLogsResponse> => {
        const params = new URLSearchParams();
        params.set("page", String(query.page || 1));
        params.set("pageSize", String(query.pageSize || 25));
        params.set("onlyUserActions", String(query.onlyUserActions ?? true));
        if (query.userId) params.set("userId", query.userId);
        if (query.entityName) params.set("entityName", query.entityName);
        if (query.action && query.action !== "all") params.set("action", query.action);
        if (query.search) params.set("search", query.search);
        if (query.startDate) params.set("startDate", query.startDate);
        if (query.endDate) params.set("endDate", query.endDate);

        const response = await apiClient.get<PaginatedAuditLogsResponse>(`/Audit/logs?${params.toString()}`);
        return response.data;
    },
};
