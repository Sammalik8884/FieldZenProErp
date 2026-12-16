import { describe, it, expect } from "vitest";
import {
    calculateImportedItem,
    calculateLocalItem,
    calculateServiceItem,
    syncLinkedServiceItems,
    calculateQuotationTotals,
    getProvincialTaxRate,
    parseCalcBreakdown,
    formatCatalogProductQuoteName,
    QuotationLineItemInput,
    QuotationPricingConfig,
} from "../quotationMath";

const DEFAULT_CONFIG: QuotationPricingConfig = {
    exchangeRate: 300,
    globalCommissionPct: 0,
    costFactorPct: 60,
    importationPct: 13.75,
    transportationPct: 2,
    profitPct: 15,
    localTransportationPct: 2,
    localProfitPct: 15,
};

function makeBaseItem(overrides: Partial<QuotationLineItemInput> = {}): QuotationLineItemInput {
    return {
        id: "row-1",
        productId: 101,
        quantity: 1,
        itemType: "Imported",
        unitPrice: 0,
        lineTotal: 0,
        ...overrides,
    };
}

describe("quotationMath", () => {
    describe("calculateImportedItem", () => {
        it("calculates imported item pricing with exchange rate, cost factor, importation, transport, and profit", () => {
            // Base USD: $100
            // Cost PKR: 100 * 300 = 30,000
            // Negotiated Cost (60%): 18,000
            // Importation (13.75%): 2,475
            // Transport (2%): 360
            // Profit (15%): 2,700
            // Final Unit Price: 18,000 + 2,475 + 360 + 2,700 = 23,535
            // Qty 4 -> Line Total: 94,140
            const item = makeBaseItem({
                itemType: "Imported",
                quantity: 4,
                originalPrice: 100,
            });

            const result = calculateImportedItem(item, DEFAULT_CONFIG);

            expect(result.unitPrice).toBe(23535);
            expect(result.lineTotal).toBe(94140);
            expect(result.originalPrice).toBe(100);

            const bd = parseCalcBreakdown(result.calcBreakdown);
            expect(bd).not.toBeNull();
            expect(bd?.costPricePKR).toBe(30000);
            expect(bd?.negotiatedCost).toBe(18000);
            expect(bd?.importationCharge).toBe(2475);
            expect(bd?.transportationCharge).toBe(360);
            expect(bd?.profitCharge).toBe(2700);
            expect(bd?.finalPrice).toBe(23535);
        });

        it("applies globalCommissionPct and item manualCommissionPct on negotiated cost when configured", () => {
            const item = makeBaseItem({
                itemType: "Imported",
                quantity: 2,
                originalPrice: 100,
            });

            // Negotiated cost = 18,000; 5% global commission = 900 -> 23,535 + 900 = 24,435
            const withGlobalComm = calculateImportedItem(item, {
                ...DEFAULT_CONFIG,
                globalCommissionPct: 5,
            });
            expect(withGlobalComm.unitPrice).toBe(24435);
            expect(withGlobalComm.lineTotal).toBe(48870);
            expect(parseCalcBreakdown(withGlobalComm.calcBreakdown)?.commissionCharge).toBe(900);

            // Item manualCommissionPct (10% -> 1,800) overrides globalCommissionPct (5%)
            const withManualComm = calculateImportedItem(
                { ...item, manualCommissionPct: 10 },
                { ...DEFAULT_CONFIG, globalCommissionPct: 5 }
            );
            expect(withManualComm.unitPrice).toBe(25335);
            expect(withManualComm.lineTotal).toBe(50670);
        });

        it("prioritizes forcedBasePrice over originalPrice and product.price", () => {
            const item = makeBaseItem({
                originalPrice: 50,
                product: { id: 1, name: "Detector", price: 80, categoryId: 1, description: "" },
                quantity: 3,
            });

            const result = calculateImportedItem(item, DEFAULT_CONFIG, 200);
            // 200 USD -> negotiated 36,000 -> final 47,070
            expect(result.originalPrice).toBe(200);
            expect(result.unitPrice).toBe(47070);
            expect(result.lineTotal).toBe(141210);
        });

        it("respects manual final unit price override (isManualFinalPrice)", () => {
            const item = makeBaseItem({
                quantity: 5,
                originalPrice: 100,
                unitPrice: 25000,
                isManualFinalPrice: true,
            });

            // Even if exchange rate changes to 400, manual final price stays locked at 25,000
            const result = calculateImportedItem(item, {
                ...DEFAULT_CONFIG,
                exchangeRate: 400,
            });
            expect(result.unitPrice).toBe(25000);
            expect(result.lineTotal).toBe(125000);
        });

        it("returns item unchanged when basePrice is zero", () => {
            const empty = makeBaseItem({ originalPrice: 0, quantity: 2 });
            const result = calculateImportedItem(empty, DEFAULT_CONFIG);
            expect(result).toEqual(empty);
        });
    });

    describe("calculateLocalItem", () => {
        it("calculates local item pricing with transportation, profit, and commission", () => {
            // Base PKR: 10,000
            // Transport (2%): 200
            // Profit (15%): 1,500
            // Final Unit: 11,700
            // Qty 3 -> 35,100
            const item = makeBaseItem({
                itemType: "Local",
                quantity: 3,
                originalPrice: 10000,
            });

            const result = calculateLocalItem(item, DEFAULT_CONFIG);
            expect(result.unitPrice).toBe(11700);
            expect(result.lineTotal).toBe(35100);

            const bd = parseCalcBreakdown(result.calcBreakdown);
            expect(bd?.transportationCharge).toBe(200);
            expect(bd?.profitCharge).toBe(1500);
            expect(bd?.finalPrice).toBe(11700);

            // With 3% manual commission (+300 -> 12,000)
            const withComm = calculateLocalItem(
                { ...item, manualCommissionPct: 3 },
                DEFAULT_CONFIG
            );
            expect(withComm.unitPrice).toBe(12000);
            expect(withComm.lineTotal).toBe(36000);
        });

        it("respects manual final unit price override via finalPriceOverride and unitPrice", () => {
            const viaOverrideField = makeBaseItem({
                itemType: "Local",
                quantity: 4,
                originalPrice: 10000,
                finalPriceOverride: 13500,
                isManualFinalPrice: true,
            });

            const res1 = calculateLocalItem(viaOverrideField, {
                ...DEFAULT_CONFIG,
                localProfitPct: 30,
            });
            expect(res1.unitPrice).toBe(13500);
            expect(res1.lineTotal).toBe(54000);
            expect(res1.originalPrice).toBe(10000);

            const viaUnitPriceField = makeBaseItem({
                itemType: "Local",
                quantity: 2,
                originalPrice: 10000,
                unitPrice: 14250,
                isManualFinalPrice: true,
            });
            const res2 = calculateLocalItem(viaUnitPriceField, DEFAULT_CONFIG);
            expect(res2.unitPrice).toBe(14250);
            expect(res2.lineTotal).toBe(28500);
        });
    });

    describe("Service items & linked service synchronization", () => {
        it("calculates standalone service row unitPrice and lineTotal", () => {
            const serviceRow = makeBaseItem({
                itemType: "LocalService",
                serviceName: "Testing & Commissioning",
                quantity: 3,
                servicePrice: 4500,
            });

            const updated = calculateServiceItem(serviceRow, { quantity: 6 });
            expect(updated.unitPrice).toBe(4500);
            expect(updated.servicePrice).toBe(4500);
            expect(updated.lineTotal).toBe(27000);
        });

        it("syncs linked service item creation, quantity updates, lineTotal recalculation, and respects deleted IDs", () => {
            const parent1 = makeBaseItem({
                id: "imp-1",
                itemType: "Imported",
                serviceName: "Smoke Detector Installation",
                quantity: 5,
                referenceNumber: "REF-01",
            });
            const parent2 = makeBaseItem({
                id: "imp-2",
                itemType: "Imported",
                serviceName: "Control Panel Termination",
                quantity: 2,
                referenceNumber: "REF-02",
            });

            const createRow = (itemType: string): QuotationLineItemInput => ({
                id: `srv-${Math.random().toString(36).slice(2, 7)}`,
                itemType,
                quantity: 1,
                unitPrice: 0,
                lineTotal: 0,
                servicePrice: 0,
            });

            // 1. Initial sync creates linked service rows for non-deleted parents
            const deletedIds = new Set<string>(["imp-2"]);
            const firstSync = syncLinkedServiceItems(
                [parent1, parent2],
                [],
                "ImportedService",
                deletedIds,
                createRow
            );

            expect(firstSync.changed).toBe(true);
            expect(firstSync.items).toHaveLength(1);
            expect(firstSync.items[0].linkedId).toBe("imp-1");
            expect(firstSync.items[0].quantity).toBe(5);
            expect(firstSync.items[0].referenceNumber).toBe("REF-01");
            expect(firstSync.items[0].lineTotal).toBe(0);

            // 2. Estimator sets service price = 1,200 PKR on linked service row (5 * 1,200 = 6,000)
            const pricedServices = [
                calculateServiceItem(firstSync.items[0], { servicePrice: 1200 }),
            ];
            expect(pricedServices[0].lineTotal).toBe(6000);

            // 3. Estimator changes parent supply quantity from 5 -> 12; linked service quantity & lineTotal sync!
            const updatedParent1 = { ...parent1, quantity: 12 };
            const secondSync = syncLinkedServiceItems(
                [updatedParent1, parent2],
                pricedServices,
                "ImportedService",
                deletedIds,
                createRow
            );

            expect(secondSync.changed).toBe(true);
            expect(secondSync.items[0].quantity).toBe(12);
            expect(secondSync.items[0].lineTotal).toBe(14400);
        });
    });

    describe("calculateQuotationTotals & edge cases", () => {
        it("computes multi-section subtotals, supply GST/Income tax, service Provincial tax, adjustment, Grand Total, and WHT", () => {
            // Supplies: Imported 100,000 + Local 50,000 = 150,000
            // Services: ImportedService 20,000 + LocalService 30,000 = 50,000
            // SubTotal = 200,000
            // GST (18% of 150,000 supplies) = 27,000
            // Income Tax (4% of 150,000 supplies) = 6,000
            // Provincial Tax (16% of 50,000 services) = 8,000
            // Adjustment (Global Discount) = 1,000
            // Grand Total = 200,000 + 27,000 + 6,000 + 8,000 - 1,000 = 240,000
            // WHT (6% of 240,000) = 14,400
            // Total After WHT = 254,400
            const totals = calculateQuotationTotals(
                {
                    showImported: true,
                    showLocal: true,
                    showImportedServices: true,
                    showLocalServices: true,
                    importedItems: [{ lineTotal: 60000 }, { lineTotal: 40000 }],
                    localItems: [{ lineTotal: 50000 }],
                    importedServiceItems: [{ lineTotal: 20000 }],
                    localServiceItems: [{ lineTotal: 30000 }],
                },
                {
                    gstPercentage: 18,
                    incomeTaxPercentage: 4,
                    provincialTaxPercentage: 16,
                    adjustment: 1000,
                    whtPercentage: 6,
                }
            );

            expect(totals.importedTotal).toBe(100000);
            expect(totals.localTotal).toBe(50000);
            expect(totals.suppliesTotal).toBe(150000);
            expect(totals.servicesTotal).toBe(50000);
            expect(totals.subTotal).toBe(200000);
            expect(totals.gst).toBe(27000);
            expect(totals.income).toBe(6000);
            expect(totals.provincial).toBe(8000);
            expect(totals.totalTax).toBe(41000);
            expect(totals.grand).toBe(240000);
            expect(totals.wht).toBe(14400);
            expect(totals.totalAfterWht).toBe(254400);
        });

        it("ignores items in toggled-off sections", () => {
            const totals = calculateQuotationTotals(
                {
                    showImported: false,
                    showLocal: true,
                    showImportedServices: false,
                    showLocalServices: false,
                    importedItems: [{ lineTotal: 999999 }],
                    localItems: [{ lineTotal: 10000 }],
                    importedServiceItems: [{ lineTotal: 88888 }],
                    localServiceItems: [],
                },
                {
                    gstPercentage: 18,
                    incomeTaxPercentage: 0,
                    provincialTaxPercentage: 16,
                    adjustment: 0,
                    whtPercentage: 0,
                }
            );

            expect(totals.subTotal).toBe(10000);
            expect(totals.gst).toBe(1800);
            expect(totals.provincial).toBe(0);
            expect(totals.grand).toBe(11800);
            expect(totals.wht).toBe(0);
        });

        it("handles edge cases: zero quantities, 0% taxes, positive and negative adjustments", () => {
            const zeroItem = calculateImportedItem(
                makeBaseItem({ originalPrice: 100, quantity: 0 }),
                DEFAULT_CONFIG
            );
            expect(zeroItem.unitPrice).toBe(23535);
            expect(zeroItem.lineTotal).toBe(0);

            // Zero taxes & negative adjustment (surcharge/addition when negative discount is entered)
            const negativeAdjTotals = calculateQuotationTotals(
                {
                    showImported: true,
                    showLocal: false,
                    showImportedServices: false,
                    showLocalServices: false,
                    importedItems: [{ lineTotal: 50000 }],
                    localItems: [],
                    importedServiceItems: [],
                    localServiceItems: [],
                },
                {
                    gstPercentage: 0,
                    incomeTaxPercentage: 0,
                    provincialTaxPercentage: 0,
                    adjustment: -2500,
                    whtPercentage: 0,
                }
            );

            expect(negativeAdjTotals.totalTax).toBe(0);
            expect(negativeAdjTotals.grand).toBe(52500);
            expect(negativeAdjTotals.wht).toBe(0);
            expect(negativeAdjTotals.totalAfterWht).toBe(52500);
        });

        it("formats catalog product names and resolves provincial tax rates accurately", () => {
            expect(
                formatCatalogProductQuoteName({
                    name: "Photoelectric Smoke Detector",
                    brand: "FIKE",
                    itemCode: "63-1052",
                })
            ).toBe("Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)");

            expect(
                formatCatalogProductQuoteName({
                    name: "Gate Valve 4in",
                    brand: "LIFECO",
                    itemCode: "LF-GV4",
                })
            ).toBe("Gate Valve 4in (Model No: LF-GV4) Brand: LIFECO (by MY TECH)");

            expect(getProvincialTaxRate("Punjab")).toBe(16);
            expect(getProvincialTaxRate("Sindh")).toBe(13);
            expect(getProvincialTaxRate("KPK")).toBe(15);
            expect(getProvincialTaxRate("Custom", 12.5)).toBe(12.5);
            expect(getProvincialTaxRate("", 16)).toBe(0);
        });
    });
});
