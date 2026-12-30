import React, { useState, useEffect, useMemo } from "react";
import {
    Plus,
    Trash2,
    ArrowLeft,
    Loader2,
    Search,
    Calculator,
    Pencil,
    X,
    Check,
    RotateCcw,
    Layers,
    Building2,
    PackageCheck,
    Receipt,
    LayoutList,
    ChevronRight,
    Sparkles,
    AlertTriangle,
} from "lucide-react";
import { useNavigate, useParams, useSearchParams, useLocation } from "react-router-dom";
import { toast } from "react-hot-toast";
import { useAuth } from "../auth/AuthContext";

import { quotationService, CreateQuotationDto, CreateQuotationItemDto } from "../services/quotationService";
import { customerService } from "../services/customerService";
import { siteService } from "../services/siteService";
import { productService } from "../services/productService";
import { salesService } from "../services/salesService";

import { CustomerDto } from "../types/customer";
import { SiteDto } from "../types/site";
import { ProductDto } from "../types/product";
import { ProductSelectionModal } from "../components/common/ProductSelectionModal";
import { AutoResizeTextarea } from "../components/common/AutoResizeTextarea";
import { TermsAndConditionsSection } from "../components/TermsAndConditionsSection";
import { FormPrompt } from "../components/common/FormPrompt";
import {
    calculateImportedItem,
    calculateLocalItem,
    calculateServiceItem,
    syncLinkedServiceItems,
    calculateQuotationTotals,
    getProvincialTaxRate,
    parseCalcBreakdown,
    formatCatalogProductQuoteName,
    QuotationCalcBreakdown,
} from "../utils/quotationMath";

/* ─── Unit options ─── */
const UNIT_OPTIONS = [
    "Nos",
    "Feet",
    "Meters",
    "Centimeters",
    "Inches",
    "Millimeters",
    "Sq. Feet",
    "Sq. Meters",
    "Cu. Feet",
    "Cu. Meters",
    "Kg",
    "Liters",
    "Rolls",
    "Sets",
    "Pairs",
    "Boxes",
    "Custom",
];

type UiItem = CreateQuotationItemDto & {
    id: string;
    product?: ProductDto;
    unitPrice: number;
    lineTotal: number;
    calcBreakdown?: QuotationCalcBreakdown | string | null;
    originalPrice?: number;
    unit?: string;
    unitQty?: number;
    customUnit?: string;
    isManualFinalPrice?: boolean;
    linkedId?: string;
    remarks?: string;
};

type WorkspaceViewMode = "setup" | "items" | "taxes" | "all";
type ActiveSectionFilter = "all" | "imported" | "local" | "importedService" | "localService";

/* ─── Main Page Component ─────────────────────────────────────── */
export const QuotationFormPage = () => {
    const { id } = useParams<{ id: string }>();
    const location = useLocation();
    const isReviseMode = location.pathname.includes("/revise");
    const hasId = Boolean(id);
    const isEditMode = hasId && !isReviseMode;
    const navigate = useNavigate();
    const { companyCurrency, countryCode, countryProfile } = useAuth();
    const [searchParams] = useSearchParams();
    const leadIdParam = searchParams.get("leadId");

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [isSubmitted, setIsSubmitted] = useState(false);

    // Focused anti-scroll workspace view switcher (defaults to "items" when editing/revising, "setup" when creating)
    const [workspaceView, setWorkspaceView] = useState<WorkspaceViewMode>(hasId ? "items" : "setup");
    const [sectionFocus, setSectionFocus] = useState<ActiveSectionFilter>("all");

    // Per-section inline quick filter queries (shown when section > 5 rows)
    const [sectionQueries, setSectionQueries] = useState<{
        imported: string;
        local: string;
        importedService: string;
        localService: string;
    }>({
        imported: "",
        local: "",
        importedService: "",
        localService: "",
    });

    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [sites, setSites] = useState<SiteDto[]>([]);

    const [formData, setFormData] = useState<Omit<CreateQuotationDto, "items">>({
        customerId: 0,
        siteId: undefined,
        assetId: undefined,
        currency: companyCurrency || "PKR",
        exchangeRate: countryCode === "PK" ? 300 : 1,
        globalCommissionPct: 0,
        gstPercentage: countryProfile.defaultPrimaryTaxPercent ?? 18,
        incomeTaxPercentage: 0,
        provincialTaxType: "",
        provincialTaxPercentage: 0,
        adjustment: 0,
        quoteMode: "Local",
        supplyColumnMode: "Both",
        costFactorPct: 60,
        importationPct: 13.75,
        transportationPct: 2,
        profitPct: 15,
        localTransportationPct: 2,
        localProfitPct: 15,
        projectCode: "FPS",
        quoteHeadline: "",
        termsAndConditionsJson: "",
        showStamp: false,
    });

    // WHT state — UI-only, not submitted to backend, not on PDF
    const [whtPercentage, setWhtPercentage] = useState<number>(6);

    // Selections for Quote Sections
    const [showImported, setShowImported] = useState(false);
    const [showLocal, setShowLocal] = useState(false);
    const [showImportedServices, setShowImportedServices] = useState(false);
    const [showLocalServices, setShowLocalServices] = useState(false);

    // Lists holding our UI items
    const [importedItems, setImportedItems] = useState<UiItem[]>([]);
    const [localItems, setLocalItems] = useState<UiItem[]>([]);
    const [importedServiceItems, setImportedServiceItems] = useState<UiItem[]>([]);
    const [localServiceItems, setLocalServiceItems] = useState<UiItem[]>([]);

    const [deletedImportedServiceIds, setDeletedImportedServiceIds] = useState<Set<string>>(new Set());
    const [deletedLocalServiceIds, setDeletedLocalServiceIds] = useState<Set<string>>(new Set());

    // Breakdown Modal state
    const [modalBreakdown, setModalBreakdown] = useState<QuotationCalcBreakdown | null>(null);

    // Product Selection Modal Target (index === -1 means Quick Add / Append mode)
    const [productModalTarget, setProductModalTarget] = useState<{
        list: "imported" | "local";
        index: number;
    } | null>(null);

    // Custom row modal state
    const [customRowModal, setCustomRowModal] = useState<{
        isOpen: boolean;
        listType: "Imported" | "Local" | "ImportedService" | "LocalService" | null;
        rowIndex: string;
    }>({
        isOpen: false,
        listType: null,
        rowIndex: "",
    });

    const handleOpenProductModal = (target: { list: "imported" | "local"; index: number }) => {
        setProductModalTarget(target);
        window.dispatchEvent(new CustomEvent("closeSidebar"));
    };

    // Service name edit state
    const [editingServiceName, setEditingServiceName] = useState<{
        list: "imported" | "local" | "service" | "importedService" | "localService";
        index: number;
    } | null>(null);

    // Helper: make empty row
    const makeEmptyRow = (itemType: string): UiItem => ({
        id: Math.random().toString(36).slice(2, 11),
        productId: 0,
        quantity: 1,
        itemType,
        unitPrice: 0,
        lineTotal: 0,
        serviceName: itemType === "Service" ? "" : undefined,
        servicePrice: itemType === "Service" ? 0 : undefined,
        unit: "",
        unitQty: 0,
        customUnit: "",
    });

    // Sync service rows quantities & lineTotals 1-to-1 with their parent product rows
    useEffect(() => {
        if (!showImportedServices) return;
        setImportedServiceItems((prev) => {
            const { items, changed } = syncLinkedServiceItems(
                importedItems,
                prev,
                "ImportedService",
                deletedImportedServiceIds,
                makeEmptyRow
            );
            return changed ? items : prev;
        });
    }, [importedItems, showImportedServices, deletedImportedServiceIds]);

    useEffect(() => {
        if (!showLocalServices) return;
        setLocalServiceItems((prev) => {
            const { items, changed } = syncLinkedServiceItems(
                localItems,
                prev,
                "LocalService",
                deletedLocalServiceIds,
                makeEmptyRow
            );
            return changed ? items : prev;
        });
    }, [localItems, showLocalServices, deletedLocalServiceIds]);

    // Auto-add first row when supply section is toggled on
    useEffect(() => {
        if (showImported && importedItems.length === 0) {
            setImportedItems([makeEmptyRow("Imported")]);
        }
    }, [showImported, importedItems.length]);

    useEffect(() => {
        if (showLocal && localItems.length === 0) {
            setLocalItems([makeEmptyRow("Local")]);
        }
    }, [showLocal, localItems.length]);

    // Sync fresh new quotation currency & default tax rate when tenant profile finishes loading
    useEffect(() => {
        if (hasId) return;
        setFormData((prev) => ({
            ...prev,
            currency: companyCurrency || prev.currency || "PKR",
            exchangeRate: (companyCurrency || "PKR") === "USD" && prev.exchangeRate === 300 ? 1 : prev.exchangeRate,
            gstPercentage:
                prev.gstPercentage === 18 && countryCode !== "PK"
                    ? countryProfile.defaultPrimaryTaxPercent
                    : prev.gstPercentage,
        }));
    }, [hasId, companyCurrency, countryCode, countryProfile.defaultPrimaryTaxPercent]);

    // Initial Fetch
    useEffect(() => {
        const fetchDependencies = async () => {
            try {
                setLoading(true);
                const [custData, siteData] = await Promise.all([
                    customerService.getAll().catch(() => []),
                    siteService.getAll().catch(() => []),
                ]);
                setCustomers(custData);
                setSites(siteData);

                if (hasId) {
                    let quote;
                    try {
                        quote = await quotationService.getQuotationById(Number(id));
                    } catch (err: any) {
                        const msg =
                            err?.response?.data?.error ||
                            err?.response?.data?.Error ||
                            "Quotation not found.";
                        toast.error(msg);
                        navigate("/quotations");
                        return;
                    }

                    // Extract config percentages from saved calculation breakdown
                    const firstImported = quote.items.find(
                        (i) => i.itemType === "Imported" && i.calculationBreakdown
                    );
                    let savedCostFactor = 60,
                        savedImportPct = 13.75,
                        savedTransPct = 2,
                        savedProfitPct = 15,
                        savedExchangeRate = 300;
                    if (firstImported?.calculationBreakdown) {
                        const bd = parseCalcBreakdown(firstImported.calculationBreakdown);
                        if (bd) {
                            if (bd.costFactorPct !== undefined) savedCostFactor = bd.costFactorPct;
                            if (bd.importationPct !== undefined) savedImportPct = bd.importationPct;
                            if (bd.transportationPct !== undefined) savedTransPct = bd.transportationPct;
                            if (bd.profitPct !== undefined) savedProfitPct = bd.profitPct;
                            if (bd.exchangeRate !== undefined) savedExchangeRate = bd.exchangeRate;
                        }
                    }

                    const firstLocal = quote.items.find(
                        (i) => i.itemType === "Local" && i.calculationBreakdown
                    );
                    let savedLocalTransPct = 2,
                        savedLocalProfitPct = 15;
                    if (firstLocal?.calculationBreakdown) {
                        const bd = parseCalcBreakdown(firstLocal.calculationBreakdown);
                        if (bd) {
                            if (bd.transportationPct !== undefined) savedLocalTransPct = bd.transportationPct;
                            if (bd.profitPct !== undefined) savedLocalProfitPct = bd.profitPct;
                        }
                    }

                    const restoredConfig = {
                        exchangeRate: savedExchangeRate,
                        costFactorPct: savedCostFactor,
                        importationPct: savedImportPct,
                        transportationPct: savedTransPct,
                        profitPct: savedProfitPct,
                        localTransportationPct: savedLocalTransPct,
                        localProfitPct: savedLocalProfitPct,
                    };

                    setFormData((prev) => ({
                        ...prev,
                        customerId: quote.customerId,
                        siteId: quote.siteName
                            ? siteData.find((s) => s.name === quote.siteName)?.id
                            : undefined,
                        currency: quote.currency,
                        gstPercentage: quote.gstPercentage,
                        incomeTaxPercentage: quote.incomeTaxPercentage,
                        provincialTaxType: quote.provincialTaxType || "",
                        provincialTaxPercentage: quote.provincialTaxPercentage || 0,
                        adjustment: quote.adjustment,
                        quoteMode: quote.quoteMode || "Local",
                        supplyColumnMode: quote.supplyColumnMode || "Both",
                        projectCode: quote.projectCode || "FPS",
                        quoteHeadline: quote.quoteHeadline || "",
                        boqReferenceNumber: quote.boqReferenceNumber || "",
                        termsAndConditionsJson: quote.termsAndConditionsJson || "",
                        showStamp: quote.showStamp || false,
                        ...restoredConfig,
                    }));

                    setShowImported(quote.items.some((i) => i.itemType === "Imported"));
                    setShowLocal(quote.items.some((i) => i.itemType === "Local"));
                    setShowImportedServices(quote.items.some((i) => i.itemType === "ImportedService"));
                    setShowLocalServices(
                        quote.items.some(
                            (i) => i.itemType === "LocalService" || i.itemType === "Service"
                        )
                    );

                    const imp: UiItem[] = [];
                    const loc: UiItem[] = [];
                    const impSrv: UiItem[] = [];
                    const locSrv: UiItem[] = [];

                    const productIds = quote.items
                        .filter((i) => i.productId)
                        .map((i) => i.productId as number);
                    const uniqueIds = Array.from(new Set(productIds));
                    const loadedProducts = await Promise.all(
                        uniqueIds.map((pid) => productService.getById(pid).catch(() => null))
                    );
                    const validProducts = loadedProducts.filter((p) => p !== null) as ProductDto[];

                    quote.items.forEach((i) => {
                        const p = validProducts.find((prod) => prod.id === i.productId);
                        const isCustomUnit =
                            i.unit && !UNIT_OPTIONS.includes(i.unit) && i.unit !== "Custom";

                        let restoredServiceName = i.serviceName;
                        if (!p && i.description && i.itemType !== "Service") {
                            restoredServiceName = i.description;
                        } else if (
                            p &&
                            i.description &&
                            i.description !== p.name &&
                            i.description !== p.description
                        ) {
                            restoredServiceName = i.description;
                        }

                        let uiItem: UiItem = {
                            id: Math.random().toString(36).slice(2, 11),
                            productId: i.productId,
                            quantity: i.quantity,
                            itemType: i.itemType,
                            product: p,
                            unitPrice: i.unitPrice,
                            lineTotal: i.lineTotal,
                            serviceName: restoredServiceName,
                            servicePrice: i.originalPrice,
                            originalPrice: i.originalPrice,
                            calcBreakdown: parseCalcBreakdown(i.calculationBreakdown),
                            unit: isCustomUnit ? "Custom" : i.unit || "",
                            unitQty: i.unitQty || 0,
                            customUnit: isCustomUnit ? i.unit : "",
                            referenceNumber: i.referenceNumber || "",
                            remarks: i.remarks || "",
                        };

                        if (i.itemType === "Imported" && i.originalPrice > 0) {
                            uiItem = calculateImportedItem(
                                { ...uiItem, originalPrice: i.originalPrice },
                                restoredConfig,
                                i.originalPrice
                            );
                        }

                        if (i.itemType === "Imported") imp.push(uiItem);
                        else if (i.itemType === "Local") loc.push(uiItem);
                        else if (i.itemType === "ImportedService") impSrv.push(uiItem);
                        else locSrv.push(uiItem);
                    });

                    setImportedItems(imp);
                    setLocalItems(loc);

                    // Robust deduplication and linking for Imported Services
                    const cleanImpSrv: UiItem[] = [];
                    const usedImpSrv = new Set<number>();

                    imp.forEach((parent) => {
                        const defaultName =
                            parent.serviceName !== undefined
                                ? parent.serviceName
                                : parent.product
                                ? `${parent.product.name} ${
                                      parent.product.itemCode ? `(${parent.product.itemCode})` : ""
                                  }`
                                : "";

                        const matchIdx = impSrv.findIndex(
                            (s, idx) => !usedImpSrv.has(idx) && s.serviceName === defaultName
                        );
                        if (matchIdx !== -1) {
                            cleanImpSrv.push({ ...impSrv[matchIdx], linkedId: parent.id });
                            usedImpSrv.add(matchIdx);
                        }
                    });

                    impSrv.forEach((s, idx) => {
                        if (!usedImpSrv.has(idx)) {
                            const isDuplicate = imp.some((parent) => {
                                const defaultName =
                                    parent.serviceName !== undefined
                                        ? parent.serviceName
                                        : parent.product
                                        ? `${parent.product.name} ${
                                              parent.product.itemCode
                                                  ? `(${parent.product.itemCode})`
                                                  : ""
                                          }`
                                        : "";
                                return s.serviceName === defaultName;
                            });
                            if (!isDuplicate) cleanImpSrv.push(s);
                        }
                    });

                    // Robust deduplication and linking for Local Services
                    const cleanLocSrv: UiItem[] = [];
                    const usedLocSrv = new Set<number>();

                    loc.forEach((parent) => {
                        const defaultName =
                            parent.serviceName !== undefined
                                ? parent.serviceName
                                : parent.product
                                ? `${parent.product.name} ${
                                      parent.product.itemCode ? `(${parent.product.itemCode})` : ""
                                  }`
                                : "";

                        const matchIdx = locSrv.findIndex(
                            (s, idx) => !usedLocSrv.has(idx) && s.serviceName === defaultName
                        );
                        if (matchIdx !== -1) {
                            cleanLocSrv.push({ ...locSrv[matchIdx], linkedId: parent.id });
                            usedLocSrv.add(matchIdx);
                        }
                    });

                    locSrv.forEach((s, idx) => {
                        if (!usedLocSrv.has(idx)) {
                            const isDuplicate = loc.some((parent) => {
                                const defaultName =
                                    parent.serviceName !== undefined
                                        ? parent.serviceName
                                        : parent.product
                                        ? `${parent.product.name} ${
                                              parent.product.itemCode
                                                  ? `(${parent.product.itemCode})`
                                                  : ""
                                          }`
                                        : "";
                                return s.serviceName === defaultName;
                            });
                            if (!isDuplicate) cleanLocSrv.push(s);
                        }
                    });

                    setImportedServiceItems(cleanImpSrv);
                    setLocalServiceItems(cleanLocSrv);
                } else if (leadIdParam) {
                    const leadData = await salesService.getLead(Number(leadIdParam)).catch(() => null);
                    if (leadData) {
                        setFormData((prev) => ({
                            ...prev,
                            customerId: leadData.customerId,
                            siteId: leadData.siteName
                                ? siteData.find((s) => s.name === leadData.siteName)?.id
                                : undefined,
                            opportunityId: leadData.id,
                        }));
                    }
                }
            } catch {
                toast.error("Failed to load form dependencies.");
            } finally {
                setLoading(false);
            }
        };

        fetchDependencies();
    }, [id, hasId, leadIdParam, navigate]);

    // Recalculate imported items when config changes
    useEffect(() => {
        if (importedItems.length > 0) {
            setImportedItems((prev) => prev.map((item) => calculateImportedItem(item, formData)));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        formData.costFactorPct,
        formData.importationPct,
        formData.transportationPct,
        formData.profitPct,
        formData.exchangeRate,
    ]);

    // Recalculate local items when config changes
    useEffect(() => {
        if (localItems.length > 0) {
            setLocalItems((prev) => prev.map((item) => calculateLocalItem(item, formData)));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formData.localTransportationPct, formData.localProfitPct]);

    /* ─── Row Mutation Handlers ─── */
    const handleAddImported = () => {
        setImportedItems((prev) => [...prev, makeEmptyRow("Imported")]);
    };

    const handleAddLocal = () => {
        setLocalItems((prev) => [...prev, makeEmptyRow("Local")]);
    };

    const handleRemoveImported = (idx: number) => {
        setImportedItems((prev) => {
            const removed = prev[idx];
            if (removed && showImportedServices) {
                setImportedServiceItems((srv) => srv.filter((s) => s.linkedId !== removed.id));
            }
            return prev.filter((_, i) => i !== idx);
        });
    };

    const handleRemoveLocal = (idx: number) => {
        setLocalItems((prev) => {
            const removed = prev[idx];
            if (removed && showLocalServices) {
                setLocalServiceItems((srv) => srv.filter((s) => s.linkedId !== removed.id));
            }
            return prev.filter((_, i) => i !== idx);
        });
    };

    const handleRemoveImportedService = (rowId: string, linkedId?: string) => {
        setImportedServiceItems((prev) => prev.filter((x) => x.id !== rowId));
        if (linkedId) setDeletedImportedServiceIds((prev) => new Set(prev).add(linkedId));
    };

    const handleRemoveLocalService = (rowId: string, linkedId?: string) => {
        setLocalServiceItems((prev) => prev.filter((x) => x.id !== rowId));
        if (linkedId) setDeletedLocalServiceIds((prev) => new Set(prev).add(linkedId));
    };

    const handleAddImportedService = () => {
        setImportedServiceItems((prev) => [...prev, makeEmptyRow("ImportedService")]);
    };

    const handleAddLocalService = () => {
        setLocalServiceItems((prev) => [...prev, makeEmptyRow("LocalService")]);
    };

    const handleSupplyNameChange = (list: "imported" | "local", idx: number, newName: string) => {
        if (list === "imported") {
            const newArr = [...importedItems];
            newArr[idx] = { ...newArr[idx], serviceName: newName };
            setImportedItems(newArr);
        } else {
            const newArr = [...localItems];
            newArr[idx] = { ...newArr[idx], serviceName: newName };
            setLocalItems(newArr);
        }
    };

    const handleAddCustomRow = (
        listType: "Imported" | "Local" | "ImportedService" | "LocalService"
    ) => {
        setCustomRowModal({ isOpen: true, listType, rowIndex: "" });
    };

    const confirmAddCustomRow = () => {
        const { listType, rowIndex } = customRowModal;
        if (!listType) return;

        let targetIndex = parseInt(rowIndex, 10);
        if (isNaN(targetIndex) || targetIndex < 0) targetIndex = 1;

        const emptyRow = makeEmptyRow(listType);

        if (listType === "Imported") {
            const arr = [...importedItems];
            arr.splice(targetIndex, 0, emptyRow);
            setImportedItems(arr);
        } else if (listType === "Local") {
            const arr = [...localItems];
            arr.splice(targetIndex, 0, emptyRow);
            setLocalItems(arr);
        } else if (listType === "ImportedService") {
            const arr = [...importedServiceItems];
            arr.splice(targetIndex, 0, emptyRow);
            setImportedServiceItems(arr);
        } else if (listType === "LocalService") {
            const arr = [...localServiceItems];
            arr.splice(targetIndex, 0, emptyRow);
            setLocalServiceItems(arr);
        }
        setCustomRowModal({ isOpen: false, listType: null, rowIndex: "" });
    };

    const isMissingCatalogDraftItem = (item: UiItem): boolean => {
        const hasNoProduct = !item.productId || item.productId === 0;
        const hasZeroPrice =
            (!item.unitPrice || item.unitPrice <= 0) &&
            (!item.originalPrice || item.originalPrice <= 0);
        if (!hasNoProduct || !hasZeroPrice) return false;
        const rem = (item.remarks || "").toUpperCase();
        return (
            rem.includes("NOT IN DATABASE") ||
            rem.includes("REVIEW PRICING") ||
            Boolean(item.serviceName && item.serviceName.trim() !== "")
        );
    };

    const stripSystemMissingRemark = (remarks?: string): string | undefined => {
        if (!remarks) return undefined;
        const cleaned = remarks
            .replace(/\[NOT IN DATABASE\s*[—-]\s*ENTER PRICE\]/gi, "")
            .replace(/\[Review Pricing\]\s*Unmatched BOQ item/gi, "")
            .trim();
        return cleaned || undefined;
    };

    /* ─── Product Selection (Single & Multi-Select Batch) ─── */
    const buildCalculatedCatalogRow = (
        baseRow: UiItem,
        product: ProductDto,
        list: "imported" | "local"
    ): UiItem => {
        const listBasePrice = product.price ?? 0;
        const cleanItem: UiItem = {
            ...baseRow,
            originalPrice: undefined,
            calcBreakdown: undefined,
            isManualFinalPrice: false,
            finalPriceOverride: undefined,
            unitPrice: 0,
            lineTotal: 0,
            productId: product.id,
            product,
            serviceName: formatCatalogProductQuoteName(product),
            remarks: stripSystemMissingRemark(baseRow.remarks),
        };
        return list === "imported"
            ? calculateImportedItem(cleanItem, formData, listBasePrice)
            : calculateLocalItem(cleanItem, formData, listBasePrice);
    };

    const applySelectedProducts = (selectedProducts: ProductDto[]) => {
        if (!productModalTarget || selectedProducts.length === 0) return;
        const { list, index } = productModalTarget;
        const itemType = list === "imported" ? "Imported" : "Local";

        const applyToArray = (currentArr: UiItem[]): UiItem[] => {
            const nextArr = [...currentArr];
            if (index >= 0 && index < nextArr.length) {
                const firstRow = buildCalculatedCatalogRow(nextArr[index], selectedProducts[0], list);
                const extraRows = selectedProducts
                    .slice(1)
                    .map((p) => buildCalculatedCatalogRow(makeEmptyRow(itemType), p, list));
                nextArr.splice(index, 1, firstRow, ...extraRows);
                return nextArr;
            }
            // Quick Add / Append mode (index === -1): replace trailing blank placeholder row if empty
            const lastIdx = nextArr.length - 1;
            const lastIsBlank =
                lastIdx >= 0 &&
                (!nextArr[lastIdx].productId || nextArr[lastIdx].productId === 0) &&
                !nextArr[lastIdx].serviceName?.trim() &&
                !nextArr[lastIdx].originalPrice;

            const newRows = selectedProducts.map((p, idx) =>
                buildCalculatedCatalogRow(
                    idx === 0 && lastIsBlank ? nextArr[lastIdx] : makeEmptyRow(itemType),
                    p,
                    list
                )
            );

            if (lastIsBlank) {
                nextArr.splice(lastIdx, 1, ...newRows);
            } else {
                nextArr.push(...newRows);
            }
            return nextArr;
        };

        if (list === "imported") {
            setImportedItems(applyToArray);
            setShowImportedServices(true);
        } else {
            setLocalItems(applyToArray);
            setShowLocalServices(true);
        }
        setProductModalTarget(null);
    };

    /* ─── Resolve unit for payload ─── */
    const resolveUnit = (item: UiItem) => {
        if (item.unit === "Custom" && item.customUnit) return item.customUnit;
        return item.unit || "";
    };

    /* ─── Enter key moves to next product row ─── */
    const handleProductRowKeyDown = (
        e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
        sectionAttr: string,
        rowIdx: number,
        addRowFn: () => void
    ) => {
        if (e.key !== "Enter") return;
        if (e.shiftKey && e.currentTarget.tagName.toLowerCase() === "textarea") {
            return;
        }

        e.preventDefault();
        const allInputs = Array.from(
            document.querySelectorAll<HTMLElement>(
                `[data-section="${sectionAttr}"] input, [data-section="${sectionAttr}"] textarea`
            )
        );
        const currentIndex = allInputs.indexOf(e.currentTarget as HTMLElement);
        const nextRowFirstInput = allInputs.find((el, i) => {
            const elRow = Number((el as HTMLElement).dataset?.rowIndex ?? -1);
            return i > currentIndex && elRow > rowIdx;
        });
        if (nextRowFirstInput) {
            nextRowFirstInput.focus();
        } else {
            addRowFn();
            setTimeout(() => {
                const updated = Array.from(
                    document.querySelectorAll<HTMLElement>(
                        `[data-section="${sectionAttr}"] input, [data-section="${sectionAttr}"] textarea`
                    )
                );
                const lastInput = updated[updated.length - 1];
                if (lastInput) lastInput.focus();
            }, 50);
        }
    };

    /* ─── Pure Totals & Item Counts ─── */
    const totals = useMemo(
        () =>
            calculateQuotationTotals(
                {
                    showImported,
                    showLocal,
                    showImportedServices,
                    showLocalServices,
                    importedItems,
                    localItems,
                    importedServiceItems,
                    localServiceItems,
                },
                {
                    gstPercentage: formData.gstPercentage,
                    incomeTaxPercentage: formData.incomeTaxPercentage,
                    provincialTaxPercentage: formData.provincialTaxPercentage,
                    adjustment: formData.adjustment,
                    whtPercentage,
                }
            ),
        [
            showImported,
            showLocal,
            showImportedServices,
            showLocalServices,
            importedItems,
            localItems,
            importedServiceItems,
            localServiceItems,
            formData.gstPercentage,
            formData.incomeTaxPercentage,
            formData.provincialTaxPercentage,
            formData.adjustment,
            whtPercentage,
        ]
    );

    const totalItemCount = useMemo(() => {
        let count = 0;
        if (showImported) count += importedItems.length;
        if (showLocal) count += localItems.length;
        if (showImportedServices) count += importedServiceItems.length;
        if (showLocalServices) count += localServiceItems.length;
        return count;
    }, [
        showImported,
        showLocal,
        showImportedServices,
        showLocalServices,
        importedItems.length,
        localItems.length,
        importedServiceItems.length,
        localServiceItems.length,
    ]);

    const activeSectionCount =
        (showImported ? 1 : 0) +
        (showLocal ? 1 : 0) +
        (showImportedServices ? 1 : 0) +
        (showLocalServices ? 1 : 0);

    /* ─── Quick Filter Helper for Large Tables (>5 rows) ─── */
    const filterIndexedRows = (items: UiItem[], query: string) => {
        const trimmed = query.trim().toLowerCase();
        const indexed = items.map((item, idx) => ({ item, idx }));
        if (!trimmed) return indexed;
        const tokens = trimmed.split(/\s+/).filter(Boolean);
        return indexed.filter(({ item }) => {
            const hay = [
                item.serviceName,
                item.product?.name,
                item.product?.itemCode,
                item.product?.brand,
                item.referenceNumber,
                item.remarks,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
            return tokens.every((t) => hay.includes(t));
        });
    };

    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();

        if (formData.customerId === 0) {
            toast.error("Please select a customer.");
            if (workspaceView !== "all") setWorkspaceView("setup");
            return;
        }

        const payloadItems: CreateQuotationItemDto[] = [];

        if (showImported) {
            const valid = importedItems.filter(
                (i) =>
                    (i.productId && i.productId > 0) ||
                    (i.serviceName && i.serviceName.trim() !== "")
            );
            payloadItems.push(
                ...valid.map((i) => ({
                    productId: i.productId && i.productId > 0 ? i.productId : null,
                    quantity: i.quantity,
                    itemType: "Imported",
                    serviceName: i.serviceName || undefined,
                    overridePrice: i.originalPrice,
                    finalPriceOverride: i.isManualFinalPrice ? i.unitPrice : undefined,
                    unit: resolveUnit(i),
                    unitQty: i.unitQty || 0,
                    referenceNumber: i.referenceNumber || undefined,
                    remarks:
                        (i.unitPrice > 0 || (i.originalPrice ?? 0) > 0)
                            ? stripSystemMissingRemark(i.remarks)
                            : i.remarks || undefined,
                }))
            );
        }
        if (showLocal) {
            const valid = localItems.filter(
                (i) =>
                    (i.productId && i.productId > 0) ||
                    (i.serviceName && i.serviceName.trim() !== "")
            );
            payloadItems.push(
                ...valid.map((i) => ({
                    productId: i.productId && i.productId > 0 ? i.productId : null,
                    quantity: i.quantity,
                    itemType: "Local",
                    serviceName: i.serviceName || undefined,
                    manualCommissionPct: i.manualCommissionPct,
                    overridePrice: i.originalPrice,
                    finalPriceOverride: i.isManualFinalPrice ? i.unitPrice : undefined,
                    unit: resolveUnit(i),
                    unitQty: i.unitQty || 0,
                    referenceNumber: i.referenceNumber || undefined,
                    remarks:
                        (i.unitPrice > 0 || (i.originalPrice ?? 0) > 0)
                            ? stripSystemMissingRemark(i.remarks)
                            : i.remarks || undefined,
                }))
            );
        }
        if (showImportedServices) {
            const valid = importedServiceItems.filter(
                (i) => i.serviceName && i.serviceName.trim() !== ""
            );
            payloadItems.push(
                ...valid.map((i) => ({
                    quantity: i.quantity,
                    itemType: "ImportedService",
                    serviceName: i.serviceName,
                    servicePrice: i.servicePrice,
                    unit: resolveUnit(i),
                    unitQty: i.unitQty || 0,
                    referenceNumber: i.referenceNumber || undefined,
                    remarks: i.remarks || undefined,
                }))
            );
        }
        if (showLocalServices) {
            const valid = localServiceItems.filter(
                (i) => i.serviceName && i.serviceName.trim() !== ""
            );
            payloadItems.push(
                ...valid.map((i) => ({
                    quantity: i.quantity,
                    itemType: "LocalService",
                    serviceName: i.serviceName,
                    servicePrice: i.servicePrice,
                    unit: resolveUnit(i),
                    unitQty: i.unitQty || 0,
                    referenceNumber: i.referenceNumber || undefined,
                    remarks: i.remarks || undefined,
                }))
            );
        }

        if (payloadItems.length === 0) {
            toast.error("Please add at least one valid product or service line item.");
            if (workspaceView !== "all") setWorkspaceView("items");
            return;
        }

        const modes = [];
        if (showImported) modes.push("Imported");
        if (showLocal) modes.push("Local");
        if (showImportedServices) modes.push("Imported Services");
        if (showLocalServices) modes.push("Local Services");

        const finalQuoteMode = modes.length > 0 ? modes.join(",") : "Local";

        setSaving(true);
        try {
            const payload: CreateQuotationDto = {
                ...formData,
                quoteMode: finalQuoteMode,
                items: payloadItems,
            };

            if (isReviseMode) {
                payload.reviseQuoteId = Number(id);
            }

            if (isEditMode) {
                await quotationService.updateQuotation(Number(id), payload);
                toast.success("Quotation updated successfully");
            } else if (isReviseMode) {
                await quotationService.createQuotation(payload);
                toast.success("Quotation revised successfully");
            } else {
                await quotationService.createQuotation(payload);
                toast.success("Quotation created successfully");
            }
            setIsSubmitted(true);
            navigate("/quotations");
        } catch (error: any) {
            toast.error(
                error?.response?.data?.message ||
                    error?.response?.data?.Error ||
                    "Error saving quotation"
            );
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center p-24">
                <Loader2 className="animate-spin h-8 w-8 text-[#1E3A8A]" />
            </div>
        );
    }

    const availableSites = sites.filter((s) => s.customerId === formData.customerId);
    const selectedCustomer = customers.find((c) => c.id === formData.customerId);
    const activeCurrency = formData.currency || companyCurrency || "PKR";

    /* ─── Orderful 8px Industrial Input Classes ─── */
    const inputCls =
        "w-full bg-background border border-border text-foreground rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/25 focus:border-[#1E3A8A] transition-colors";
    const selectCls = inputCls + " appearance-none";
    const tinyInputCls =
        "w-16 bg-background text-foreground border border-border rounded-lg px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/25 focus:border-[#1E3A8A]";

    /* ─── Service name display with edit ─── */
    const renderServiceNameDisplay = (
        item: UiItem,
        idx: number,
        list: "imported" | "local" | "service" | "importedService" | "localService"
    ) => {
        const isEditing = editingServiceName?.list === list && editingServiceName?.index === idx;
        const setItems =
            list === "imported"
                ? setImportedItems
                : list === "local"
                ? setLocalItems
                : list === "importedService"
                ? setImportedServiceItems
                : setLocalServiceItems;
        const items =
            list === "imported"
                ? importedItems
                : list === "local"
                ? localItems
                : list === "importedService"
                ? importedServiceItems
                : localServiceItems;

        const displayName = item.serviceName || (item.product?.name ? item.product.name : "");

        if (isEditing) {
            return (
                <AutoResizeTextarea
                    rows={2}
                    className={inputCls + " resize-y"}
                    value={
                        item.serviceName !== undefined
                            ? item.serviceName
                            : item.product
                            ? item.product.name
                            : ""
                    }
                    autoFocus
                    placeholder="Enter custom service name..."
                    onBlur={() => setEditingServiceName(null)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            setEditingServiceName(null);
                        }
                    }}
                    onChange={(e) => {
                        const newArr = [...items];
                        newArr[idx] = { ...newArr[idx], serviceName: e.target.value };
                        setItems(newArr);
                    }}
                />
            );
        }

        return (
            <div
                className="flex items-center justify-between w-full min-w-0 bg-background border border-border rounded-lg px-3 py-1.5 text-sm cursor-pointer hover:border-[#1E3A8A]/50 transition-colors"
                onClick={(e) => {
                    e.stopPropagation();
                    setEditingServiceName({ list, index: idx });
                }}
            >
                <span className="text-foreground font-medium whitespace-pre-wrap">
                    {displayName || "Tap to enter service name..."}
                </span>
                <button
                    type="button"
                    className="p-1 shrink-0 text-muted-foreground hover:text-[#1E3A8A] transition-colors"
                    title="Edit Service Name"
                >
                    <Pencil className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    };

    /* ─── Quick Filter Bar Renderer (when section has > 5 rows) ─── */
    const renderSectionQuickFilter = (
        key: "imported" | "local" | "importedService" | "localService",
        totalRows: number,
        shownRows: number
    ) => {
        if (totalRows <= 5 && !sectionQueries[key]) return null;
        return (
            <div className="flex items-center gap-2 mb-3">
                <div className="relative flex-1 max-w-sm">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                        type="text"
                        value={sectionQueries[key]}
                        onChange={(e) =>
                            setSectionQueries((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder={`Quick filter ${totalRows} rows (name, code, ref #)...`}
                        className="w-full bg-background border border-border rounded-lg pl-8 pr-14 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/25 focus:border-[#1E3A8A]"
                    />
                    {sectionQueries[key] && (
                        <button
                            type="button"
                            onClick={() =>
                                setSectionQueries((prev) => ({ ...prev, [key]: "" }))
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground hover:text-foreground px-1 rounded bg-muted"
                        >
                            Clear
                        </button>
                    )}
                </div>
                {sectionQueries[key] && (
                    <span className="text-xs text-muted-foreground">
                        Showing <strong className="text-foreground">{shownRows}</strong> of{" "}
                        {totalRows}
                    </span>
                )}
            </div>
        );
    };

    /* ─── Section Toggle Strip (reusable in Setup & Line Items) ─── */
    const renderSectionsToggleBar = () => (
        <div className="bg-card border border-border rounded-lg p-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    Active Quotation Sections
                </span>
                <span className="text-xs text-muted-foreground">
                    Toggle supply &amp; service tables included in this quote
                </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {[
                    {
                        label: "Imported Items Supply",
                        count: importedItems.length,
                        checked: showImported,
                        onChange: setShowImported,
                        dotCls: "bg-blue-500",
                    },
                    {
                        label: "Local Items Supply",
                        count: localItems.length,
                        checked: showLocal,
                        onChange: setShowLocal,
                        dotCls: "bg-emerald-500",
                    },
                    {
                        label: "Imported Items Services",
                        count: importedServiceItems.length,
                        checked: showImportedServices,
                        onChange: setShowImportedServices,
                        dotCls: "bg-purple-500",
                    },
                    {
                        label: "Local Items Services",
                        count: localServiceItems.length,
                        checked: showLocalServices,
                        onChange: setShowLocalServices,
                        dotCls: "bg-amber-500",
                    },
                ].map((opt) => (
                    <label
                        key={opt.label}
                        className={`flex items-center justify-between gap-2 cursor-pointer px-3 py-2.5 rounded-lg border transition-all text-sm ${
                            opt.checked
                                ? "border-[#1E3A8A] bg-[#1E3A8A]/5 dark:bg-[#1E3A8A]/10"
                                : "border-border bg-background hover:border-foreground/30"
                        }`}
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            <input
                                type="checkbox"
                                className="hidden"
                                checked={opt.checked}
                                onChange={(e) => opt.onChange(e.target.checked)}
                            />
                            <div
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                    opt.checked
                                        ? "bg-[#1E3A8A] border-[#1E3A8A] text-white"
                                        : "border-muted-foreground/50 bg-card"
                                }`}
                            >
                                {opt.checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                            <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dotCls}`} />
                            <span className="font-semibold text-foreground text-xs sm:text-sm truncate">
                                {opt.label}
                            </span>
                        </div>
                        {opt.checked && (
                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-muted text-foreground tabular-nums shrink-0">
                                {opt.count}
                            </span>
                        )}
                    </label>
                ))}
            </div>
        </div>
    );

    /* ─── Mobile card renderers ─── */
    const renderImportedCard = (item: UiItem, idx: number) => {
        const bd = parseCalcBreakdown(item.calcBreakdown);
        const isMissingItem = isMissingCatalogDraftItem(item);
        return (
            <div
                key={item.id}
                className={`rounded-lg p-3.5 space-y-3 border ${
                    isMissingItem
                        ? "bg-amber-50/70 border-amber-400 ring-2 ring-amber-300/40"
                        : "bg-background border-border"
                }`}
            >
                {isMissingItem && (
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>Not in Database — Click 🔍 to Pick Product or Enter Price</span>
                    </div>
                )}
                <div className="flex items-center w-full gap-1.5">
                    <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                    <AutoResizeTextarea
                        rows={2}
                        className={
                            inputCls +
                            " flex-1 min-w-0 resize-y" +
                            (isMissingItem ? " !border-amber-400 !bg-amber-50 !font-bold !text-amber-950" : "")
                        }
                        placeholder={
                            isMissingItem
                                ? "⚠ Item not in database — enter name or pick product..."
                                : "Custom product name..."
                        }
                        value={
                            item.serviceName !== undefined
                                ? item.serviceName
                                : item.product
                                ? `${item.product.name} ${
                                      item.product.itemCode ? `(${item.product.itemCode})` : ""
                                  }`
                                : ""
                        }
                        onChange={(e) => handleSupplyNameChange("imported", idx, e.target.value)}
                    />
                    <button
                        type="button"
                        onClick={() => handleOpenProductModal({ list: "imported", index: idx })}
                        className="p-2 bg-secondary border border-border rounded-lg hover:border-[#1E3A8A] shrink-0 flex items-center justify-center"
                        title="Browse Catalog"
                    >
                        <Search className="h-4 w-4 text-foreground" />
                    </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                    <div className="col-span-2">
                        <label className="text-xs text-muted-foreground">Ref # (Optional)</label>
                        <input
                            type="text"
                            placeholder="e.g. ITEM-01"
                            className={inputCls + " !py-1 !text-xs mt-1"}
                            value={item.referenceNumber || ""}
                            onChange={(e) => {
                                const newArr = [...importedItems];
                                newArr[idx] = { ...newArr[idx], referenceNumber: e.target.value };
                                setImportedItems(newArr);
                            }}
                        />
                    </div>
                    <div className="col-span-2">
                        <label className="text-xs text-muted-foreground">Remarks</label>
                        <AutoResizeTextarea
                            rows={2}
                            placeholder="Remarks..."
                            className={inputCls + " !py-1 !text-xs mt-1"}
                            value={item.remarks || ""}
                            onChange={(e) => {
                                const newArr = [...importedItems];
                                newArr[idx] = { ...newArr[idx], remarks: e.target.value };
                                setImportedItems(newArr);
                            }}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                    <div>
                        <label className="text-xs text-muted-foreground">Unit</label>
                        <div className="flex flex-col gap-1 mt-1">
                            <select
                                className={selectCls + " !py-1.5 !text-xs"}
                                value={item.unit || ""}
                                onChange={(e) => {
                                    const newArr = [...importedItems];
                                    newArr[idx] = {
                                        ...newArr[idx],
                                        unit: e.target.value,
                                        customUnit:
                                            e.target.value === "Custom" ? newArr[idx].customUnit : "",
                                    };
                                    setImportedItems(newArr);
                                }}
                            >
                                <option value="">Select unit...</option>
                                {UNIT_OPTIONS.map((u) => (
                                    <option key={u} value={u}>
                                        {u}
                                    </option>
                                ))}
                            </select>
                            {item.unit === "Custom" && (
                                <input
                                    type="text"
                                    placeholder="Custom unit..."
                                    className={inputCls + " !py-1 !text-xs"}
                                    value={item.customUnit || ""}
                                    onChange={(e) => {
                                        const newArr = [...importedItems];
                                        newArr[idx] = { ...newArr[idx], customUnit: e.target.value };
                                        setImportedItems(newArr);
                                    }}
                                />
                            )}
                            <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="Unit Qty (e.g. 20)"
                                className={inputCls + " !py-1 !text-xs"}
                                value={item.unitQty || ""}
                                onChange={(e) => {
                                    const newArr = [...importedItems];
                                    newArr[idx] = { ...newArr[idx], unitQty: Number(e.target.value) };
                                    setImportedItems(newArr);
                                }}
                            />
                        </div>
                    </div>
                    <div>
                        <label className="text-xs text-muted-foreground">Qty</label>
                        <input
                            type="number"
                            className={inputCls + " !py-1.5 mt-1"}
                            min="1"
                            value={item.quantity}
                            onChange={(e) => {
                                const newArr = [...importedItems];
                                newArr[idx] = {
                                    ...newArr[idx],
                                    quantity: Number(e.target.value),
                                    lineTotal: Number(e.target.value) * newArr[idx].unitPrice,
                                };
                                setImportedItems(newArr);
                            }}
                        />
                    </div>
                </div>
                <div>
                    <label className="text-xs text-muted-foreground">Foreign / List Cost</label>
                    <input
                        type="number"
                        step="any"
                        className={inputCls + " !py-1.5 mt-1"}
                        min="0"
                        value={item.originalPrice || 0}
                        onChange={(e) => {
                            const newArr = [...importedItems];
                            newArr[idx] = {
                                ...newArr[idx],
                                originalPrice: Number(e.target.value),
                                isManualFinalPrice: false,
                            };
                            setImportedItems(newArr.map((x) => calculateImportedItem(x, formData)));
                        }}
                    />
                </div>
                <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5">
                        {bd && (
                            <button
                                type="button"
                                onClick={() => setModalBreakdown(bd)}
                                className="p-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 transition-colors"
                                title="View calculations"
                            >
                                <Calculator className="h-4 w-4 text-blue-500" />
                            </button>
                        )}
                        <input
                            type="number"
                            step="any"
                            className={inputCls + " !px-2 !py-1 text-right w-28 text-sm font-semibold"}
                            min="0"
                            value={item.unitPrice || 0}
                            onChange={(e) => {
                                const val = Number(e.target.value);
                                const newArr = [...importedItems];
                                newArr[idx] = {
                                    ...newArr[idx],
                                    unitPrice: val,
                                    finalPriceOverride: val,
                                    lineTotal: val * newArr[idx].quantity,
                                    isManualFinalPrice: true,
                                };
                                setImportedItems(newArr);
                            }}
                        />
                    </div>
                    <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-foreground tabular-nums">
                            {item.lineTotal > 0
                                ? item.lineTotal.toLocaleString(undefined, {
                                      maximumFractionDigits: 2,
                                  })
                                : "—"}
                        </span>
                        <button
                            type="button"
                            onClick={() => handleRemoveImported(idx)}
                            className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    const renderLocalCard = (item: UiItem, idx: number) => {
        const bd = parseCalcBreakdown(item.calcBreakdown);
        const isMissingItem = isMissingCatalogDraftItem(item);
        return (
            <div
                key={item.id}
                className={`rounded-lg p-3.5 space-y-3 border ${
                    isMissingItem
                        ? "bg-amber-50/70 border-amber-400 ring-2 ring-amber-300/40"
                        : "bg-background border-border"
                }`}
            >
                {isMissingItem && (
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>Not in Database — Click 🔍 to Pick Product or Enter Price</span>
                    </div>
                )}
                <div className="flex items-center w-full gap-1.5">
                    <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                    <AutoResizeTextarea
                        rows={2}
                        className={
                            inputCls +
                            " flex-1 min-w-0 resize-y" +
                            (isMissingItem ? " !border-amber-400 !bg-amber-50 !font-bold !text-amber-950" : "")
                        }
                        placeholder={
                            isMissingItem
                                ? "⚠ Item not in database — enter name or pick product..."
                                : "Custom product name..."
                        }
                        value={
                            item.serviceName !== undefined
                                ? item.serviceName
                                : item.product
                                ? `${item.product.name} ${
                                      item.product.itemCode ? `(${item.product.itemCode})` : ""
                                  }`
                                : ""
                        }
                        onChange={(e) => handleSupplyNameChange("local", idx, e.target.value)}
                    />
                    <button
                        type="button"
                        onClick={() => handleOpenProductModal({ list: "local", index: idx })}
                        className="p-2 bg-secondary border border-border rounded-lg hover:border-[#1E3A8A] shrink-0 flex items-center justify-center"
                        title="Browse Catalog"
                    >
                        <Search className="h-4 w-4 text-foreground" />
                    </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                    <div className="col-span-2">
                        <label className="text-xs text-muted-foreground">Ref # (Optional)</label>
                        <input
                            type="text"
                            placeholder="e.g. ITEM-01"
                            className={inputCls + " !py-1 !text-xs mt-1"}
                            value={item.referenceNumber || ""}
                            onChange={(e) => {
                                const newArr = [...localItems];
                                newArr[idx] = { ...newArr[idx], referenceNumber: e.target.value };
                                setLocalItems(newArr);
                            }}
                        />
                    </div>
                    <div className="col-span-2">
                        <label className="text-xs text-muted-foreground">Remarks</label>
                        <AutoResizeTextarea
                            rows={2}
                            placeholder="Remarks..."
                            className={inputCls + " !py-1 !text-xs mt-1"}
                            value={item.remarks || ""}
                            onChange={(e) => {
                                const newArr = [...localItems];
                                newArr[idx] = { ...newArr[idx], remarks: e.target.value };
                                setLocalItems(newArr);
                            }}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                    <div>
                        <label className="text-xs text-muted-foreground">Unit</label>
                        <div className="flex flex-col gap-1 mt-1">
                            <select
                                className={selectCls + " !py-1.5 !text-xs"}
                                value={item.unit || ""}
                                onChange={(e) => {
                                    const newArr = [...localItems];
                                    newArr[idx] = {
                                        ...newArr[idx],
                                        unit: e.target.value,
                                        customUnit:
                                            e.target.value === "Custom" ? newArr[idx].customUnit : "",
                                    };
                                    setLocalItems(newArr);
                                }}
                            >
                                <option value="">Select unit...</option>
                                {UNIT_OPTIONS.map((u) => (
                                    <option key={u} value={u}>
                                        {u}
                                    </option>
                                ))}
                            </select>
                            {item.unit === "Custom" && (
                                <input
                                    type="text"
                                    placeholder="Custom unit..."
                                    className={inputCls + " !py-1 !text-xs"}
                                    value={item.customUnit || ""}
                                    onChange={(e) => {
                                        const newArr = [...localItems];
                                        newArr[idx] = { ...newArr[idx], customUnit: e.target.value };
                                        setLocalItems(newArr);
                                    }}
                                />
                            )}
                            <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="Unit Qty (e.g. 20)"
                                className={inputCls + " !py-1 !text-xs"}
                                value={item.unitQty || ""}
                                onChange={(e) => {
                                    const newArr = [...localItems];
                                    newArr[idx] = { ...newArr[idx], unitQty: Number(e.target.value) };
                                    setLocalItems(newArr);
                                }}
                            />
                        </div>
                    </div>
                    <div>
                        <label className="text-xs text-muted-foreground">Qty</label>
                        <input
                            type="number"
                            className={inputCls + " !py-1.5 mt-1"}
                            min="1"
                            value={item.quantity}
                            onChange={(e) => {
                                const newArr = [...localItems];
                                newArr[idx] = { ...newArr[idx], quantity: Number(e.target.value) };
                                setLocalItems(newArr.map((x) => calculateLocalItem(x, formData)));
                            }}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                    <div>
                        <label className="text-xs text-muted-foreground">Base Price ({activeCurrency})</label>
                        <input
                            type="number"
                            step="any"
                            className={inputCls + " !py-1.5 mt-1"}
                            min="0"
                            value={item.originalPrice || 0}
                            onChange={(e) => {
                                const newArr = [...localItems];
                                newArr[idx] = {
                                    ...newArr[idx],
                                    originalPrice: Number(e.target.value),
                                    isManualFinalPrice: false,
                                };
                                setLocalItems(newArr.map((x) => calculateLocalItem(x, formData)));
                            }}
                        />
                    </div>
                    <div>
                        <div className="flex justify-between items-center mb-1">
                            <label className="text-xs text-muted-foreground">Final Unit ({activeCurrency})</label>
                            {bd && (
                                <button
                                    type="button"
                                    onClick={() => setModalBreakdown(bd)}
                                    className="text-emerald-500 hover:text-emerald-600 transition-colors"
                                >
                                    <Calculator className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        <input
                            type="number"
                            step="any"
                            min="0"
                            className={inputCls + " !py-1.5 text-right font-semibold"}
                            value={item.unitPrice || 0}
                            onChange={(e) => {
                                const val = Number(e.target.value);
                                const newArr = [...localItems];
                                newArr[idx] = {
                                    ...newArr[idx],
                                    unitPrice: val,
                                    finalPriceOverride: val,
                                    lineTotal: val * newArr[idx].quantity,
                                    isManualFinalPrice: true,
                                };
                                setLocalItems(newArr);
                            }}
                        />
                    </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-bold text-foreground tabular-nums">
                        {item.lineTotal > 0
                            ? item.lineTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })
                            : "—"}
                    </span>
                    <button
                        type="button"
                        onClick={() => handleRemoveLocal(idx)}
                        className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            </div>
        );
    };

    const filteredImportedRows = filterIndexedRows(importedItems, sectionQueries.imported);
    const filteredLocalRows = filterIndexedRows(localItems, sectionQueries.local);
    const filteredImportedServiceRows = filterIndexedRows(
        importedServiceItems,
        sectionQueries.importedService
    );
    const filteredLocalServiceRows = filterIndexedRows(
        localServiceItems,
        sectionQueries.localService
    );

    const showSetupPane = workspaceView === "setup" || workspaceView === "all";
    const showItemsPane = workspaceView === "items" || workspaceView === "all";
    const showTaxesPane = workspaceView === "taxes" || workspaceView === "all";

    return (
        <>
            <FormPrompt
                isDirty={
                    !isSubmitted &&
                    !saving &&
                    (importedItems.length > 0 ||
                        localItems.length > 0 ||
                        importedServiceItems.length > 0 ||
                        localServiceItems.length > 0 ||
                        formData.customerId > 0)
                }
            />

            <div className="max-w-[1440px] mx-auto pb-20 space-y-4">
                {/* ═════════════════════════════════════════════════════════════
                    STICKY COMMAND BAR & WORKSPACE STEPPER (ZERO-SCROLL DECK)
                   ═════════════════════════════════════════════════════════════ */}
                <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-sm px-3.5 py-2.5 space-y-2.5">
                    {/* Top Row: Back + Title + Live Totals Pill Strip + Primary Vermillion Save CTA */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <button
                                type="button"
                                onClick={() => navigate("/quotations")}
                                className="p-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
                                title="Back to Quotations"
                            >
                                <ArrowLeft className="h-4 w-4" />
                            </button>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">
                                        {isEditMode
                                            ? "Edit Quotation"
                                            : isReviseMode
                                            ? "Revise Quotation"
                                            : "New Quotation"}
                                    </h1>
                                    {selectedCustomer ? (
                                        <span className="px-2 py-0.5 rounded-lg bg-muted text-foreground text-xs font-semibold truncate max-w-[220px]">
                                            {selectedCustomer.name}
                                        </span>
                                    ) : (
                                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-xs font-medium">
                                            No Customer Selected
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Live Totals Pill Strip + Primary Save Button */}
                        <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <div className="hidden xl:flex items-center gap-2 text-xs bg-background border border-border rounded-lg px-3 py-1.5">
                                <span className="text-muted-foreground">
                                    Items:{" "}
                                    <strong className="text-foreground tabular-nums">
                                        {totalItemCount}
                                    </strong>
                                </span>
                                <span className="text-border">·</span>
                                <span className="text-muted-foreground">
                                    Subtotal:{" "}
                                    <strong className="text-foreground tabular-nums">
                                        {totals.subTotal.toLocaleString(undefined, {
                                            maximumFractionDigits: 0,
                                        })}
                                    </strong>
                                </span>
                                <span className="text-border">·</span>
                                <span className="text-muted-foreground">
                                    Tax:{" "}
                                    <strong className="text-foreground tabular-nums">
                                        +{totals.totalTax.toLocaleString(undefined, {
                                            maximumFractionDigits: 0,
                                        })}
                                    </strong>
                                </span>
                            </div>

                            <div className="flex items-center gap-1.5 bg-muted/70 dark:bg-secondary border border-border rounded-lg px-3 py-1.5 text-xs sm:text-sm">
                                <span className="text-muted-foreground font-medium">Grand Total:</span>
                                <span className="font-black text-foreground tabular-nums">
                                    {totals.grand.toLocaleString(undefined, {
                                        maximumFractionDigits: 2,
                                    })}{" "}
                                    <span className="text-[11px] font-semibold text-muted-foreground">
                                        {activeCurrency}
                                    </span>
                                </span>
                            </div>

                            <button
                                type="button"
                                onClick={() => handleSubmit()}
                                disabled={saving}
                                className="px-4 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-semibold shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                {isEditMode ? "Update Quote" : isReviseMode ? "Save Revision" : "Save Quotation"}
                            </button>
                        </div>
                    </div>

                    {/* Bottom Row: Focused Workspace Stepper Tabs */}
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/70 overflow-x-auto custom-scrollbar">
                        <div className="flex items-center gap-1.5">
                            {(
                                [
                                    {
                                        id: "setup" as WorkspaceViewMode,
                                        label: "1. Client & Setup",
                                        icon: Building2,
                                    },
                                    {
                                        id: "items" as WorkspaceViewMode,
                                        label: `2. Line Items (${totalItemCount})`,
                                        icon: PackageCheck,
                                    },
                                    {
                                        id: "taxes" as WorkspaceViewMode,
                                        label: "3. Taxes & Terms",
                                        icon: Receipt,
                                    },
                                    {
                                        id: "all" as WorkspaceViewMode,
                                        label: "All-in-One View",
                                        icon: LayoutList,
                                    },
                                ] as const
                            ).map((tab) => {
                                const Icon = tab.icon;
                                const active = workspaceView === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setWorkspaceView(tab.id)}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                                            active
                                                ? "bg-[#1E3A8A] text-white shadow-xs"
                                                : "bg-background text-muted-foreground hover:text-foreground border border-border"
                                        }`}
                                    >
                                        <Icon className="w-3.5 h-3.5" />
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                            <span>FX: 1 List = {formData.exchangeRate} {activeCurrency}</span>
                        </div>
                    </div>
                </div>

                {/* ═════════════════════════════════════════════════════════════
                    MAIN QUOTATION FORM WORKSPACE
                   ═════════════════════════════════════════════════════════════ */}
                <form onSubmit={handleSubmit} className="space-y-4">
                    {/* ── PANE 1: CLIENT & SETUP ── */}
                    {showSetupPane && (
                        <div className="space-y-4">
                            {renderSectionsToggleBar()}

                            {/* Client, Site, Supply Mode, FX Rate */}
                            <div className="bg-card border border-border rounded-lg p-4 shadow-xs">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                                    Client &amp; Document Configuration
                                </h2>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            Customer
                                        </label>
                                        <select
                                            value={formData.customerId}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    customerId: Number(e.target.value),
                                                    siteId: 0,
                                                })
                                            }
                                            className={selectCls}
                                        >
                                            <option value={0} disabled>
                                                Select customer...
                                            </option>
                                            {customers.map((c) => (
                                                <option key={c.id} value={c.id}>
                                                    {c.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            Site / Location
                                        </label>
                                        <select
                                            value={formData.siteId || 0}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    siteId: Number(e.target.value) || undefined,
                                                })
                                            }
                                            className={selectCls}
                                        >
                                            <option value={0}>No Site</option>
                                            {availableSites.map((s) => (
                                                <option key={s.id} value={s.id}>
                                                    {s.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            PDF Supply Column
                                        </label>
                                        <select
                                            value={formData.supplyColumnMode}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    supplyColumnMode: e.target.value,
                                                })
                                            }
                                            className={selectCls}
                                        >
                                            <option value="Both">Both (Imported + Local)</option>
                                            <option value="ImportedOnly">
                                                Imported Items Supply &amp; Services Only
                                            </option>
                                            <option value="LocalOnly">
                                                Local Items Supply &amp; Services Only
                                            </option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-[#1E3A8A] block mb-1.5">
                                            Exchange Rate (Foreign / List → {activeCurrency})
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={formData.exchangeRate}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    exchangeRate: Number(e.target.value),
                                                })
                                            }
                                            className={inputCls + " font-semibold"}
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 pt-4 border-t border-border/70">
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            Project Code (Quote Suffix)
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="FPS"
                                            value={formData.projectCode || ""}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    projectCode: e.target.value.toUpperCase(),
                                                })
                                            }
                                            className={inputCls}
                                        />
                                        <p className="text-[11px] text-muted-foreground mt-1">
                                            Format: QT-AA#####-{formData.projectCode || "FPS"}-R0
                                        </p>
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            PDF Headline (auto-generated if blank)
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="e.g. Fire Fighting Equipments for Site"
                                            value={formData.quoteHeadline || ""}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    quoteHeadline: e.target.value,
                                                })
                                            }
                                            className={inputCls}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                                            BOQ Reference Number (Optional)
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="e.g. BOQ-2026-001"
                                            value={formData.boqReferenceNumber || ""}
                                            onChange={(e) =>
                                                setFormData({
                                                    ...formData,
                                                    boqReferenceNumber: e.target.value,
                                                })
                                            }
                                            className={inputCls}
                                        />
                                    </div>
                                </div>
                            </div>

                            {workspaceView === "setup" && (
                                <div className="flex justify-end">
                                    <button
                                        type="button"
                                        onClick={() => setWorkspaceView("items")}
                                        className="px-4 py-2 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-sm font-semibold flex items-center gap-1.5 transition-colors"
                                    >
                                        Next: Build Line Items ({totalItemCount})
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── PANE 2: LINE ITEMS ── */}
                    {showItemsPane && (
                        <div className="space-y-4">
                            {/* Show section toggle bar inside Line Items tab when Setup pane isn't simultaneously visible */}
                            {workspaceView === "items" && renderSectionsToggleBar()}

                            {/* Highlighted Banner when Zen AI Draft Quotation contains items not found in database */}
                            {(() => {
                                const missingRows = [
                                    ...(showImported ? importedItems : []),
                                    ...(showLocal ? localItems : []),
                                ].filter(isMissingCatalogDraftItem);
                                if (missingRows.length === 0) return null;
                                return (
                                    <div className="rounded-xl bg-amber-50 border-2 border-amber-300 p-3.5 flex items-start gap-2.5 shadow-2xs">
                                        <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                                        <div className="space-y-1.5 min-w-0">
                                            <div className="text-xs sm:text-sm font-extrabold text-amber-950">
                                                {missingRows.length} Quoted Item(s) Not Found in Database — Highlighted Below for Pricing
                                            </div>
                                            <p className="text-xs text-amber-900">
                                                Click the <strong>🔍 search button</strong> next to any highlighted item name holder below to auto-fill a catalog product, or type its Base / Final price directly:
                                            </p>
                                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                                                {missingRows.map((mr) => (
                                                    <span
                                                        key={mr.id}
                                                        className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-400 text-xs font-bold text-amber-950"
                                                    >
                                                        {mr.serviceName || "Unnamed Missing Item"} (Qty: {mr.quantity})
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Multi-section quick focus pills when 2+ sections are active */}
                            {activeSectionCount > 1 && (
                                <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
                                    <button
                                        type="button"
                                        onClick={() => setSectionFocus("all")}
                                        className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                            sectionFocus === "all"
                                                ? "bg-foreground text-background border-foreground"
                                                : "bg-card text-muted-foreground border-border hover:text-foreground"
                                        }`}
                                    >
                                        Show All Active ({activeSectionCount})
                                    </button>
                                    {showImported && (
                                        <button
                                            type="button"
                                            onClick={() => setSectionFocus("imported")}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                                sectionFocus === "imported"
                                                    ? "bg-blue-600 text-white border-blue-600"
                                                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                                            }`}
                                        >
                                            Imported Supply ({importedItems.length})
                                        </button>
                                    )}
                                    {showLocal && (
                                        <button
                                            type="button"
                                            onClick={() => setSectionFocus("local")}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                                sectionFocus === "local"
                                                    ? "bg-emerald-600 text-white border-emerald-600"
                                                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                                            }`}
                                        >
                                            Local Supply ({localItems.length})
                                        </button>
                                    )}
                                    {showImportedServices && (
                                        <button
                                            type="button"
                                            onClick={() => setSectionFocus("importedService")}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                                sectionFocus === "importedService"
                                                    ? "bg-purple-600 text-white border-purple-600"
                                                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                                            }`}
                                        >
                                            Imported Services ({importedServiceItems.length})
                                        </button>
                                    )}
                                    {showLocalServices && (
                                        <button
                                            type="button"
                                            onClick={() => setSectionFocus("localService")}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                                sectionFocus === "localService"
                                                    ? "bg-amber-600 text-white border-amber-600"
                                                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                                            }`}
                                        >
                                            Local Services ({localServiceItems.length})
                                        </button>
                                    )}
                                </div>
                            )}

                            {activeSectionCount === 0 && (
                                <div className="bg-card border border-dashed border-border rounded-lg p-10 text-center space-y-3">
                                    <PackageCheck className="w-8 h-8 text-muted-foreground mx-auto" />
                                    <div>
                                        <h3 className="text-sm font-bold text-foreground">
                                            No Quotation Sections Enabled Yet
                                        </h3>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            Enable Imported Supply, Local Supply, or Services above to start adding items.
                                        </p>
                                    </div>
                                    <div className="flex justify-center gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => setShowImported(true)}
                                            className="px-3 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold"
                                        >
                                            + Enable Imported Supply
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowLocal(true)}
                                            className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-foreground text-xs font-semibold"
                                        >
                                            + Enable Local Supply
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* ── IMPORTED SECTION ── */}
                            {showImported &&
                                (sectionFocus === "all" || sectionFocus === "imported") && (
                                    <div className="bg-card border border-border rounded-lg p-4 shadow-xs relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-blue-500" />
                                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3 pl-2">
                                            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                                                Imported Items Supply
                                                <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-muted text-muted-foreground">
                                                    {importedItems.length} rows
                                                </span>
                                            </h3>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleOpenProductModal({
                                                            list: "imported",
                                                            index: -1,
                                                        })
                                                    }
                                                    className="text-xs font-semibold bg-[#1E3A8A] hover:bg-[#1E40AF] text-white px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
                                                >
                                                    <Sparkles className="w-3.5 h-3.5" />
                                                    + Quick Add Product
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddCustomRow("Imported")}
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Insert at #
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleAddImported}
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Blank Row
                                                </button>
                                            </div>
                                        </div>

                                        {/* Config bar */}
                                        <div className="flex flex-wrap items-center gap-3 mb-3 text-xs bg-muted/50 dark:bg-secondary/40 border border-border p-2.5 rounded-lg ml-2">
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Cost Factor %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.costFactorPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            costFactorPct: Number(e.target.value),
                                                        })
                                                    }
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Import %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.importationPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            importationPct: Number(e.target.value),
                                                        })
                                                    }
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Transport %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.transportationPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            transportationPct: Number(
                                                                e.target.value
                                                            ),
                                                        })
                                                    }
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Profit %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.profitPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            profitPct: Number(e.target.value),
                                                        })
                                                    }
                                                />
                                            </div>
                                        </div>

                                        <div className="ml-2">
                                            {renderSectionQuickFilter(
                                                "imported",
                                                importedItems.length,
                                                filteredImportedRows.length
                                            )}
                                        </div>

                                        {/* Desktop table */}
                                        <div className="hidden md:block overflow-x-auto ml-2 border border-border rounded-lg">
                                            <table className="w-full text-sm min-w-[840px]">
                                                <thead className="text-[11px] font-semibold text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                                    <tr>
                                                        <th className="w-9 text-center py-2.5">#</th>
                                                        <th className="text-left py-2.5 pr-2 min-w-[220px]">
                                                            Product
                                                        </th>
                                                        <th className="w-[86px] text-center">Ref #</th>
                                                        <th className="text-left py-2.5 px-1 min-w-[140px]">
                                                            Remarks
                                                        </th>
                                                        <th className="w-[105px] text-center">Unit</th>
                                                        <th className="w-16 text-center">Qty</th>
                                                        <th className="w-24 text-right">Foreign / List Cost</th>
                                                        <th className="w-36 text-right pr-2">
                                                            Final ({activeCurrency})
                                                        </th>
                                                        <th className="w-28 text-right pr-2">Total</th>
                                                        <th className="w-10"></th>
                                                    </tr>
                                                </thead>
                                                <tbody
                                                    data-section="imported"
                                                    className="divide-y divide-border/60"
                                                >
                                                    {filteredImportedRows.map(({ item, idx }) => {
                                                        const bd = parseCalcBreakdown(
                                                            item.calcBreakdown
                                                        );
                                                        const isMissingItem =
                                                            isMissingCatalogDraftItem(item);
                                                        return (
                                                            <tr
                                                                key={item.id}
                                                                className={
                                                                    isMissingItem
                                                                        ? "bg-amber-50/70 hover:bg-amber-100/50 transition-colors"
                                                                        : "hover:bg-muted/20 transition-colors"
                                                                }
                                                            >
                                                                <td className="text-center text-xs font-mono text-muted-foreground">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="py-2 pr-2">
                                                                    {isMissingItem && (
                                                                        <div className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-950">
                                                                            <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                                                            <span>
                                                                                Not in Database — Click 🔍 or Enter Price
                                                                            </span>
                                                                        </div>
                                                                    )}
                                                                    <div className="flex items-center w-full gap-1.5">
                                                                        <AutoResizeTextarea
                                                                            rows={2}
                                                                            data-row-index={idx}
                                                                            className={
                                                                                inputCls +
                                                                                " !py-1.5 flex-1 min-w-0 text-sm resize-y" +
                                                                                (isMissingItem
                                                                                    ? " !border-amber-400 !bg-amber-50 !font-bold !text-amber-950 ring-2 ring-amber-300/40"
                                                                                    : "")
                                                                            }
                                                                            placeholder={
                                                                                isMissingItem
                                                                                    ? "⚠ Item not in database — enter name or pick product..."
                                                                                    : "Custom product name..."
                                                                            }
                                                                            value={
                                                                                item.serviceName !==
                                                                                undefined
                                                                                    ? item.serviceName
                                                                                    : item.product
                                                                                    ? `${
                                                                                          item.product
                                                                                              .name
                                                                                      } ${
                                                                                          item.product
                                                                                              .itemCode
                                                                                              ? `(${item.product.itemCode})`
                                                                                              : ""
                                                                                      }`
                                                                                    : ""
                                                                            }
                                                                            onChange={(e) =>
                                                                                handleSupplyNameChange(
                                                                                    "imported",
                                                                                    idx,
                                                                                    e.target.value
                                                                                )
                                                                            }
                                                                            onKeyDown={(e) =>
                                                                                handleProductRowKeyDown(
                                                                                    e,
                                                                                    "imported",
                                                                                    idx,
                                                                                    handleAddImported
                                                                                )
                                                                            }
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                handleOpenProductModal(
                                                                                    {
                                                                                        list: "imported",
                                                                                        index: idx,
                                                                                    }
                                                                                )
                                                                            }
                                                                            className="p-1.5 bg-secondary border border-border rounded-lg hover:border-[#1E3A8A] hover:text-[#1E3A8A] shrink-0 flex items-center justify-center transition-colors"
                                                                            title="Browse Catalog"
                                                                        >
                                                                            <Search className="h-4 w-4" />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="text"
                                                                        placeholder="Ref #"
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1 !text-xs text-center"
                                                                        }
                                                                        value={
                                                                            item.referenceNumber || ""
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                referenceNumber:
                                                                                    e.target.value,
                                                                            };
                                                                            setImportedItems(newArr);
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <AutoResizeTextarea
                                                                        rows={2}
                                                                        placeholder="Remarks..."
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 w-full min-w-0 text-sm resize-y"
                                                                        }
                                                                        value={item.remarks || ""}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                remarks:
                                                                                    e.target.value,
                                                                            };
                                                                            setImportedItems(newArr);
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1 py-1.5">
                                                                    <div className="flex flex-col gap-1">
                                                                        <select
                                                                            className={
                                                                                selectCls +
                                                                                " !py-1 !text-xs"
                                                                            }
                                                                            value={item.unit || ""}
                                                                            onChange={(e) => {
                                                                                const newArr = [
                                                                                    ...importedItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unit: e.target
                                                                                        .value,
                                                                                    customUnit:
                                                                                        e.target
                                                                                            .value ===
                                                                                        "Custom"
                                                                                            ? newArr[
                                                                                                  idx
                                                                                              ]
                                                                                                  .customUnit
                                                                                            : "",
                                                                                };
                                                                                setImportedItems(
                                                                                    newArr
                                                                                );
                                                                            }}
                                                                        >
                                                                            <option value="">
                                                                                Unit...
                                                                            </option>
                                                                            {UNIT_OPTIONS.map((u) => (
                                                                                <option
                                                                                    key={u}
                                                                                    value={u}
                                                                                >
                                                                                    {u}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                        {item.unit === "Custom" && (
                                                                            <input
                                                                                type="text"
                                                                                placeholder="Custom..."
                                                                                className={
                                                                                    inputCls +
                                                                                    " !py-1 !text-xs"
                                                                                }
                                                                                value={
                                                                                    item.customUnit ||
                                                                                    ""
                                                                                }
                                                                                onChange={(e) => {
                                                                                    const newArr = [
                                                                                        ...importedItems,
                                                                                    ];
                                                                                    newArr[idx] = {
                                                                                        ...newArr[
                                                                                            idx
                                                                                        ],
                                                                                        customUnit:
                                                                                            e.target
                                                                                                .value,
                                                                                    };
                                                                                    setImportedItems(
                                                                                        newArr
                                                                                    );
                                                                                }}
                                                                            />
                                                                        )}
                                                                        <input
                                                                            type="number"
                                                                            step="any"
                                                                            min="0"
                                                                            placeholder="Unit Qty"
                                                                            className={
                                                                                inputCls +
                                                                                " !py-1 !text-xs"
                                                                            }
                                                                            value={
                                                                                item.unitQty || ""
                                                                            }
                                                                            onChange={(e) => {
                                                                                const newArr = [
                                                                                    ...importedItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unitQty: Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                                };
                                                                                setImportedItems(
                                                                                    newArr
                                                                                );
                                                                            }}
                                                                        />
                                                                    </div>
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-center tabular-nums"
                                                                        }
                                                                        min="1"
                                                                        value={item.quantity}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                quantity: Number(
                                                                                    e.target.value
                                                                                ),
                                                                                lineTotal:
                                                                                    Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ) *
                                                                                    newArr[idx]
                                                                                        .unitPrice,
                                                                            };
                                                                            setImportedItems(newArr);
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        step="any"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-right tabular-nums"
                                                                        }
                                                                        min="0"
                                                                        value={
                                                                            item.originalPrice || 0
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                originalPrice:
                                                                                    Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                                isManualFinalPrice:
                                                                                    false,
                                                                            };
                                                                            setImportedItems(
                                                                                newArr.map((x) =>
                                                                                    calculateImportedItem(
                                                                                        x,
                                                                                        formData
                                                                                    )
                                                                                )
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="text-right font-medium text-foreground pr-2">
                                                                    <div className="flex items-center justify-end gap-1">
                                                                        {item.isManualFinalPrice && (
                                                                            <button
                                                                                type="button"
                                                                                title="Reset manual override to formula price"
                                                                                onClick={() => {
                                                                                    const newArr = [
                                                                                        ...importedItems,
                                                                                    ];
                                                                                    newArr[idx] =
                                                                                        calculateImportedItem(
                                                                                            {
                                                                                                ...newArr[
                                                                                                    idx
                                                                                                ],
                                                                                                isManualFinalPrice:
                                                                                                    false,
                                                                                                finalPriceOverride:
                                                                                                    undefined,
                                                                                            },
                                                                                            formData
                                                                                        );
                                                                                    setImportedItems(
                                                                                        newArr
                                                                                    );
                                                                                }}
                                                                                className="p-1 rounded text-amber-500 hover:bg-amber-500/10"
                                                                            >
                                                                                <RotateCcw className="h-3.5 w-3.5" />
                                                                            </button>
                                                                        )}
                                                                        {bd && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setModalBreakdown(
                                                                                        bd
                                                                                    )
                                                                                }
                                                                                className="p-1 rounded-lg hover:bg-blue-500/10 transition-colors"
                                                                                title="View calculation breakdown"
                                                                            >
                                                                                <Calculator className="h-4 w-4 text-blue-500" />
                                                                            </button>
                                                                        )}
                                                                        <input
                                                                            type="number"
                                                                            step="any"
                                                                            className={
                                                                                inputCls +
                                                                                " !px-2 !py-1.5 text-right w-24 tabular-nums"
                                                                            }
                                                                            min="0"
                                                                            value={
                                                                                item.unitPrice || 0
                                                                            }
                                                                            onChange={(e) => {
                                                                                const val = Number(
                                                                                    e.target.value
                                                                                );
                                                                                const newArr = [
                                                                                    ...importedItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unitPrice: val,
                                                                                    finalPriceOverride:
                                                                                        val,
                                                                                    lineTotal:
                                                                                        val *
                                                                                        newArr[idx]
                                                                                            .quantity,
                                                                                    isManualFinalPrice:
                                                                                        true,
                                                                                };
                                                                                setImportedItems(
                                                                                    newArr
                                                                                );
                                                                            }}
                                                                        />
                                                                    </div>
                                                                </td>
                                                                <td className="text-right font-bold text-foreground pr-2 tabular-nums">
                                                                    {item.lineTotal > 0
                                                                        ? item.lineTotal.toLocaleString(
                                                                              undefined,
                                                                              {
                                                                                  maximumFractionDigits: 2,
                                                                              }
                                                                          )
                                                                        : "—"}
                                                                </td>
                                                                <td className="text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleRemoveImported(
                                                                                idx
                                                                            )
                                                                        }
                                                                        className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                                        title="Remove row"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Mobile cards */}
                                        <div className="md:hidden space-y-3 ml-2">
                                            {filteredImportedRows.map(({ item, idx }) =>
                                                renderImportedCard(item, idx)
                                            )}
                                        </div>

                                        {importedItems.length > 0 && (
                                            <div className="mt-3 ml-2 flex justify-end items-center gap-2 text-sm font-bold text-foreground pt-2">
                                                <span className="text-muted-foreground font-medium">
                                                    Section Total:
                                                </span>
                                                <span className="tabular-nums">
                                                    {totals.importedTotal.toLocaleString(
                                                        undefined,
                                                        { maximumFractionDigits: 2 }
                                                    )}{" "}
                                                    {activeCurrency}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                            {/* ── LOCAL SECTION ── */}
                            {showLocal &&
                                (sectionFocus === "all" || sectionFocus === "local") && (
                                    <div className="bg-card border border-border rounded-lg p-4 shadow-xs relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500" />
                                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3 pl-2">
                                            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                                                Local Items Supply
                                                <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-muted text-muted-foreground">
                                                    {localItems.length} rows
                                                </span>
                                            </h3>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleOpenProductModal({
                                                            list: "local",
                                                            index: -1,
                                                        })
                                                    }
                                                    className="text-xs font-semibold bg-[#1E3A8A] hover:bg-[#1E40AF] text-white px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
                                                >
                                                    <Sparkles className="w-3.5 h-3.5" />
                                                    + Quick Add Product
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddCustomRow("Local")}
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Insert at #
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleAddLocal}
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Blank Row
                                                </button>
                                            </div>
                                        </div>

                                        {/* Config bar for Local */}
                                        <div className="flex flex-wrap items-center gap-3 mb-3 text-xs bg-muted/50 dark:bg-secondary/40 border border-border p-2.5 rounded-lg ml-2">
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Transport %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.localTransportationPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            localTransportationPct: Number(
                                                                e.target.value
                                                            ),
                                                        })
                                                    }
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                Profit %:
                                                <input
                                                    type="number"
                                                    step="any"
                                                    className={tinyInputCls}
                                                    value={formData.localProfitPct}
                                                    onChange={(e) =>
                                                        setFormData({
                                                            ...formData,
                                                            localProfitPct: Number(e.target.value),
                                                        })
                                                    }
                                                />
                                            </div>
                                        </div>

                                        <div className="ml-2">
                                            {renderSectionQuickFilter(
                                                "local",
                                                localItems.length,
                                                filteredLocalRows.length
                                            )}
                                        </div>

                                        {/* Desktop table */}
                                        <div className="hidden md:block overflow-x-auto ml-2 border border-border rounded-lg">
                                            <table className="w-full text-sm min-w-[840px]">
                                                <thead className="text-[11px] font-semibold text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                                    <tr>
                                                        <th className="w-9 text-center py-2.5">#</th>
                                                        <th className="text-left py-2.5 pr-2 min-w-[220px]">
                                                            Product
                                                        </th>
                                                        <th className="w-[86px] text-center">Ref #</th>
                                                        <th className="text-left py-2.5 px-1 min-w-[140px]">
                                                            Remarks
                                                        </th>
                                                        <th className="w-[105px] text-center">Unit</th>
                                                        <th className="w-16 text-center">Qty</th>
                                                        <th className="w-28 text-right">
                                                            Base ({activeCurrency})
                                                        </th>
                                                        <th className="w-36 text-right pr-2">
                                                            Final ({activeCurrency})
                                                        </th>
                                                        <th className="w-28 text-right pr-2">Total</th>
                                                        <th className="w-10"></th>
                                                    </tr>
                                                </thead>
                                                <tbody
                                                    data-section="local"
                                                    className="divide-y divide-border/60"
                                                >
                                                    {filteredLocalRows.map(({ item, idx }) => {
                                                        const bd = parseCalcBreakdown(
                                                            item.calcBreakdown
                                                        );
                                                        const isMissingItem =
                                                            isMissingCatalogDraftItem(item);
                                                        return (
                                                            <tr
                                                                key={item.id}
                                                                className={
                                                                    isMissingItem
                                                                        ? "bg-amber-50/70 hover:bg-amber-100/50 transition-colors"
                                                                        : "hover:bg-muted/20 transition-colors"
                                                                }
                                                            >
                                                                <td className="text-center text-xs font-mono text-muted-foreground">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="py-2 pr-2">
                                                                    {isMissingItem && (
                                                                        <div className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-950">
                                                                            <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                                                            <span>
                                                                                Not in Database — Click 🔍 or Enter Price
                                                                            </span>
                                                                        </div>
                                                                    )}
                                                                    <div className="flex items-center w-full gap-1.5">
                                                                        <AutoResizeTextarea
                                                                            rows={2}
                                                                            data-row-index={idx}
                                                                            className={
                                                                                inputCls +
                                                                                " !py-1.5 flex-1 min-w-0 text-sm resize-y" +
                                                                                (isMissingItem
                                                                                    ? " !border-amber-400 !bg-amber-50 !font-bold !text-amber-950 ring-2 ring-amber-300/40"
                                                                                    : "")
                                                                            }
                                                                            placeholder={
                                                                                isMissingItem
                                                                                    ? "⚠ Item not in database — enter name or pick product..."
                                                                                    : "Custom product name..."
                                                                            }
                                                                            value={
                                                                                item.serviceName !==
                                                                                undefined
                                                                                    ? item.serviceName
                                                                                    : item.product
                                                                                    ? `${
                                                                                          item.product
                                                                                              .name
                                                                                      } ${
                                                                                          item.product
                                                                                              .itemCode
                                                                                              ? `(${item.product.itemCode})`
                                                                                              : ""
                                                                                      }`
                                                                                    : ""
                                                                            }
                                                                            onChange={(e) =>
                                                                                handleSupplyNameChange(
                                                                                    "local",
                                                                                    idx,
                                                                                    e.target.value
                                                                                )
                                                                            }
                                                                            onKeyDown={(e) =>
                                                                                handleProductRowKeyDown(
                                                                                    e,
                                                                                    "local",
                                                                                    idx,
                                                                                    handleAddLocal
                                                                                )
                                                                            }
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                handleOpenProductModal(
                                                                                    {
                                                                                        list: "local",
                                                                                        index: idx,
                                                                                    }
                                                                                )
                                                                            }
                                                                            className="p-1.5 bg-secondary border border-border rounded-lg hover:border-[#1E3A8A] hover:text-[#1E3A8A] shrink-0 flex items-center justify-center transition-colors"
                                                                            title="Browse Catalog"
                                                                        >
                                                                            <Search className="h-4 w-4" />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="text"
                                                                        placeholder="Ref #"
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1 !text-xs text-center"
                                                                        }
                                                                        value={
                                                                            item.referenceNumber || ""
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                referenceNumber:
                                                                                    e.target.value,
                                                                            };
                                                                            setLocalItems(newArr);
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <AutoResizeTextarea
                                                                        rows={2}
                                                                        placeholder="Remarks..."
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 w-full min-w-0 text-sm resize-y"
                                                                        }
                                                                        value={item.remarks || ""}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                remarks:
                                                                                    e.target.value,
                                                                            };
                                                                            setLocalItems(newArr);
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1 py-1.5">
                                                                    <div className="flex flex-col gap-1">
                                                                        <select
                                                                            className={
                                                                                selectCls +
                                                                                " !py-1 !text-xs"
                                                                            }
                                                                            value={item.unit || ""}
                                                                            onChange={(e) => {
                                                                                const newArr = [
                                                                                    ...localItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unit: e.target
                                                                                        .value,
                                                                                    customUnit:
                                                                                        e.target
                                                                                            .value ===
                                                                                        "Custom"
                                                                                            ? newArr[
                                                                                                  idx
                                                                                              ]
                                                                                                  .customUnit
                                                                                            : "",
                                                                                };
                                                                                setLocalItems(newArr);
                                                                            }}
                                                                        >
                                                                            <option value="">
                                                                                Unit...
                                                                            </option>
                                                                            {UNIT_OPTIONS.map((u) => (
                                                                                <option
                                                                                    key={u}
                                                                                    value={u}
                                                                                >
                                                                                    {u}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                        {item.unit === "Custom" && (
                                                                            <input
                                                                                type="text"
                                                                                placeholder="Custom..."
                                                                                className={
                                                                                    inputCls +
                                                                                    " !py-1 !text-xs"
                                                                                }
                                                                                value={
                                                                                    item.customUnit ||
                                                                                    ""
                                                                                }
                                                                                onChange={(e) => {
                                                                                    const newArr = [
                                                                                        ...localItems,
                                                                                    ];
                                                                                    newArr[idx] = {
                                                                                        ...newArr[
                                                                                            idx
                                                                                        ],
                                                                                        customUnit:
                                                                                            e.target
                                                                                                .value,
                                                                                    };
                                                                                    setLocalItems(
                                                                                        newArr
                                                                                    );
                                                                                }}
                                                                            />
                                                                        )}
                                                                        <input
                                                                            type="number"
                                                                            step="any"
                                                                            min="0"
                                                                            placeholder="Unit Qty"
                                                                            className={
                                                                                inputCls +
                                                                                " !py-1 !text-xs"
                                                                            }
                                                                            value={
                                                                                item.unitQty || ""
                                                                            }
                                                                            onChange={(e) => {
                                                                                const newArr = [
                                                                                    ...localItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unitQty: Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                                };
                                                                                setLocalItems(newArr);
                                                                            }}
                                                                        />
                                                                    </div>
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-center tabular-nums"
                                                                        }
                                                                        min="1"
                                                                        value={item.quantity}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                quantity: Number(
                                                                                    e.target.value
                                                                                ),
                                                                            };
                                                                            setLocalItems(
                                                                                newArr.map((x) =>
                                                                                    calculateLocalItem(
                                                                                        x,
                                                                                        formData
                                                                                    )
                                                                                )
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        step="any"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-right tabular-nums"
                                                                        }
                                                                        min="0"
                                                                        value={
                                                                            item.originalPrice || 0
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                originalPrice:
                                                                                    Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                                isManualFinalPrice:
                                                                                    false,
                                                                            };
                                                                            setLocalItems(
                                                                                newArr.map((x) =>
                                                                                    calculateLocalItem(
                                                                                        x,
                                                                                        formData
                                                                                    )
                                                                                )
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="text-right font-medium text-foreground pr-2">
                                                                    <div className="flex items-center justify-end gap-1">
                                                                        {item.isManualFinalPrice && (
                                                                            <button
                                                                                type="button"
                                                                                title="Reset manual override to formula price"
                                                                                onClick={() => {
                                                                                    const newArr = [
                                                                                        ...localItems,
                                                                                    ];
                                                                                    newArr[idx] =
                                                                                        calculateLocalItem(
                                                                                            {
                                                                                                ...newArr[
                                                                                                    idx
                                                                                                ],
                                                                                                isManualFinalPrice:
                                                                                                    false,
                                                                                                finalPriceOverride:
                                                                                                    undefined,
                                                                                            },
                                                                                            formData
                                                                                        );
                                                                                    setLocalItems(
                                                                                        newArr
                                                                                    );
                                                                                }}
                                                                                className="p-1 rounded text-amber-500 hover:bg-amber-500/10"
                                                                            >
                                                                                <RotateCcw className="h-3.5 w-3.5" />
                                                                            </button>
                                                                        )}
                                                                        {bd && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setModalBreakdown(
                                                                                        bd
                                                                                    )
                                                                                }
                                                                                className="p-1 rounded-lg hover:bg-emerald-500/10 transition-colors"
                                                                                title="View calculation breakdown"
                                                                            >
                                                                                <Calculator className="w-4 h-4 text-emerald-500" />
                                                                            </button>
                                                                        )}
                                                                        <input
                                                                            type="number"
                                                                            step="any"
                                                                            min="0"
                                                                            className={
                                                                                inputCls +
                                                                                " !px-2 !py-1.5 text-right w-24 tabular-nums"
                                                                            }
                                                                            value={
                                                                                item.unitPrice || 0
                                                                            }
                                                                            onChange={(e) => {
                                                                                const val = Number(
                                                                                    e.target.value
                                                                                );
                                                                                const newArr = [
                                                                                    ...localItems,
                                                                                ];
                                                                                newArr[idx] = {
                                                                                    ...newArr[idx],
                                                                                    unitPrice: val,
                                                                                    finalPriceOverride:
                                                                                        val,
                                                                                    lineTotal:
                                                                                        val *
                                                                                        newArr[idx]
                                                                                            .quantity,
                                                                                    isManualFinalPrice:
                                                                                        true,
                                                                                };
                                                                                setLocalItems(newArr);
                                                                            }}
                                                                        />
                                                                    </div>
                                                                </td>
                                                                <td className="text-right font-bold text-foreground pr-2 tabular-nums">
                                                                    {item.lineTotal > 0
                                                                        ? item.lineTotal.toLocaleString(
                                                                              undefined,
                                                                              {
                                                                                  maximumFractionDigits: 2,
                                                                              }
                                                                          )
                                                                        : "—"}
                                                                </td>
                                                                <td className="text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleRemoveLocal(idx)
                                                                        }
                                                                        className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                                        title="Remove row"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Mobile cards */}
                                        <div className="md:hidden space-y-3 ml-2">
                                            {filteredLocalRows.map(({ item, idx }) =>
                                                renderLocalCard(item, idx)
                                            )}
                                        </div>

                                        {localItems.length > 0 && (
                                            <div className="mt-3 ml-2 flex justify-end items-center gap-2 text-sm font-bold text-foreground pt-2">
                                                <span className="text-muted-foreground font-medium">
                                                    Section Total:
                                                </span>
                                                <span className="tabular-nums">
                                                    {totals.localTotal.toLocaleString(undefined, {
                                                        maximumFractionDigits: 2,
                                                    })}{" "}
                                                    {activeCurrency}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                            {/* ── IMPORTED SERVICES SECTION ── */}
                            {showImportedServices &&
                                (sectionFocus === "all" ||
                                    sectionFocus === "importedService") && (
                                    <div className="bg-card border border-border rounded-lg p-4 shadow-xs relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-purple-500" />
                                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3 pl-2">
                                            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                                                Imported Items Services
                                                <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-muted text-muted-foreground">
                                                    {importedServiceItems.length} rows
                                                </span>
                                            </h3>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleAddCustomRow("ImportedService")
                                                    }
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Insert at #
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleAddImportedService}
                                                    className="text-xs font-semibold bg-[#1E3A8A] hover:bg-[#1E40AF] text-white px-3 py-1.5 rounded-lg flex items-center transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Add Service Row
                                                </button>
                                            </div>
                                        </div>

                                        <div className="ml-2">
                                            {renderSectionQuickFilter(
                                                "importedService",
                                                importedServiceItems.length,
                                                filteredImportedServiceRows.length
                                            )}
                                        </div>

                                        <div className="hidden md:block overflow-x-auto ml-2 border border-border rounded-lg">
                                            <table className="w-full text-sm min-w-[780px]">
                                                <thead className="text-[11px] font-semibold text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                                    <tr>
                                                        <th className="w-9 text-center py-2.5">#</th>
                                                        <th className="text-left py-2.5 pr-2 min-w-[220px]">
                                                            Service Name
                                                        </th>
                                                        <th className="w-[86px] text-center">Ref #</th>
                                                        <th className="text-left py-2.5 px-1 min-w-[150px]">
                                                            Remarks
                                                        </th>
                                                        <th className="w-16 text-center">Qty</th>
                                                        <th className="w-28 text-right pr-2">
                                                            Price ({activeCurrency})
                                                        </th>
                                                        <th className="w-28 text-right pr-2">Total</th>
                                                        <th className="w-10"></th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-border/60">
                                                    {filteredImportedServiceRows.map(
                                                        ({ item, idx }) => (
                                                            <tr
                                                                key={item.id}
                                                                className="hover:bg-muted/20 transition-colors"
                                                            >
                                                                <td className="text-center text-xs font-mono text-muted-foreground">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="py-2 pr-2">
                                                                    {renderServiceNameDisplay(
                                                                        item,
                                                                        idx,
                                                                        "importedService"
                                                                    )}
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="text"
                                                                        placeholder="Ref #"
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 !text-xs text-center"
                                                                        }
                                                                        value={
                                                                            item.referenceNumber || ""
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedServiceItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                referenceNumber:
                                                                                    e.target.value,
                                                                            };
                                                                            setImportedServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <AutoResizeTextarea
                                                                        rows={2}
                                                                        placeholder="Remarks..."
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 w-full min-w-0 text-sm resize-y"
                                                                        }
                                                                        value={item.remarks || ""}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedServiceItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                remarks:
                                                                                    e.target.value,
                                                                            };
                                                                            setImportedServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-center tabular-nums"
                                                                        }
                                                                        min="1"
                                                                        value={item.quantity}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedServiceItems,
                                                                            ];
                                                                            newArr[idx] =
                                                                                calculateServiceItem(
                                                                                    newArr[idx],
                                                                                    {
                                                                                        quantity:
                                                                                            Number(
                                                                                                e
                                                                                                    .target
                                                                                                    .value
                                                                                            ),
                                                                                    }
                                                                                );
                                                                            setImportedServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="pl-1 pr-2">
                                                                    <input
                                                                        type="number"
                                                                        step="any"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-right tabular-nums"
                                                                        }
                                                                        min="0"
                                                                        value={
                                                                            item.servicePrice || 0
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...importedServiceItems,
                                                                            ];
                                                                            newArr[idx] =
                                                                                calculateServiceItem(
                                                                                    newArr[idx],
                                                                                    {
                                                                                        servicePrice:
                                                                                            Number(
                                                                                                e
                                                                                                    .target
                                                                                                    .value
                                                                                            ),
                                                                                    }
                                                                                );
                                                                            setImportedServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="text-right font-bold text-foreground pr-2 tabular-nums">
                                                                    {item.lineTotal > 0
                                                                        ? item.lineTotal.toLocaleString(
                                                                              undefined,
                                                                              {
                                                                                  maximumFractionDigits: 2,
                                                                              }
                                                                          )
                                                                        : "—"}
                                                                </td>
                                                                <td className="text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleRemoveImportedService(
                                                                                item.id,
                                                                                item.linkedId
                                                                            )
                                                                        }
                                                                        className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        )
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Mobile cards for services */}
                                        <div className="md:hidden space-y-3 ml-2">
                                            {filteredImportedServiceRows.map(({ item, idx }) => (
                                                <div
                                                    key={item.id}
                                                    className="bg-background border border-border rounded-lg p-3.5 space-y-3"
                                                >
                                                    {renderServiceNameDisplay(
                                                        item,
                                                        idx,
                                                        "importedService"
                                                    )}
                                                    <div className="grid grid-cols-2 gap-2.5">
                                                        <div className="col-span-2">
                                                            <label className="text-xs text-muted-foreground">
                                                                Ref # (Optional)
                                                            </label>
                                                            <input
                                                                type="text"
                                                                placeholder="e.g. ITEM-01"
                                                                className={
                                                                    inputCls +
                                                                    " !py-1 !text-xs mt-1"
                                                                }
                                                                value={item.referenceNumber || ""}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...importedServiceItems,
                                                                    ];
                                                                    newArr[idx] = {
                                                                        ...newArr[idx],
                                                                        referenceNumber:
                                                                            e.target.value,
                                                                    };
                                                                    setImportedServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="col-span-2">
                                                            <label className="text-xs text-muted-foreground">
                                                                Remarks
                                                            </label>
                                                            <AutoResizeTextarea
                                                                rows={2}
                                                                placeholder="Remarks..."
                                                                className={
                                                                    inputCls +
                                                                    " !py-1 !text-xs mt-1"
                                                                }
                                                                value={item.remarks || ""}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...importedServiceItems,
                                                                    ];
                                                                    newArr[idx] = {
                                                                        ...newArr[idx],
                                                                        remarks: e.target.value,
                                                                    };
                                                                    setImportedServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2.5">
                                                        <div>
                                                            <label className="text-xs text-muted-foreground">
                                                                Qty
                                                            </label>
                                                            <input
                                                                type="number"
                                                                className={inputCls + " !py-1.5 mt-1"}
                                                                min="1"
                                                                value={item.quantity}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...importedServiceItems,
                                                                    ];
                                                                    newArr[idx] =
                                                                        calculateServiceItem(
                                                                            newArr[idx],
                                                                            {
                                                                                quantity: Number(
                                                                                    e.target.value
                                                                                ),
                                                                            }
                                                                        );
                                                                    setImportedServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="text-xs text-muted-foreground">
                                                                Price ({activeCurrency})
                                                            </label>
                                                            <input
                                                                type="number"
                                                                step="any"
                                                                className={inputCls + " !py-1.5 mt-1"}
                                                                min="0"
                                                                value={item.servicePrice || 0}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...importedServiceItems,
                                                                    ];
                                                                    newArr[idx] =
                                                                        calculateServiceItem(
                                                                            newArr[idx],
                                                                            {
                                                                                servicePrice:
                                                                                    Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                            }
                                                                        );
                                                                    setImportedServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center justify-between pt-1">
                                                        <span className="text-sm font-bold text-foreground tabular-nums">
                                                            {item.lineTotal > 0
                                                                ? item.lineTotal.toLocaleString(
                                                                      undefined,
                                                                      {
                                                                          maximumFractionDigits: 2,
                                                                      }
                                                                  )
                                                                : "—"}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleRemoveImportedService(
                                                                    item.id,
                                                                    item.linkedId
                                                                )
                                                            }
                                                            className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {importedServiceItems.length > 0 && (
                                            <div className="mt-3 ml-2 flex justify-end items-center gap-2 text-sm font-bold text-foreground pt-2">
                                                <span className="text-muted-foreground font-medium">
                                                    Section Total:
                                                </span>
                                                <span className="tabular-nums">
                                                    {totals.importedServicesTotal.toLocaleString(
                                                        undefined,
                                                        { maximumFractionDigits: 2 }
                                                    )}{" "}
                                                    {activeCurrency}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                            {/* ── LOCAL SERVICES SECTION ── */}
                            {showLocalServices &&
                                (sectionFocus === "all" || sectionFocus === "localService") && (
                                    <div className="bg-card border border-border rounded-lg p-4 shadow-xs relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-amber-500" />
                                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3 pl-2">
                                            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                                                Local Items Services
                                                <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-muted text-muted-foreground">
                                                    {localServiceItems.length} rows
                                                </span>
                                            </h3>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleAddCustomRow("LocalService")
                                                    }
                                                    className="text-xs font-semibold bg-secondary text-foreground border border-border px-2.5 py-1.5 rounded-lg flex items-center hover:bg-muted transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Insert at #
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleAddLocalService}
                                                    className="text-xs font-semibold bg-[#1E3A8A] hover:bg-[#1E40AF] text-white px-3 py-1.5 rounded-lg flex items-center transition-colors"
                                                >
                                                    <Plus className="w-3.5 h-3.5 mr-1" /> Add Service Row
                                                </button>
                                            </div>
                                        </div>

                                        <div className="ml-2">
                                            {renderSectionQuickFilter(
                                                "localService",
                                                localServiceItems.length,
                                                filteredLocalServiceRows.length
                                            )}
                                        </div>

                                        <div className="hidden md:block overflow-x-auto ml-2 border border-border rounded-lg">
                                            <table className="w-full text-sm min-w-[780px]">
                                                <thead className="text-[11px] font-semibold text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                                    <tr>
                                                        <th className="w-9 text-center py-2.5">#</th>
                                                        <th className="text-left py-2.5 pr-2 min-w-[220px]">
                                                            Service Name
                                                        </th>
                                                        <th className="w-[86px] text-center">Ref #</th>
                                                        <th className="text-left py-2.5 px-1 min-w-[150px]">
                                                            Remarks
                                                        </th>
                                                        <th className="w-16 text-center">Qty</th>
                                                        <th className="w-28 text-right pr-2">
                                                            Price ({activeCurrency})
                                                        </th>
                                                        <th className="w-28 text-right pr-2">Total</th>
                                                        <th className="w-10"></th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-border/60">
                                                    {filteredLocalServiceRows.map(
                                                        ({ item, idx }) => (
                                                            <tr
                                                                key={item.id}
                                                                className="hover:bg-muted/20 transition-colors"
                                                            >
                                                                <td className="text-center text-xs font-mono text-muted-foreground">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="py-2 pr-2">
                                                                    {renderServiceNameDisplay(
                                                                        item,
                                                                        idx,
                                                                        "localService"
                                                                    )}
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="text"
                                                                        placeholder="Ref #"
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 !text-xs text-center"
                                                                        }
                                                                        value={
                                                                            item.referenceNumber || ""
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localServiceItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                referenceNumber:
                                                                                    e.target.value,
                                                                            };
                                                                            setLocalServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <AutoResizeTextarea
                                                                        rows={2}
                                                                        placeholder="Remarks..."
                                                                        className={
                                                                            inputCls +
                                                                            " !py-1.5 w-full min-w-0 text-sm resize-y"
                                                                        }
                                                                        value={item.remarks || ""}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localServiceItems,
                                                                            ];
                                                                            newArr[idx] = {
                                                                                ...newArr[idx],
                                                                                remarks:
                                                                                    e.target.value,
                                                                            };
                                                                            setLocalServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="px-1">
                                                                    <input
                                                                        type="number"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-center tabular-nums"
                                                                        }
                                                                        min="1"
                                                                        value={item.quantity}
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localServiceItems,
                                                                            ];
                                                                            newArr[idx] =
                                                                                calculateServiceItem(
                                                                                    newArr[idx],
                                                                                    {
                                                                                        quantity:
                                                                                            Number(
                                                                                                e
                                                                                                    .target
                                                                                                    .value
                                                                                            ),
                                                                                    }
                                                                                );
                                                                            setLocalServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="pl-1 pr-2">
                                                                    <input
                                                                        type="number"
                                                                        step="any"
                                                                        className={
                                                                            inputCls +
                                                                            " !px-2 !py-1.5 text-right tabular-nums"
                                                                        }
                                                                        min="0"
                                                                        value={
                                                                            item.servicePrice || 0
                                                                        }
                                                                        onChange={(e) => {
                                                                            const newArr = [
                                                                                ...localServiceItems,
                                                                            ];
                                                                            newArr[idx] =
                                                                                calculateServiceItem(
                                                                                    newArr[idx],
                                                                                    {
                                                                                        servicePrice:
                                                                                            Number(
                                                                                                e
                                                                                                    .target
                                                                                                    .value
                                                                                            ),
                                                                                    }
                                                                                );
                                                                            setLocalServiceItems(
                                                                                newArr
                                                                            );
                                                                        }}
                                                                    />
                                                                </td>
                                                                <td className="text-right font-bold text-foreground pr-2 tabular-nums">
                                                                    {item.lineTotal > 0
                                                                        ? item.lineTotal.toLocaleString(
                                                                              undefined,
                                                                              {
                                                                                  maximumFractionDigits: 2,
                                                                              }
                                                                          )
                                                                        : "—"}
                                                                </td>
                                                                <td className="text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleRemoveLocalService(
                                                                                item.id,
                                                                                item.linkedId
                                                                            )
                                                                        }
                                                                        className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        )
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Mobile cards for services */}
                                        <div className="md:hidden space-y-3 ml-2">
                                            {filteredLocalServiceRows.map(({ item, idx }) => (
                                                <div
                                                    key={item.id}
                                                    className="bg-background border border-border rounded-lg p-3.5 space-y-3"
                                                >
                                                    {renderServiceNameDisplay(
                                                        item,
                                                        idx,
                                                        "localService"
                                                    )}
                                                    <div className="grid grid-cols-2 gap-2.5">
                                                        <div className="col-span-2">
                                                            <label className="text-xs text-muted-foreground">
                                                                Ref # (Optional)
                                                            </label>
                                                            <input
                                                                type="text"
                                                                placeholder="e.g. ITEM-01"
                                                                className={
                                                                    inputCls +
                                                                    " !py-1 !text-xs mt-1"
                                                                }
                                                                value={item.referenceNumber || ""}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...localServiceItems,
                                                                    ];
                                                                    newArr[idx] = {
                                                                        ...newArr[idx],
                                                                        referenceNumber:
                                                                            e.target.value,
                                                                    };
                                                                    setLocalServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="col-span-2">
                                                            <label className="text-xs text-muted-foreground">
                                                                Remarks
                                                            </label>
                                                            <AutoResizeTextarea
                                                                rows={2}
                                                                placeholder="Remarks..."
                                                                className={
                                                                    inputCls +
                                                                    " !py-1 !text-xs mt-1"
                                                                }
                                                                value={item.remarks || ""}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...localServiceItems,
                                                                    ];
                                                                    newArr[idx] = {
                                                                        ...newArr[idx],
                                                                        remarks: e.target.value,
                                                                    };
                                                                    setLocalServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2.5">
                                                        <div>
                                                            <label className="text-xs text-muted-foreground">
                                                                Qty
                                                            </label>
                                                            <input
                                                                type="number"
                                                                className={inputCls + " !py-1.5 mt-1"}
                                                                min="1"
                                                                value={item.quantity}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...localServiceItems,
                                                                    ];
                                                                    newArr[idx] =
                                                                        calculateServiceItem(
                                                                            newArr[idx],
                                                                            {
                                                                                quantity: Number(
                                                                                    e.target.value
                                                                                ),
                                                                            }
                                                                        );
                                                                    setLocalServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="text-xs text-muted-foreground">
                                                                Price ({activeCurrency})
                                                            </label>
                                                            <input
                                                                type="number"
                                                                step="any"
                                                                className={inputCls + " !py-1.5 mt-1"}
                                                                min="0"
                                                                value={item.servicePrice || 0}
                                                                onChange={(e) => {
                                                                    const newArr = [
                                                                        ...localServiceItems,
                                                                    ];
                                                                    newArr[idx] =
                                                                        calculateServiceItem(
                                                                            newArr[idx],
                                                                            {
                                                                                servicePrice:
                                                                                    Number(
                                                                                        e.target
                                                                                            .value
                                                                                    ),
                                                                            }
                                                                        );
                                                                    setLocalServiceItems(newArr);
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center justify-between pt-1">
                                                        <span className="text-sm font-bold text-foreground tabular-nums">
                                                            {item.lineTotal > 0
                                                                ? item.lineTotal.toLocaleString(
                                                                      undefined,
                                                                      {
                                                                          maximumFractionDigits: 2,
                                                                      }
                                                                  )
                                                                : "—"}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleRemoveLocalService(
                                                                    item.id,
                                                                    item.linkedId
                                                                )
                                                            }
                                                            className="p-1.5 rounded-lg hover:bg-[#dc2626]/10 text-[#dc2626] transition-colors"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {localServiceItems.length > 0 && (
                                            <div className="mt-3 ml-2 flex justify-end items-center gap-2 text-sm font-bold text-foreground pt-2">
                                                <span className="text-muted-foreground font-medium">
                                                    Section Total:
                                                </span>
                                                <span className="tabular-nums">
                                                    {totals.localServicesTotal.toLocaleString(
                                                        undefined,
                                                        { maximumFractionDigits: 2 }
                                                    )}{" "}
                                                    {activeCurrency}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                            {workspaceView === "items" && (
                                <div className="flex justify-between items-center pt-1">
                                    <button
                                        type="button"
                                        onClick={() => setWorkspaceView("setup")}
                                        className="px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-medium transition-colors"
                                    >
                                        ← Client &amp; Setup
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setWorkspaceView("taxes")}
                                        className="px-4 py-2 rounded-lg bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-sm font-semibold flex items-center gap-1.5 transition-colors"
                                    >
                                        Next: Taxes &amp; Terms
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── PANE 3: TAXES, TOTALS & TERMS ── */}
                    {showTaxesPane && (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                <div className="bg-card border border-border rounded-lg p-4 shadow-xs">
                                    <h3 className="text-base font-bold text-foreground mb-3">
                                        Taxes &amp; Adjustments
                                    </h3>
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground block mb-1">
                                                {countryProfile.primaryTaxName} (%)
                                            </label>
                                            <input
                                                type="number"
                                                step="any"
                                                className={inputCls}
                                                value={formData.gstPercentage}
                                                onChange={(e) =>
                                                    setFormData({
                                                        ...formData,
                                                        gstPercentage: Number(e.target.value),
                                                    })
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground block mb-1">
                                                Income Tax (%)
                                            </label>
                                            <input
                                                type="number"
                                                step="any"
                                                className={inputCls}
                                                value={formData.incomeTaxPercentage}
                                                onChange={(e) =>
                                                    setFormData({
                                                        ...formData,
                                                        incomeTaxPercentage: Number(e.target.value),
                                                    })
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground block mb-1">
                                                {countryProfile.secondaryTaxName}
                                            </label>
                                            <select
                                                className={selectCls}
                                                value={formData.provincialTaxType}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    const matched = countryProfile.secondaryTaxJurisdictions.find(
                                                        (j) => j.value === val
                                                    );
                                                    const pct =
                                                        val === ""
                                                            ? 0
                                                            : matched
                                                            ? matched.rate
                                                            : getProvincialTaxRate(
                                                                  val,
                                                                  formData.provincialTaxPercentage || 0
                                                              );
                                                    setFormData({
                                                        ...formData,
                                                        provincialTaxType: val,
                                                        provincialTaxPercentage: pct,
                                                    });
                                                }}
                                            >
                                                <option value="">None</option>
                                                {countryCode === "PK" ? (
                                                    <>
                                                        <option value="Punjab">Punjab (PRA)</option>
                                                        <option value="KPK">KPK (KPRA)</option>
                                                        <option value="Sindh">Sindh (SRB)</option>
                                                        <option value="Balochistan">
                                                            Balochistan (BRA)
                                                        </option>
                                                        <option value="ICT">ICT</option>
                                                        <option value="Custom">Custom</option>
                                                    </>
                                                ) : (
                                                    countryProfile.secondaryTaxJurisdictions.map((j) => (
                                                        <option key={j.value} value={j.value}>
                                                            {j.label}
                                                        </option>
                                                    ))
                                                )}
                                            </select>
                                            {formData.provincialTaxType !== "" && (
                                                <div className="mt-2 flex items-center gap-2">
                                                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                                                        Tax %
                                                    </span>
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        className={inputCls}
                                                        placeholder="%"
                                                        value={formData.provincialTaxPercentage}
                                                        onChange={(e) =>
                                                            setFormData({
                                                                ...formData,
                                                                provincialTaxPercentage: Number(
                                                                    e.target.value
                                                                ),
                                                            })
                                                        }
                                                    />
                                                </div>
                                            )}
                                        </div>
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground block mb-1">
                                                Global Discount (−)
                                            </label>
                                            <input
                                                type="number"
                                                step="any"
                                                className={inputCls + " !text-[#dc2626]"}
                                                value={formData.adjustment}
                                                onChange={(e) =>
                                                    setFormData({
                                                        ...formData,
                                                        adjustment: Number(e.target.value),
                                                    })
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground block mb-1">
                                                WHT (%)
                                                <span className="ml-1 text-[10px] font-normal text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded-lg">
                                                    UI only · not in PDF
                                                </span>
                                            </label>
                                            <input
                                                type="number"
                                                step="any"
                                                min="0"
                                                max="100"
                                                className={inputCls}
                                                value={whtPercentage}
                                                onChange={(e) =>
                                                    setWhtPercentage(Number(e.target.value))
                                                }
                                            />
                                        </div>
                                        <div className="flex items-center space-x-2 mt-4 col-span-2 md:col-span-3">
                                            <input
                                                type="checkbox"
                                                id="showStamp"
                                                checked={formData.showStamp || false}
                                                onChange={(e) =>
                                                    setFormData({
                                                        ...formData,
                                                        showStamp: e.target.checked,
                                                    })
                                                }
                                                className="w-4 h-4 accent-[#1E3A8A] border-border rounded"
                                            />
                                            <label
                                                htmlFor="showStamp"
                                                className="text-sm font-medium text-foreground cursor-pointer"
                                            >
                                                Show Stamp in PDF
                                            </label>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-card border border-border rounded-lg p-4 shadow-xs flex flex-col justify-center">
                                    <div className="space-y-2.5 text-sm">
                                        <div className="flex justify-between text-muted-foreground">
                                            <span>Sub Total</span>
                                            <span className="text-foreground font-semibold tabular-nums">
                                                {totals.subTotal.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}
                                            </span>
                                        </div>
                                        {formData.gstPercentage > 0 && (
                                            <div className="flex justify-between text-muted-foreground">
                                                <span>{countryProfile.primaryTaxName} ({formData.gstPercentage}%)</span>
                                                <span className="text-foreground tabular-nums">
                                                    +{" "}
                                                    {totals.gst.toLocaleString(undefined, {
                                                        maximumFractionDigits: 2,
                                                    })}
                                                </span>
                                            </div>
                                        )}
                                        {formData.incomeTaxPercentage > 0 && (
                                            <div className="flex justify-between text-muted-foreground">
                                                <span>
                                                    Income Tax ({formData.incomeTaxPercentage}%)
                                                </span>
                                                <span className="text-foreground tabular-nums">
                                                    +{" "}
                                                    {totals.income.toLocaleString(undefined, {
                                                        maximumFractionDigits: 2,
                                                    })}
                                                </span>
                                            </div>
                                        )}
                                        {(formData.provincialTaxPercentage || 0) > 0 && (
                                            <div className="flex justify-between text-muted-foreground">
                                                <span>
                                                    {formData.provincialTaxType || "Provincial Tax"}{" "}
                                                    ({formData.provincialTaxPercentage || 0}%)
                                                </span>
                                                <span className="text-foreground tabular-nums">
                                                    +{" "}
                                                    {totals.provincial.toLocaleString(undefined, {
                                                        maximumFractionDigits: 2,
                                                    })}
                                                </span>
                                            </div>
                                        )}
                                        {formData.adjustment > 0 && (
                                            <div className="flex justify-between text-[#dc2626]">
                                                <span>Global Discount</span>
                                                <span className="tabular-nums">
                                                    -{" "}
                                                    {formData.adjustment.toLocaleString(undefined, {
                                                        maximumFractionDigits: 2,
                                                    })}
                                                </span>
                                            </div>
                                        )}

                                        <div className="border-t border-border pt-3 flex justify-between items-end">
                                            <span className="text-base font-bold text-foreground">
                                                {whtPercentage > 0
                                                    ? "Sub Total (before WHT)"
                                                    : "Grand Total"}
                                            </span>
                                            <span className="text-xl md:text-2xl font-black text-[#1E3A8A] tabular-nums">
                                                {totals.grand.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}{" "}
                                                <span className="text-xs font-semibold text-muted-foreground">
                                                    {activeCurrency}
                                                </span>
                                            </span>
                                        </div>

                                        {whtPercentage > 0 && (
                                            <>
                                                <div className="flex justify-between items-center text-amber-600 dark:text-amber-400 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2">
                                                    <div>
                                                        <span className="text-sm font-semibold">
                                                            WHT ({whtPercentage}%)
                                                        </span>
                                                        <p className="text-[10px] text-muted-foreground">
                                                            Withholding Tax · UI only · not in PDF
                                                        </p>
                                                    </div>
                                                    <span className="text-sm font-bold tabular-nums">
                                                        +{" "}
                                                        {totals.wht.toLocaleString(undefined, {
                                                            maximumFractionDigits: 2,
                                                        })}{" "}
                                                        {activeCurrency}
                                                    </span>
                                                </div>

                                                <div className="border-t border-[#1E3A8A]/30 pt-2.5 flex justify-between items-end bg-[#1E3A8A]/5 rounded-lg px-3 py-2">
                                                    <span className="text-base font-extrabold text-foreground">
                                                        Sub Total (after WHT)
                                                    </span>
                                                    <span className="text-xl font-black text-[#1E3A8A] tabular-nums">
                                                        {totals.totalAfterWht.toLocaleString(
                                                            undefined,
                                                            { maximumFractionDigits: 2 }
                                                        )}{" "}
                                                        <span className="text-xs font-semibold text-muted-foreground">
                                                            {activeCurrency}
                                                        </span>
                                                    </span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Terms and Conditions Section */}
                            <TermsAndConditionsSection
                                valueJson={formData.termsAndConditionsJson}
                                onChangeJson={(json) =>
                                    setFormData({ ...formData, termsAndConditionsJson: json })
                                }
                            />

                            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-2">
                                {workspaceView === "taxes" ? (
                                    <button
                                        type="button"
                                        onClick={() => setWorkspaceView("items")}
                                        className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-medium transition-colors"
                                    >
                                        ← Back to Line Items
                                    </button>
                                ) : (
                                    <div />
                                )}

                                <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                                    <button
                                        type="button"
                                        onClick={() => navigate("/quotations")}
                                        className="px-5 py-2 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary text-sm font-medium transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="px-6 py-2 bg-[#1E3A8A] hover:bg-[#1E40AF] disabled:opacity-60 text-white rounded-lg shadow-xs transition-colors font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                        {isEditMode
                                            ? "Update Quotation"
                                            : isReviseMode
                                            ? "Save Revision"
                                            : "Save Quotation"}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </form>

                {/* ── BREAKDOWN MODAL (Imported & Local) ── */}
                {modalBreakdown && (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
                        onClick={() => setModalBreakdown(null)}
                    >
                        <div
                            className="bg-card border border-border rounded-lg p-5 shadow-2xl max-w-md w-full"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center mb-4 pb-3 border-b border-border">
                                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                                    <Calculator className="h-4 w-4 text-[#1E3A8A]" />
                                    Price Calculation Pipeline
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setModalBreakdown(null)}
                                    className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="space-y-2.5 text-sm font-medium">
                                <div className="flex justify-between border-b border-border pb-2">
                                    <span className="text-muted-foreground">
                                        {modalBreakdown.exchangeRate !== undefined
                                            ? "Foreign / List Cost"
                                            : `Base Price (${activeCurrency})`}
                                    </span>
                                    <span className="text-foreground tabular-nums">
                                        {modalBreakdown.originalPrice?.toLocaleString(undefined, {
                                            maximumFractionDigits: 2,
                                        })}
                                    </span>
                                </div>

                                {modalBreakdown.exchangeRate !== undefined && (
                                    <>
                                        <div className="flex justify-between items-center bg-muted/60 border border-border p-2 rounded-lg">
                                            <span className="text-muted-foreground">
                                                Exchange Rate
                                            </span>
                                            <span className="text-foreground font-bold tabular-nums">
                                                × {modalBreakdown.exchangeRate}
                                            </span>
                                        </div>
                                        <div className="flex justify-between pt-1">
                                            <span className="text-muted-foreground">
                                                Converted Cost ({activeCurrency})
                                            </span>
                                            <span className="text-foreground tabular-nums">
                                                {modalBreakdown.costPricePKR?.toLocaleString(
                                                    undefined,
                                                    { maximumFractionDigits: 2 }
                                                )}
                                            </span>
                                        </div>
                                        <div className="h-px bg-border my-1" />
                                        <div className="flex justify-between">
                                            <span className="text-muted-foreground">
                                                Negotiated Cost ({modalBreakdown.costFactorPct}%)
                                            </span>
                                            <span className="text-foreground tabular-nums">
                                                {modalBreakdown.negotiatedCost?.toLocaleString(
                                                    undefined,
                                                    { maximumFractionDigits: 2 }
                                                )}
                                            </span>
                                        </div>
                                        <div className="flex justify-between text-blue-600 dark:text-blue-400">
                                            <span>
                                                + Importation ({modalBreakdown.importationPct}%)
                                            </span>
                                            <span className="tabular-nums">
                                                {modalBreakdown.importationCharge?.toLocaleString(
                                                    undefined,
                                                    { maximumFractionDigits: 2 }
                                                )}
                                            </span>
                                        </div>
                                    </>
                                )}

                                <div className="flex justify-between text-amber-600 dark:text-amber-400">
                                    <span>+ Transport ({modalBreakdown.transportationPct}%)</span>
                                    <span className="tabular-nums">
                                        {modalBreakdown.transportationCharge?.toLocaleString(
                                            undefined,
                                            { maximumFractionDigits: 2 }
                                        )}
                                    </span>
                                </div>
                                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                                    <span>+ Profit ({modalBreakdown.profitPct}%)</span>
                                    <span className="tabular-nums">
                                        {modalBreakdown.profitCharge?.toLocaleString(undefined, {
                                            maximumFractionDigits: 2,
                                        })}
                                    </span>
                                </div>

                                <div className="mt-4 bg-[#1E3A8A]/10 p-3.5 rounded-lg flex justify-between items-center border border-[#1E3A8A]/25">
                                    <span className="font-bold text-foreground">
                                        Final Unit Price
                                    </span>
                                    <span className="text-lg font-black text-[#1E3A8A] tabular-nums">
                                        {modalBreakdown.finalPrice?.toLocaleString(undefined, {
                                            maximumFractionDigits: 2,
                                        })}{" "}
                                        {activeCurrency}
                                    </span>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => setModalBreakdown(null)}
                                className="w-full mt-5 bg-secondary hover:bg-muted text-foreground py-2 rounded-lg font-semibold text-sm transition-colors border border-border"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                )}

                {/* ── INSERT CUSTOM ROW AT INDEX MODAL ── */}
                {customRowModal.isOpen && (
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
                        <div className="bg-card border border-border rounded-lg w-full max-w-sm shadow-2xl overflow-hidden">
                            <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30">
                                <h3 className="font-bold text-sm text-foreground">
                                    Insert Custom Row
                                </h3>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setCustomRowModal({
                                            isOpen: false,
                                            listType: null,
                                            rowIndex: "",
                                        })
                                    }
                                    className="p-1 hover:bg-muted rounded-lg text-muted-foreground transition-colors"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="p-4 space-y-4">
                                <label className="text-sm text-foreground block">
                                    After which row number would you like to insert the new row?
                                    (e.g. 1)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    autoFocus
                                    className={inputCls}
                                    value={customRowModal.rowIndex}
                                    onChange={(e) =>
                                        setCustomRowModal({
                                            ...customRowModal,
                                            rowIndex: e.target.value,
                                        })
                                    }
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") confirmAddCustomRow();
                                    }}
                                />
                                <div className="flex justify-end gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setCustomRowModal({
                                                isOpen: false,
                                                listType: null,
                                                rowIndex: "",
                                            })
                                        }
                                        className="px-4 py-1.5 text-sm font-medium text-foreground bg-secondary hover:bg-muted rounded-lg border border-border transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={confirmAddCustomRow}
                                        className="px-4 py-1.5 text-sm font-semibold text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg transition-colors"
                                    >
                                        Insert Row
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ── UPGRADED FAST PRODUCT SELECTION MODAL ── */}
                <ProductSelectionModal
                    isOpen={productModalTarget !== null}
                    onClose={() => setProductModalTarget(null)}
                    sectionLabel={
                        productModalTarget?.list === "imported"
                            ? productModalTarget.index >= 0
                                ? `Imported Row #${productModalTarget.index + 1}`
                                : "Imported Supply · Quick Add"
                            : productModalTarget?.list === "local"
                            ? productModalTarget.index >= 0
                                ? `Local Row #${productModalTarget.index + 1}`
                                : "Local Supply · Quick Add"
                            : undefined
                    }
                    onSelect={(p) => applySelectedProducts([p])}
                    onSelectMultiple={(products) => applySelectedProducts(products)}
                />
            </div>
        </>
    );
};
