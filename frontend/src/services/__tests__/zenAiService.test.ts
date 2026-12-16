import { describe, it, expect, vi, beforeEach } from "vitest";
import { zenAiService, formatConfidencePercent, getMatchSourceMeta } from "../zenAiService";
import { apiClient } from "../apiClient";

vi.mock("../apiClient", () => ({
    apiClient: {
        get: vi.fn(),
        post: vi.fn(),
        delete: vi.fn(),
    },
}));

describe("zenAiService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("formats confidence percentages across 0..1 and 0..100 scales", () => {
        expect(formatConfidencePercent(0.92)).toBe(92);
        expect(formatConfidencePercent(1)).toBe(100);
        expect(formatConfidencePercent(87.4)).toBe(87);
        expect(formatConfidencePercent(0)).toBeNull();
        expect(formatConfidencePercent(null)).toBeNull();
        expect(formatConfidencePercent(undefined)).toBeNull();
    });

    it("maps BOQ matchSource values to Orderful labels and badge tones", () => {
        expect(getMatchSourceMeta("HistoricalCustomerQuote")).toEqual({
            label: "Customer History",
            tone: "emerald",
        });
        expect(getMatchSourceMeta("HistoricalCompanyQuote")).toEqual({
            label: "Company History",
            tone: "emerald",
        });
        expect(getMatchSourceMeta("ProductCatalog")).toEqual({
            label: "Catalog",
            tone: "slate",
        });
        expect(getMatchSourceMeta("UnmatchedReviewRequired")).toEqual({
            label: "Review Needed",
            tone: "amber",
        });
    });

    it("calls status, conversations, chat, and human-in-the-loop action endpoints with frozen paths", async () => {
        vi.mocked(apiClient.get)
            .mockResolvedValueOnce({
                data: {
                    configured: true,
                    boqSpreadsheetReady: true,
                    provider: "gemini",
                    model: "gemini-2.5-flash",
                    monthlyQuota: 500,
                    usedThisMonth: 12,
                    remainingThisMonth: 488,
                },
            } as any)
            .mockResolvedValueOnce({ data: [{ id: 10, title: "Pending ARFs", messageCount: 2 }] } as any)
            .mockResolvedValueOnce({ data: { id: 10, title: "Pending ARFs", messages: [] } } as any);

        vi.mocked(apiClient.post)
            .mockResolvedValueOnce({
                data: {
                    conversationId: 10,
                    conversationTitle: "Pending ARFs",
                    usedThisMonth: 13,
                    remainingThisMonth: 487,
                    message: { id: 99, role: "assistant", content: "2 pending ARFs", createdAt: "" },
                },
            } as any)
            .mockResolvedValueOnce({
                data: {
                    id: 55,
                    actionType: "create_customer",
                    summary: "Create client",
                    status: "Confirmed",
                    result: { id: 7, title: "Lahore Steel", path: "/customers" },
                },
            } as any)
            .mockResolvedValueOnce({
                data: { id: 56, status: "Cancelled" },
            } as any);

        vi.mocked(apiClient.delete).mockResolvedValueOnce({ data: {} } as any);

        const status = await zenAiService.getStatus();
        expect(apiClient.get).toHaveBeenCalledWith("/ai/status");
        expect(status.remainingThisMonth).toBe(488);

        await zenAiService.listConversations();
        expect(apiClient.get).toHaveBeenCalledWith("/ai/conversations");

        await zenAiService.getConversation(10);
        expect(apiClient.get).toHaveBeenCalledWith("/ai/conversations/10");

        await zenAiService.chat({ conversationId: 10, message: "Check ARFs" });
        expect(apiClient.post).toHaveBeenCalledWith("/ai/chat", {
            conversationId: 10,
            message: "Check ARFs",
        });

        const confirmed = await zenAiService.confirmAction(55);
        expect(apiClient.post).toHaveBeenCalledWith("/ai/actions/55/confirm");
        expect(confirmed.status).toBe("Confirmed");

        const cancelled = await zenAiService.cancelAction(56);
        expect(apiClient.post).toHaveBeenCalledWith("/ai/actions/56/cancel");
        expect(cancelled.status).toBe("Cancelled");

        await zenAiService.deleteConversation(10);
        expect(apiClient.delete).toHaveBeenCalledWith("/ai/conversations/10");
    });

    it("builds multipart FormData for boqToQuoteFile and clean JSON for boqTextToQuote", async () => {
        vi.mocked(apiClient.post).mockResolvedValue({
            data: {
                quotationId: 401,
                quoteNumber: "MT-2026-FPS-0401",
                customerName: "Packages Mall",
                editPath: "/quotations/edit/401",
                totalLines: 2,
                historicalMatchedCount: 1,
                catalogMatchedCount: 1,
                unmatchedCount: 0,
                subTotal: 100000,
                gstAmount: 18000,
                grandTotal: 118000,
                currency: "PKR",
                items: [],
            },
        } as any);

        const fakeFile = new File(["item,qty\nSmoke Detector,10"], "boq.csv", { type: "text/csv" });
        await zenAiService.boqToQuoteFile(fakeFile, {
            customerId: 14,
            customerName: "Packages Mall",
            siteId: 3,
            quoteHeadline: "Fire Alarm BOQ",
            projectCode: "FPS",
        });

        expect(apiClient.post).toHaveBeenCalledTimes(1);
        const [fileUrl, formArg] = vi.mocked(apiClient.post).mock.calls[0];
        expect(fileUrl).toBe("/ai/boq-to-quote");
        expect(formArg).toBeInstanceOf(FormData);
        const fd = formArg as FormData;
        expect(fd.get("customerId")).toBe("14");
        expect(fd.get("customerName")).toBe("Packages Mall");
        expect(fd.get("siteId")).toBe("3");
        expect(fd.get("quoteHeadline")).toBe("Fire Alarm BOQ");
        expect(fd.get("projectCode")).toBe("FPS");

        await zenAiService.boqTextToQuote({
            boqText: "1.1 | Addressable Smoke Detector | Nos | 12",
            customerName: "New Walk-In Client",
            projectCode: "FPS",
        });

        expect(apiClient.post).toHaveBeenNthCalledWith(2, "/ai/boq-text-to-quote", {
            boqText: "1.1 | Addressable Smoke Detector | Nos | 12",
            customerName: "New Walk-In Client",
            projectCode: "FPS",
        });
    });
});
