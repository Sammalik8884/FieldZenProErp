import { apiClient } from "./apiClient";

export interface ZenAiStatusDto {
    configured: boolean;
    boqSpreadsheetReady: boolean;
    boqMediaReady?: boolean;
    provider: string;
    model: string;
    visionModel?: string;
    aiEnabled?: boolean;
    isCeo?: boolean;
    roleScope?: string;
    assignedModules?: string[];
    monthlyQuota: number;
    usedThisMonth: number;
    remainingThisMonth: number;
    userMonthlyLimit?: number | null;
    userUsedThisMonth?: number;
    effectiveRemainingThisMonth?: number;
}

export interface ZenAiUserUsageItemDto {
    userId: string;
    fullName: string;
    email: string;
    primaryRole: string;
    requestsUsed: number;
    roleMonthlyLimit?: number | null;
}

export interface ZenAiGovernanceDto {
    configured: boolean;
    provider: string;
    chatModel: string;
    visionModel: string;
    aiEnabled: boolean;
    yearMonth: string;
    companyMonthlyQuota: number;
    companyMonthlyUsed: number;
    companyRemaining: number;
    promptTokens: number;
    completionTokens: number;
    salesmanMonthlyLimit: number;
    estimationMonthlyLimit: number;
    otherStaffMonthlyLimit: number;
    userBreakdown: ZenAiUserUsageItemDto[];
}

export interface UpdateZenAiGovernanceDto {
    aiEnabled: boolean;
    companyMonthlyQuota: number;
    salesmanMonthlyLimit: number;
    estimationMonthlyLimit: number;
    otherStaffMonthlyLimit: number;
}

export interface ZenConversationSummaryDto {
    id: number;
    title: string;
    createdAt: string;
    updatedAt: string;
    messageCount: number;
}

export interface ZenToolCallTrace {
    name: string;
    summary: string;
}

export interface ZenActionProposalResultDto {
    id?: number | string;
    number?: string;
    title?: string;
    path?: string;
    unmatchedCount?: number;
    unmatchedItems?: string[];
}

export type ZenActionProposalStatus = "Pending" | "Confirmed" | "Cancelled" | "Failed";

export interface ZenActionProposalDto {
    id: number;
    actionType: string;
    summary: string;
    status: ZenActionProposalStatus;
    payload?: any;
    result?: ZenActionProposalResultDto | null;
}

export interface ZenMessageDto {
    id: number;
    role: "user" | "assistant";
    content: string;
    toolCalls?: ZenToolCallTrace[];
    proposal?: ZenActionProposalDto | null;
    createdAt: string;
}

export interface ZenConversationDetailDto {
    id: number;
    title: string;
    createdAt: string;
    updatedAt: string;
    messages: ZenMessageDto[];
}

export interface ZenChatRequestDto {
    conversationId?: number | null;
    message: string;
    currentPath?: string;
}

export interface ZenChatResponseDto {
    conversationId: number;
    conversationTitle: string;
    message: ZenMessageDto;
    usedThisMonth: number;
    remainingThisMonth: number;
}

export type BoqMatchSource =
    | "HistoricalCustomerQuote"
    | "HistoricalCompanyQuote"
    | "ProductCatalog"
    | "ExplicitUserPrice"
    | "UnmatchedReviewRequired"
    | string;

export interface BoqQuoteLineItemDto {
    lineNumber: number;
    referenceNumber?: string | null;
    boqDescription: string;
    matchedDescription?: string | null;
    unit?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    matchSource: BoqMatchSource;
    sourceReference?: string | null;
    confidence: number;
    itemType?: string;
    isMissingFromCatalog?: boolean;
}

export interface BoqQuoteResultDto {
    quotationId: number;
    quoteNumber: string;
    customerName: string;
    editPath: string;
    totalLines: number;
    historicalMatchedCount: number;
    catalogMatchedCount: number;
    unmatchedCount: number;
    unmatchedItems?: string[];
    gstPercentage?: number;
    exchangeRate?: number;
    subTotal: number;
    gstAmount: number;
    grandTotal: number;
    currency: string;
    items: BoqQuoteLineItemDto[];
}

export interface BoqQuoteOptions {
    customerId?: number | null;
    customerName?: string;
    siteId?: number | null;
    quoteHeadline?: string;
    projectCode?: string;
}

export interface BoqTextToQuoteRequestDto extends BoqQuoteOptions {
    boqText: string;
}

export function formatConfidencePercent(confidence: number | undefined | null): number | null {
    if (confidence === undefined || confidence === null || !Number.isFinite(confidence) || confidence <= 0) {
        return null;
    }
    if (confidence <= 1) {
        return Math.round(confidence * 100);
    }
    return Math.min(100, Math.round(confidence));
}

export function getMatchSourceMeta(matchSource: BoqMatchSource): {
    label: string;
    tone: "emerald" | "slate" | "amber";
} {
    switch (matchSource) {
        case "HistoricalCustomerQuote":
            return { label: "Customer History", tone: "emerald" };
        case "HistoricalCompanyQuote":
            return { label: "Company History", tone: "emerald" };
        case "ProductCatalog":
            return { label: "Catalog", tone: "slate" };
        case "ExplicitUserPrice":
            return { label: "Custom Price", tone: "slate" };
        case "UnmatchedReviewRequired":
        default:
            return { label: "Review Needed", tone: "amber" };
    }
}

export const zenAiService = {
    getStatus: async (): Promise<ZenAiStatusDto> => {
        const response = await apiClient.get<ZenAiStatusDto>("/ai/status");
        return response.data;
    },

    getGovernance: async (): Promise<ZenAiGovernanceDto> => {
        const response = await apiClient.get<ZenAiGovernanceDto>("/ai/governance");
        return response.data;
    },

    updateGovernance: async (payload: UpdateZenAiGovernanceDto): Promise<ZenAiGovernanceDto> => {
        const response = await apiClient.put<ZenAiGovernanceDto>("/ai/governance", payload);
        return response.data;
    },

    listConversations: async (): Promise<ZenConversationSummaryDto[]> => {
        const response = await apiClient.get<ZenConversationSummaryDto[]>("/ai/conversations");
        return response.data;
    },

    getConversation: async (id: number): Promise<ZenConversationDetailDto> => {
        const response = await apiClient.get<ZenConversationDetailDto>(`/ai/conversations/${id}`);
        return response.data;
    },

    deleteConversation: async (id: number): Promise<void> => {
        await apiClient.delete(`/ai/conversations/${id}`);
    },

    chat: async (payload: ZenChatRequestDto): Promise<ZenChatResponseDto> => {
        const response = await apiClient.post<ZenChatResponseDto>("/ai/chat", payload);
        return response.data;
    },

    confirmAction: async (actionId: number): Promise<ZenActionProposalDto> => {
        const response = await apiClient.post<ZenActionProposalDto>(`/ai/actions/${actionId}/confirm`);
        return response.data;
    },

    cancelAction: async (actionId: number): Promise<{ id: number; status: "Cancelled" }> => {
        const response = await apiClient.post<{ id: number; status: "Cancelled" }>(
            `/ai/actions/${actionId}/cancel`
        );
        return response.data;
    },

    boqToQuoteFile: async (file: File, options: BoqQuoteOptions = {}): Promise<BoqQuoteResultDto> => {
        const formData = new FormData();
        formData.append("file", file);

        if (options.customerId !== undefined && options.customerId !== null) {
            formData.append("customerId", String(options.customerId));
        }
        if (options.customerName && options.customerName.trim()) {
            formData.append("customerName", options.customerName.trim());
        }
        if (options.siteId !== undefined && options.siteId !== null) {
            formData.append("siteId", String(options.siteId));
        }
        if (options.quoteHeadline && options.quoteHeadline.trim()) {
            formData.append("quoteHeadline", options.quoteHeadline.trim());
        }
        if (options.projectCode && options.projectCode.trim()) {
            formData.append("projectCode", options.projectCode.trim());
        }

        const response = await apiClient.post<BoqQuoteResultDto>("/ai/boq-to-quote", formData);
        return response.data;
    },

    boqTextToQuote: async (payload: BoqTextToQuoteRequestDto): Promise<BoqQuoteResultDto> => {
        const body: Record<string, any> = {
            boqText: payload.boqText,
        };
        if (payload.customerId !== undefined && payload.customerId !== null) {
            body.customerId = payload.customerId;
        }
        if (payload.customerName && payload.customerName.trim()) {
            body.customerName = payload.customerName.trim();
        }
        if (payload.siteId !== undefined && payload.siteId !== null) {
            body.siteId = payload.siteId;
        }
        if (payload.quoteHeadline && payload.quoteHeadline.trim()) {
            body.quoteHeadline = payload.quoteHeadline.trim();
        }
        if (payload.projectCode && payload.projectCode.trim()) {
            body.projectCode = payload.projectCode.trim();
        }

        const response = await apiClient.post<BoqQuoteResultDto>("/ai/boq-text-to-quote", body);
        return response.data;
    },
};
