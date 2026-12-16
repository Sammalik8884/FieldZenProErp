import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Search, Loader2, X, Check, Plus, RefreshCw, CornerDownLeft, ArrowUpDown, Layers } from "lucide-react";
import { productService } from "../../services/productService";
import { ProductDto } from "../../types/product";

export interface ProductSelectionModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSelect: (product: ProductDto) => void;
    onSelectMultiple?: (products: ProductDto[]) => void;
    sectionLabel?: string;
}

interface IndexedProduct {
    product: ProductDto;
    categoryLabel: string;
    haystack: string;
    codeLower: string;
    nameLower: string;
    brandLower: string;
}

const MAX_RENDERED_ROWS = 80;

// Session-level catalog cache so reopening the modal is instantaneous (0ms network wait)
let cachedCatalog: ProductDto[] | null = null;

/**
 * Multi-token fuzzy matcher:
 * Every whitespace-separated token must match as a substring (fast path, highest score)
 * or ordered character subsequence within a word/code (typo/abbreviation resilient).
 */
function scoreProductMatch(entry: IndexedProduct, tokens: string[]): number {
    if (tokens.length === 0) return 1;

    let totalScore = 0;
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (!token) continue;

        if (entry.codeLower === token) {
            totalScore += 120;
        } else if (entry.codeLower.startsWith(token)) {
            totalScore += 90;
        } else if (entry.brandLower === token || entry.nameLower.startsWith(token)) {
            totalScore += 75;
        } else if (entry.haystack.includes(token)) {
            totalScore += 50;
        } else if (token.length >= 2 && isSubsequenceMatch(token, entry.haystack)) {
            totalScore += 15;
        } else {
            return 0; // All tokens must match
        }
    }
    return totalScore;
}

function isSubsequenceMatch(needle: string, haystack: string): boolean {
    let nIdx = 0;
    const nLen = needle.length;
    const hLen = haystack.length;
    // Limit subsequence gap so unrelated long descriptions don't false-match
    let gap = 0;
    for (let hIdx = 0; hIdx < hLen && nIdx < nLen; hIdx++) {
        if (haystack.charCodeAt(hIdx) === needle.charCodeAt(nIdx)) {
            nIdx++;
            gap = 0;
        } else if (nIdx > 0) {
            gap++;
            if (gap > 4) {
                // Reset attempt and keep scanning later words
                nIdx = 0;
                gap = 0;
            }
        }
    }
    return nIdx === nLen;
}

function getProductCategoryLabel(p: ProductDto): string {
    const anyProd = p as ProductDto & { categoryName?: string; model?: string };
    const cat = p.category?.name?.trim() || anyProd.categoryName?.trim();
    if (cat) return cat;
    if (p.brand?.trim()) return p.brand.trim();
    return "General";
}

export const ProductSelectionModal: React.FC<ProductSelectionModalProps> = ({
    isOpen,
    onClose,
    onSelect,
    onSelectMultiple,
    sectionLabel,
}) => {
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
    const [products, setProducts] = useState<ProductDto[]>(cachedCatalog || []);
    const [loading, setLoading] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const [batchQueue, setBatchQueue] = useState<Map<number, ProductDto>>(new Map());

    const searchInputRef = useRef<HTMLInputElement>(null);
    const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

    const fetchCatalog = useCallback(async (forceRefresh = false) => {
        if (!forceRefresh && cachedCatalog && cachedCatalog.length > 0) {
            setProducts(cachedCatalog);
            return;
        }
        setLoading(true);
        try {
            const res = await productService.getAll(1, 5000, "");
            const data: ProductDto[] = Array.isArray(res)
                ? res
                : Array.isArray((res as unknown as { data?: ProductDto[] })?.data)
                ? ((res as unknown as { data: ProductDto[] }).data)
                : [];
            cachedCatalog = data;
            setProducts(data);
        } catch (error) {
            console.error("Error fetching products:", error);
        } finally {
            setLoading(false);
        }
    }, []);

    // Auto-focus search input & initialize state on modal open
    useEffect(() => {
        if (isOpen) {
            fetchCatalog(false);
            setHighlightedIndex(0);
            const raf = requestAnimationFrame(() => {
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
            });
            return () => cancelAnimationFrame(raf);
        } else {
            setSearchQuery("");
            setSelectedCategory("ALL");
            setHighlightedIndex(0);
            setBatchQueue(new Map());
        }
    }, [isOpen, fetchCatalog]);

    // Pre-index catalog for sub-millisecond multi-token search
    const indexedCatalog = useMemo<IndexedProduct[]>(() => {
        return products.map((p) => {
            const extra = p as ProductDto & { model?: string; categoryName?: string };
            const categoryLabel = getProductCategoryLabel(p);
            const codeLower = (p.itemCode || extra.model || "").toLowerCase();
            const nameLower = (p.name || "").toLowerCase();
            const brandLower = (p.brand || "").toLowerCase();
            const haystack = [
                p.name,
                p.itemCode,
                p.brand,
                extra.model,
                p.category?.name,
                extra.categoryName,
                p.description,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();

            return {
                product: p,
                categoryLabel,
                haystack,
                codeLower,
                nameLower,
                brandLower,
            };
        });
    }, [products]);

    // Extract distinct category pills with counts
    const categoryPills = useMemo(() => {
        const counts = new Map<string, number>();
        for (const item of indexedCatalog) {
            counts.set(item.categoryLabel, (counts.get(item.categoryLabel) || 0) + 1);
        }
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 14);
    }, [indexedCatalog]);

    // Filter + rank products across entire catalog
    const filteredProducts = useMemo<ProductDto[]>(() => {
        const tokens = searchQuery
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);

        const base =
            selectedCategory === "ALL"
                ? indexedCatalog
                : indexedCatalog.filter((item) => item.categoryLabel === selectedCategory);

        if (tokens.length === 0) {
            return base.map((item) => item.product);
        }

        const scored: Array<{ product: ProductDto; score: number }> = [];
        for (let i = 0; i < base.length; i++) {
            const score = scoreProductMatch(base[i], tokens);
            if (score > 0) {
                scored.push({ product: base[i].product, score });
            }
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.map((s) => s.product);
    }, [indexedCatalog, searchQuery, selectedCategory]);

    // Windowed rendering slice so DOM never lags on huge catalogs
    const visibleProducts = useMemo(
        () => filteredProducts.slice(0, MAX_RENDERED_ROWS),
        [filteredProducts]
    );

    // Reset highlighted index when query or category changes
    useEffect(() => {
        setHighlightedIndex(0);
    }, [searchQuery, selectedCategory]);

    // Keep highlighted row scrolled into view during keyboard navigation
    useEffect(() => {
        const el = rowRefs.current[highlightedIndex];
        if (el && typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ block: "nearest" });
        }
    }, [highlightedIndex]);

    const toggleBatchItem = useCallback((product: ProductDto, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setBatchQueue((prev) => {
            const next = new Map(prev);
            if (next.has(product.id)) {
                next.delete(product.id);
            } else {
                next.set(product.id, product);
            }
            return next;
        });
        searchInputRef.current?.focus();
    }, []);

    const handleCommitBatch = useCallback(() => {
        if (!onSelectMultiple || batchQueue.size === 0) return;
        onSelectMultiple(Array.from(batchQueue.values()));
        setBatchQueue(new Map());
    }, [onSelectMultiple, batchQueue]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Escape") {
            e.preventDefault();
            onClose();
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (visibleProducts.length > 0) {
                setHighlightedIndex((prev) => (prev + 1) % visibleProducts.length);
            }
            return;
        }
        if (e.key === "ArrowUp") {
            e.preventDefault();
            if (visibleProducts.length > 0) {
                setHighlightedIndex((prev) =>
                    prev - 1 < 0 ? visibleProducts.length - 1 : prev - 1
                );
            }
            return;
        }
        if (e.key === "Enter") {
            e.preventDefault();
            if ((e.ctrlKey || e.metaKey) && onSelectMultiple && batchQueue.size > 0) {
                handleCommitBatch();
                return;
            }
            const target = visibleProducts[highlightedIndex];
            if (target) {
                if (onSelectMultiple && e.shiftKey) {
                    toggleBatchItem(target);
                } else if (onSelectMultiple && batchQueue.size > 0) {
                    handleCommitBatch();
                } else {
                    onSelect(target);
                }
            }
        }
    };

    if (!isOpen) return null;

    const batchEnabled = Boolean(onSelectMultiple);

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-3 sm:p-4"
            onClick={onClose}
        >
            <div
                className="bg-card text-card-foreground w-full max-w-5xl rounded-lg shadow-2xl border border-border overflow-hidden flex flex-col h-[86vh] max-h-[820px]"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={handleKeyDown}
            >
                {/* ── Command Header ── */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/40 dark:bg-secondary/40">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#e42b0c]/10 text-[#e42b0c] shrink-0">
                            <Search className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <h2 className="text-base font-bold text-foreground tracking-tight truncate">
                                    Product Catalog Lookup
                                </h2>
                                {sectionLabel && (
                                    <span className="px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider rounded-lg border border-border bg-background text-muted-foreground">
                                        {sectionLabel}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground hidden sm:block">
                                Instant multi-word search across name, part/model code, brand &amp; category (e.g.{" "}
                                <code className="px-1 py-0.5 rounded bg-background border border-border text-[11px]">
                                    fike smoke
                                </code>
                                )
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <div className="hidden md:flex items-center gap-1.5 text-[11px] text-muted-foreground mr-2">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-background border border-border font-mono">
                                <ArrowUpDown className="w-3 h-3" /> ↑↓
                            </span>
                            <span>Navigate</span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-background border border-border font-mono ml-1">
                                <CornerDownLeft className="w-3 h-3" /> Enter
                            </span>
                            <span>Select</span>
                        </div>

                        <button
                            type="button"
                            onClick={() => fetchCatalog(true)}
                            disabled={loading}
                            title="Reload product catalog"
                            className="p-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 hover:bg-[#dc2626]/10 hover:text-[#dc2626] rounded-lg transition-colors text-muted-foreground"
                            aria-label="Close product modal"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* ── Search Input & Category Filter Pills ── */}
                <div className="px-4 py-3 border-b border-border bg-background/80 space-y-2.5">
                    <div className="relative flex items-center gap-2">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                placeholder="Type brand, item code, model, or keywords..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="bg-card border border-border text-foreground text-sm rounded-lg pl-9 pr-20 py-2 w-full focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/30 focus:border-[#e42b0c] transition-colors"
                                autoFocus
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery("");
                                        searchInputRef.current?.focus();
                                    }}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded bg-muted/60"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                        <div className="text-xs font-medium text-muted-foreground whitespace-nowrap px-2">
                            {loading ? (
                                "Loading..."
                            ) : (
                                <>
                                    <span className="font-bold text-foreground">
                                        {filteredProducts.length.toLocaleString()}
                                    </span>{" "}
                                    {filteredProducts.length === 1 ? "match" : "matches"}
                                </>
                            )}
                        </div>
                    </div>

                    {/* Category / Brand Filter Pills */}
                    {categoryPills.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedCategory("ALL");
                                    searchInputRef.current?.focus();
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                                    selectedCategory === "ALL"
                                        ? "bg-[#e42b0c] text-white border-[#e42b0c]"
                                        : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-foreground/30"
                                }`}
                            >
                                All ({products.length})
                            </button>
                            {categoryPills.map(([cat, count]) => (
                                <button
                                    key={cat}
                                    type="button"
                                    onClick={() => {
                                        setSelectedCategory(cat === selectedCategory ? "ALL" : cat);
                                        searchInputRef.current?.focus();
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
                                        selectedCategory === cat
                                            ? "bg-[#e42b0c] text-white border-[#e42b0c]"
                                            : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-foreground/30"
                                    }`}
                                >
                                    {cat} <span className="opacity-70">({count})</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* ── Windowed Fast Table ── */}
                <div className="flex-1 overflow-auto bg-card">
                    <table className="w-full text-sm text-left border-collapse">
                        <thead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider bg-muted/70 dark:bg-secondary/80 border-b border-border sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                                {batchEnabled && (
                                    <th className="pl-4 pr-2 py-2.5 w-10 text-center" title="Batch select">
                                        <Layers className="w-3.5 h-3.5 mx-auto" />
                                    </th>
                                )}
                                <th className="px-4 py-2.5">Product &amp; Code</th>
                                <th className="px-4 py-2.5 hidden sm:table-cell w-36">Brand / Cat</th>
                                <th className="px-4 py-2.5 text-right w-36">Catalog Price</th>
                                <th className="px-4 py-2.5 text-center w-28">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                            {loading && products.length === 0 ? (
                                <tr>
                                    <td colSpan={batchEnabled ? 5 : 4} className="px-6 py-16 text-center">
                                        <Loader2 className="h-7 w-7 animate-spin mx-auto text-[#e42b0c]" />
                                        <p className="text-xs text-muted-foreground mt-2">
                                            Indexing product catalog...
                                        </p>
                                    </td>
                                </tr>
                            ) : visibleProducts.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={batchEnabled ? 5 : 4}
                                        className="px-6 py-16 text-center text-muted-foreground"
                                    >
                                        {searchQuery || selectedCategory !== "ALL"
                                            ? "No matching products found. Try fewer keywords or clear category filter."
                                            : "No products available in catalog."}
                                    </td>
                                </tr>
                            ) : (
                                visibleProducts.map((item, idx) => {
                                    const isHighlighted = idx === highlightedIndex;
                                    const isQueued = batchQueue.has(item.id);
                                    const catName = item.category?.name;

                                    return (
                                        <tr
                                            key={item.id}
                                            ref={(el) => {
                                                rowRefs.current[idx] = el;
                                            }}
                                            onMouseEnter={() => setHighlightedIndex(idx)}
                                            onClick={() => {
                                                if (batchEnabled && batchQueue.size > 0) {
                                                    toggleBatchItem(item);
                                                } else {
                                                    onSelect(item);
                                                }
                                            }}
                                            className={`cursor-pointer transition-colors ${
                                                isQueued
                                                    ? "bg-[#e42b0c]/10 dark:bg-[#e42b0c]/15"
                                                    : isHighlighted
                                                    ? "bg-muted/70 dark:bg-secondary/60"
                                                    : "hover:bg-muted/40"
                                            }`}
                                        >
                                            {batchEnabled && (
                                                <td
                                                    className="pl-4 pr-2 py-2.5 text-center"
                                                    onClick={(e) => toggleBatchItem(item, e)}
                                                >
                                                    <button
                                                        type="button"
                                                        aria-label={`Queue ${item.name}`}
                                                        className={`w-5 h-5 rounded border flex items-center justify-center mx-auto transition-colors ${
                                                            isQueued
                                                                ? "bg-[#e42b0c] border-[#e42b0c] text-white"
                                                                : "border-border bg-background hover:border-[#e42b0c]"
                                                        }`}
                                                    >
                                                        {isQueued && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                                    </button>
                                                </td>
                                            )}

                                            <td className="px-4 py-2.5">
                                                <div className="flex flex-col min-w-0">
                                                    <span className="font-semibold text-foreground leading-snug">
                                                        {item.name}
                                                    </span>
                                                    <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                                                        {item.itemCode && (
                                                            <span className="font-mono px-1.5 py-0.2 bg-muted dark:bg-secondary rounded text-[11px] text-foreground/80">
                                                                {item.itemCode}
                                                            </span>
                                                        )}
                                                        {item.description && item.description !== item.name && (
                                                            <span className="truncate max-w-[360px]">
                                                                {item.description}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>

                                            <td className="px-4 py-2.5 hidden sm:table-cell">
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-semibold text-foreground">
                                                        {item.brand || "—"}
                                                    </span>
                                                    {catName && (
                                                        <span className="text-[11px] text-muted-foreground truncate max-w-[130px]">
                                                            {catName}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            <td className="px-4 py-2.5 text-right">
                                                <div className="flex flex-col items-end">
                                                    <span className="font-bold text-foreground tabular-nums">
                                                        ${(item.price ?? 0).toFixed(2)}{" "}
                                                        <span className="text-[10px] font-normal text-muted-foreground">
                                                            USD
                                                        </span>
                                                    </span>
                                                    {item.priceAED && item.priceAED > 0 ? (
                                                        <span className="text-[11px] text-muted-foreground tabular-nums">
                                                            AED {item.priceAED.toFixed(2)}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </td>

                                            <td className="px-4 py-2.5 text-center">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    {batchEnabled && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => toggleBatchItem(item, e)}
                                                            title={
                                                                isQueued
                                                                    ? "Remove from batch"
                                                                    : "Queue for batch add (Shift+Enter)"
                                                            }
                                                            className={`p-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                                                isQueued
                                                                    ? "bg-[#e42b0c] text-white border-[#e42b0c]"
                                                                    : "bg-background text-muted-foreground border-border hover:border-[#e42b0c] hover:text-[#e42b0c]"
                                                            }`}
                                                        >
                                                            {isQueued ? (
                                                                <Check className="w-3.5 h-3.5" />
                                                            ) : (
                                                                <Plus className="w-3.5 h-3.5" />
                                                            )}
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onSelect(item);
                                                        }}
                                                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                                            isHighlighted && batchQueue.size === 0
                                                                ? "bg-[#e42b0c] text-white"
                                                                : "bg-secondary text-foreground hover:bg-[#e42b0c] hover:text-white"
                                                        }`}
                                                    >
                                                        Select
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* ── Footer Strip (Windowing Notice + Multi-Select Batch Action Bar) ── */}
                <div className="px-4 py-2.5 border-t border-border bg-muted/40 dark:bg-secondary/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-muted-foreground">
                        {filteredProducts.length > MAX_RENDERED_ROWS ? (
                            <span>
                                Showing top <strong className="text-foreground">{MAX_RENDERED_ROWS}</strong> of{" "}
                                <strong className="text-foreground">
                                    {filteredProducts.length.toLocaleString()}
                                </strong>{" "}
                                items — type more keywords to narrow instantly.
                            </span>
                        ) : (
                            <span>
                                {batchEnabled
                                    ? "Tip: Click + (or Shift+Enter) to queue multiple items across searches, then add all at once."
                                    : "Click any row or press Enter to select."}
                            </span>
                        )}
                    </div>

                    {batchEnabled && batchQueue.size > 0 && (
                        <div className="flex items-center gap-2 ml-auto">
                            <button
                                type="button"
                                onClick={() => setBatchQueue(new Map())}
                                className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground font-medium transition-colors"
                            >
                                Clear ({batchQueue.size})
                            </button>
                            <button
                                type="button"
                                onClick={handleCommitBatch}
                                className="px-3.5 py-1.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white font-semibold shadow-xs transition-colors flex items-center gap-1.5"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                Add {batchQueue.size} Selected {batchQueue.size === 1 ? "Item" : "Items"}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
