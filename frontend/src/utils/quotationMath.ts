import { ProductDto } from "../types/product";

export interface QuotationPricingConfig {
    exchangeRate: number;
    globalCommissionPct?: number;
    costFactorPct?: number;
    importationPct?: number;
    transportationPct?: number;
    profitPct?: number;
    localTransportationPct?: number;
    localProfitPct?: number;
}

export interface QuotationTaxConfig {
    gstPercentage: number;
    incomeTaxPercentage: number;
    provincialTaxPercentage?: number;
    adjustment: number;
    whtPercentage?: number;
}

export interface QuotationCalcBreakdown {
    originalPrice: number;
    exchangeRate?: number;
    costPricePKR?: number;
    costFactorPct?: number;
    negotiatedCost?: number;
    importationPct?: number;
    importationCharge?: number;
    transportationPct?: number;
    transportationCharge: number;
    profitPct?: number;
    profitCharge: number;
    commissionPct?: number;
    commissionCharge?: number;
    finalPrice: number;
}

export interface QuotationLineItemInput {
    id?: string;
    productId?: number | null;
    product?: Pick<ProductDto, "id" | "name" | "price" | "itemCode" | "brand"> & Partial<ProductDto>;
    quantity: number;
    itemType: string;
    unitPrice: number;
    lineTotal: number;
    originalPrice?: number;
    serviceName?: string;
    servicePrice?: number;
    manualCommissionPct?: number;
    finalPriceOverride?: number;
    isManualFinalPrice?: boolean;
    calcBreakdown?: QuotationCalcBreakdown | string | null;
    linkedId?: string;
    referenceNumber?: string;
    remarks?: string;
    unit?: string;
    unitQty?: number;
    customUnit?: string;
}

export interface QuotationSectionsInput {
    showImported: boolean;
    showLocal: boolean;
    showImportedServices: boolean;
    showLocalServices: boolean;
    importedItems: ReadonlyArray<Pick<QuotationLineItemInput, "lineTotal">>;
    localItems: ReadonlyArray<Pick<QuotationLineItemInput, "lineTotal">>;
    importedServiceItems: ReadonlyArray<Pick<QuotationLineItemInput, "lineTotal">>;
    localServiceItems: ReadonlyArray<Pick<QuotationLineItemInput, "lineTotal">>;
}

export interface QuotationTotalsResult {
    importedTotal: number;
    localTotal: number;
    importedServicesTotal: number;
    localServicesTotal: number;
    suppliesTotal: number;
    servicesTotal: number;
    subTotal: number;
    gst: number;
    income: number;
    provincial: number;
    totalTax: number;
    grand: number;
    wht: number;
    totalAfterWht: number;
}

/**
 * Safely normalizes a calculation breakdown whether stored as a JSON string or parsed object.
 */
export function parseCalcBreakdown(
    breakdown: QuotationCalcBreakdown | string | null | undefined
): QuotationCalcBreakdown | null {
    if (!breakdown) return null;
    if (typeof breakdown === "string") {
        try {
            return JSON.parse(breakdown) as QuotationCalcBreakdown;
        } catch {
            return null;
        }
    }
    return breakdown;
}

/**
 * Formats a selected catalog product's quotation display name identically to FieldZenPro conventions.
 */
export function formatCatalogProductQuoteName(
    product: Pick<ProductDto, "name" | "brand" | "itemCode">
): string {
    const brandSuffix = product.brand ? ` Brand: ${product.brand} (by MY TECH)` : "";
    const partLabel = product.brand === "FIKE" ? "Part No" : "Model No";
    const partSuffix =
        product.itemCode && !product.name.includes(product.itemCode)
            ? ` (${partLabel}: ${product.itemCode})`
            : "";
    return product.name + partSuffix + brandSuffix;
}

/**
 * Resolves preset Pakistani provincial sales-on-services tax percentage.
 */
export function getProvincialTaxRate(provincialTaxType: string, currentPercentage = 0): number {
    if (provincialTaxType === "Punjab") return 16;
    if (provincialTaxType === "KPK") return 15;
    if (provincialTaxType === "Sindh") return 13;
    if (provincialTaxType === "Balochistan") return 15;
    if (provincialTaxType === "ICT") return 16;
    if (provincialTaxType === "") return 0;
    return currentPercentage;
}

/**
 * Pure Imported Supply line-item calculation pipeline.
 * Matches inline QuotationFormPage & Excel/Backend arithmetic 100.00%.
 */
export function calculateImportedItem<T extends QuotationLineItemInput>(
    item: T,
    config: QuotationPricingConfig,
    forcedBasePrice?: number
): T {
    if (item.isManualFinalPrice) {
        const manualUnitPrice =
            item.finalPriceOverride !== undefined ? item.finalPriceOverride : item.unitPrice;
        return {
            ...item,
            unitPrice: manualUnitPrice,
            lineTotal: manualUnitPrice * item.quantity,
        };
    }

    const basePrice = forcedBasePrice ?? item.originalPrice ?? (item.product?.price ?? 0);
    if (!basePrice || basePrice === 0) {
        return item;
    }

    const costFactorPct = config.costFactorPct ?? 0;
    const importationPct = config.importationPct ?? 0;
    const transportationPct = config.transportationPct ?? 0;
    const profitPct = config.profitPct ?? 0;
    const commissionPct = item.manualCommissionPct ?? config.globalCommissionPct ?? 0;

    const costPricePKR = basePrice * config.exchangeRate;
    const negotiatedCost = costPricePKR * (costFactorPct / 100);
    const impCharge = negotiatedCost * (importationPct / 100);
    const transCharge = negotiatedCost * (transportationPct / 100);
    const profCharge = negotiatedCost * (profitPct / 100);
    const commCharge = commissionPct !== 0 ? negotiatedCost * (commissionPct / 100) : 0;
    const finalPrice = negotiatedCost + impCharge + transCharge + profCharge + commCharge;

    const calcBreakdown: QuotationCalcBreakdown = {
        originalPrice: basePrice,
        exchangeRate: config.exchangeRate,
        costPricePKR,
        costFactorPct: config.costFactorPct,
        negotiatedCost,
        importationPct: config.importationPct,
        importationCharge: impCharge,
        transportationPct: config.transportationPct,
        transportationCharge: transCharge,
        profitPct: config.profitPct,
        profitCharge: profCharge,
        ...(commissionPct !== 0 ? { commissionPct, commissionCharge: commCharge } : {}),
        finalPrice,
    };

    return {
        ...item,
        unitPrice: finalPrice,
        lineTotal: finalPrice * item.quantity,
        originalPrice: basePrice,
        calcBreakdown,
    };
}

/**
 * Pure Local Supply line-item calculation pipeline.
 * Matches inline QuotationFormPage & Backend arithmetic 100.00%.
 */
export function calculateLocalItem<T extends QuotationLineItemInput>(
    item: T,
    config: QuotationPricingConfig,
    forcedBasePrice?: number
): T {
    if (item.isManualFinalPrice) {
        const manualUnitPrice =
            item.finalPriceOverride !== undefined ? item.finalPriceOverride : (item.unitPrice || 0);
        return {
            ...item,
            unitPrice: manualUnitPrice,
            lineTotal: manualUnitPrice * item.quantity,
            originalPrice: forcedBasePrice ?? item.originalPrice ?? (item.product?.price ?? 0),
        };
    }

    const basePrice = forcedBasePrice ?? item.originalPrice ?? (item.product?.price ?? 0);
    if (!basePrice || basePrice === 0) {
        return item;
    }

    const localTransportationPct = config.localTransportationPct ?? 0;
    const localProfitPct = config.localProfitPct ?? 0;
    const commissionPct = item.manualCommissionPct ?? config.globalCommissionPct ?? 0;

    const transCharge = basePrice * (localTransportationPct / 100);
    const profCharge = basePrice * (localProfitPct / 100);
    const commCharge = commissionPct !== 0 ? basePrice * (commissionPct / 100) : 0;
    const finalPrice = basePrice + transCharge + profCharge + commCharge;

    const calcBreakdown: QuotationCalcBreakdown = {
        originalPrice: basePrice,
        transportationPct: config.localTransportationPct,
        transportationCharge: transCharge,
        profitPct: config.localProfitPct,
        profitCharge: profCharge,
        ...(commissionPct !== 0 ? { commissionPct, commissionCharge: commCharge } : {}),
        finalPrice,
    };

    return {
        ...item,
        originalPrice: basePrice,
        unitPrice: finalPrice,
        lineTotal: finalPrice * item.quantity,
        calcBreakdown,
    };
}

/**
 * Pure Service line-item calculation (ImportedService, LocalService, or standalone Service).
 */
export function calculateServiceItem<T extends QuotationLineItemInput>(
    item: T,
    overrides?: { quantity?: number; servicePrice?: number }
): T {
    const quantity = overrides?.quantity !== undefined ? overrides.quantity : item.quantity;
    const price =
        overrides?.servicePrice !== undefined ? overrides.servicePrice : (item.servicePrice || 0);

    return {
        ...item,
        quantity,
        servicePrice: price,
        unitPrice: price,
        lineTotal: quantity * price,
    };
}

/**
 * Derives the default linked service row name from a parent supply item.
 */
export function getLinkedServiceDefaultName(
    parent: Pick<QuotationLineItemInput, "serviceName" | "product">
): string {
    if (parent.serviceName !== undefined) {
        return parent.serviceName;
    }
    if (parent.product) {
        return `${parent.product.name} ${parent.product.itemCode ? `(${parent.product.itemCode})` : ""}`;
    }
    return "";
}

/**
 * Synchronizes 1-to-1 linked service rows (quantity, referenceNumber, serviceName, and lineTotal)
 * against parent supply rows while respecting manually deleted service row IDs.
 */
export function syncLinkedServiceItems<T extends QuotationLineItemInput>(
    parentItems: ReadonlyArray<T>,
    existingServices: ReadonlyArray<T>,
    serviceItemType: "ImportedService" | "LocalService",
    deletedLinkedIds: ReadonlySet<string>,
    createRow: (itemType: string) => T
): { items: T[]; changed: boolean } {
    let changed = false;
    const next = [...existingServices];

    parentItems.forEach((item) => {
        if (!item.id) return;
        const serviceIdx = next.findIndex((s) => s.linkedId === item.id);
        const defaultName = getLinkedServiceDefaultName(item);

        if (serviceIdx !== -1) {
            const current = next[serviceIdx];
            const serviceUnitPrice = current.servicePrice || 0;
            const nextLineTotal = item.quantity * serviceUnitPrice;
            if (
                current.quantity !== item.quantity ||
                current.referenceNumber !== item.referenceNumber ||
                current.serviceName !== defaultName ||
                current.lineTotal !== nextLineTotal
            ) {
                next[serviceIdx] = {
                    ...current,
                    quantity: item.quantity,
                    referenceNumber: item.referenceNumber,
                    serviceName: defaultName,
                    lineTotal: nextLineTotal,
                };
                changed = true;
            }
        } else if (!deletedLinkedIds.has(item.id)) {
            const emptyRow = createRow(serviceItemType);
            const serviceUnitPrice = emptyRow.servicePrice || 0;
            next.push({
                ...emptyRow,
                linkedId: item.id,
                serviceName: defaultName,
                quantity: item.quantity,
                referenceNumber: item.referenceNumber,
                lineTotal: item.quantity * serviceUnitPrice,
            });
            changed = true;
        }
    });

    return {
        items: changed ? next : (existingServices as T[]),
        changed,
    };
}

/**
 * Computes multi-section subtotals, supply/service tax bases, GST, Income Tax,
 * Provincial Tax, Adjustment (Global Discount), Grand Total, and UI WHT preview.
 */
export function calculateQuotationTotals(
    sections: QuotationSectionsInput,
    taxConfig: QuotationTaxConfig
): QuotationTotalsResult {
    let subTotal = 0;
    let suppliesTotal = 0;
    let servicesTotal = 0;

    let importedTotal = 0;
    if (sections.showImported) {
        importedTotal = sections.importedItems.reduce((acc, i) => acc + i.lineTotal, 0);
        subTotal += importedTotal;
        suppliesTotal += importedTotal;
    }

    let localTotal = 0;
    if (sections.showLocal) {
        localTotal = sections.localItems.reduce((acc, i) => acc + i.lineTotal, 0);
        subTotal += localTotal;
        suppliesTotal += localTotal;
    }

    let importedServicesTotal = 0;
    if (sections.showImportedServices) {
        importedServicesTotal = sections.importedServiceItems.reduce((acc, i) => acc + i.lineTotal, 0);
        subTotal += importedServicesTotal;
        servicesTotal += importedServicesTotal;
    }

    let localServicesTotal = 0;
    if (sections.showLocalServices) {
        localServicesTotal = sections.localServiceItems.reduce((acc, i) => acc + i.lineTotal, 0);
        subTotal += localServicesTotal;
        servicesTotal += localServicesTotal;
    }

    const gst = suppliesTotal * (taxConfig.gstPercentage / 100);
    const income = suppliesTotal * (taxConfig.incomeTaxPercentage / 100);
    const provincial = servicesTotal * ((taxConfig.provincialTaxPercentage || 0) / 100);
    const totalTax = gst + income + provincial;
    const grand = subTotal + gst + income + provincial - taxConfig.adjustment;
    // WHT applies to grand total, shown separately in UI, NOT part of PDF grand total
    const wht = grand * ((taxConfig.whtPercentage || 0) / 100);
    const totalAfterWht = grand + wht;

    return {
        importedTotal,
        localTotal,
        importedServicesTotal,
        localServicesTotal,
        suppliesTotal,
        servicesTotal,
        subTotal,
        gst,
        income,
        provincial,
        totalTax,
        grand,
        wht,
        totalAfterWht,
    };
}
