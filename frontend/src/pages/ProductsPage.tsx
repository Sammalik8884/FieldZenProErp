import { useState, useEffect, useMemo, useRef } from "react";
import {
    Package,
    Plus,
    Edit,
    Trash2,
    Loader2,
    ImageIcon,
    UploadCloud,
    AlertTriangle,
    FolderTree,
    ChevronDown,
    X,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { StatCard } from "../components/dashboard/StatCard";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { apiClient, SERVER_BASE_URL } from "../services/apiClient";
import { productService } from "../services/productService";
import { categoryService } from "../services/categoryService";
import { ProductDto, CreateProductDto } from "../types/product";
import { CategoryDto } from "../types/category";
import { toast } from "react-hot-toast";

const getImageUrl = (url: string | null | undefined) => {
    if (!url) return "";
    if (url.startsWith("http")) return url;
    const safePath = url.startsWith("/") ? url : `/${url}`;
    return `${SERVER_BASE_URL}${safePath}`;
};

export const ProductsPage = () => {
    const { hasRole, formatMoney, companyCurrency } = useAuth();
    const canManageProducts = hasRole(["CEO", "Project Director", "Engineer"]);

    const [products, setProducts] = useState<ProductDto[]>([]);
    const [categories, setCategories] = useState<CategoryDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [activeCategoryTab, setActiveCategoryTab] = useState<string>("ALL");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState<number>(50);
    const [lowStockCount, setLowStockCount] = useState<number>(0);

    // Delete Dialog State
    const [deleteTarget, setDeleteTarget] = useState<ProductDto | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Add / Edit Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [editingProduct, setEditingProduct] = useState<ProductDto | null>(null);
    const [formData, setFormData] = useState<CreateProductDto>({
        name: "",
        price: 0,
        categoryId: 0,
        description: "",
        brand: "",
        itemCode: "",
    });

    // Import Excel Modal State
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [importFile, setImportFile] = useState<File | null>(null);
    const [importBrand, setImportBrand] = useState("LIFECO");
    const [importLoading, setImportLoading] = useState(false);
    const [showFormatDropdown, setShowFormatDropdown] = useState(false);
    const formatDropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onMouseDown = (e: MouseEvent) => {
            if (
                formatDropdownRef.current &&
                !formatDropdownRef.current.contains(e.target as Node)
            ) {
                setShowFormatDropdown(false);
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, []);

    // Debounce search query for fast server-side filtering without manual Enter required
    useEffect(() => {
        const timer = setTimeout(() => {
            setPage(1);
            setDebouncedSearch(searchQuery.trim());
        }, 260);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const fetchProducts = async (targetPage = page, targetSize = pageSize, query = debouncedSearch) => {
        try {
            setLoading(true);
            const productsData = await productService.getAll(targetPage, targetSize, query);
            setProducts(productsData);
        } catch {
            toast.error("Failed to load products.");
        } finally {
            setLoading(false);
        }
    };

    // Load categories & low-stock metrics once on mount
    useEffect(() => {
        categoryService
            .getAll()
            .then(setCategories)
            .catch(() => {});
        apiClient
            .get("/Dashboard/metrics")
            .then((r) => {
                if (r.data) setLowStockCount(r.data.lowStockItems || 0);
            })
            .catch(() => null);
    }, []);

    useEffect(() => {
        fetchProducts(page, pageSize, debouncedSearch);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, pageSize, debouncedSearch]);

    const categoryTabs = useMemo(() => {
        const counts = new Map<string, { label: string; count: number }>();
        for (const p of products) {
            const catName = p.category?.name || "Uncategorized";
            const key = String(p.categoryId || "uncat");
            const existing = counts.get(key);
            if (existing) existing.count += 1;
            else counts.set(key, { label: catName, count: 1 });
        }
        const chips = Array.from(counts.entries())
            .sort((a, b) => b[1].count - a[1].count)
            .slice(0, 7)
            .map(([key, val]) => ({ key, label: val.label, count: val.count }));
        return [{ key: "ALL", label: "All Categories", count: products.length }, ...chips];
    }, [products]);

    const visibleProducts = useMemo(() => {
        if (activeCategoryTab === "ALL") return products;
        return products.filter((p) => String(p.categoryId || "uncat") === activeCategoryTab);
    }, [products, activeCategoryTab]);

    const handleOpenModal = (product?: ProductDto) => {
        if (product) {
            setEditingProduct(product);
            setFormData({
                name: product.name,
                price: product.price,
                priceAED: product.priceAED || 0,
                categoryId: product.categoryId,
                description: product.description || "",
                brand: product.brand || "",
                itemCode: product.itemCode || "",
            });
        } else {
            setEditingProduct(null);
            setFormData({
                name: "",
                price: 0,
                categoryId: categories.length > 0 ? categories[0].id : 0,
                description: "",
                brand: "",
                itemCode: "",
            });
        }
        setIsModalOpen(true);
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setFormData((prev) => ({ ...prev, image: e.target.files![0] }));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (formData.categoryId === 0) {
            toast.error("Please select a valid category.");
            return;
        }

        setFormLoading(true);
        try {
            if (editingProduct) {
                await productService.update(editingProduct.id, formData);
                toast.success("Product updated successfully");
            } else {
                await productService.create(formData);
                toast.success("Product created successfully");
            }
            setIsModalOpen(false);
            fetchProducts();
        } catch (error: any) {
            toast.error(
                error.response?.data?.Error ||
                    error.response?.data?.Message ||
                    "Error saving product"
            );
        } finally {
            setFormLoading(false);
        }
    };

    const handleImportSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!importFile) {
            toast.error("Please select an Excel file.");
            return;
        }

        setImportLoading(true);
        try {
            const res = await productService.importExcel(importFile, importBrand);
            toast.success(res.message || "Import completed successfully");
            setIsImportModalOpen(false);
            setImportFile(null);
            fetchProducts();
        } catch (error: any) {
            toast.error(
                error.response?.data?.error ||
                    error.response?.data?.Error ||
                    error.response?.data?.Message ||
                    "Error importing products"
            );
        } finally {
            setImportLoading(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await productService.delete(deleteTarget.id);
            toast.success("Product deleted successfully");
            setDeleteTarget(null);
            fetchProducts();
        } catch {
            toast.error("Failed to delete product. Access denied.");
        } finally {
            setDeleting(false);
        }
    };

    const columns = useMemo<DataTableColumnDef<ProductDto>[]>(() => {
        const cols: DataTableColumnDef<ProductDto>[] = [
            {
                id: "name",
                header: "Item & SKU",
                accessorKey: "name",
                meta: {
                    label: "Item & SKU",
                    csvHeader: "Item Name",
                    csvValue: (r) => (r.itemCode ? `${r.name} [${r.itemCode}]` : r.name),
                },
                cell: ({ row }) => {
                    const item = row.original;
                    return (
                        <div className="flex items-center gap-3 min-w-[220px]">
                            <div className="h-8 w-8 rounded-lg bg-background border border-border flex items-center justify-center shrink-0 overflow-hidden">
                                {item.imageUrl ? (
                                    <img
                                        src={getImageUrl(item.imageUrl)}
                                        alt={item.name}
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <Package className="h-4 w-4 text-muted-foreground" />
                                )}
                            </div>
                            <div className="min-w-0">
                                <div className="font-semibold text-foreground truncate">
                                    {item.name}
                                </div>
                                <div className="text-xs text-muted-foreground font-mono">
                                    {item.itemCode || "—"}
                                </div>
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "category",
                header: "Category",
                accessorFn: (r) => r.category?.name || "Uncategorized",
                meta: { label: "Category", csvHeader: "Category" },
                cell: ({ row }) => (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-background border border-border text-muted-foreground">
                        {row.original.category?.name || "Uncategorized"}
                    </span>
                ),
            },
            {
                id: "brand",
                header: "Brand",
                accessorFn: (r) => r.brand || "",
                meta: { label: "Brand", csvHeader: "Brand" },
                cell: ({ row }) => (
                    <span className="text-muted-foreground font-medium">
                        {row.original.brand || "—"}
                    </span>
                ),
            },
            {
                id: "price",
                header: "Unit Price",
                accessorKey: "price",
                meta: {
                    align: "right",
                    label: "Unit Price",
                    csvHeader: `Unit Price (${companyCurrency})`,
                    csvValue: (r) => r.price.toFixed(2),
                },
                cell: ({ row }) => (
                    <span className="font-semibold text-foreground tabular-nums">
                        {formatMoney(row.original.price, { decimals: 2 })}
                    </span>
                ),
            },
        ];

        if (canManageProducts) {
            cols.push({
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", hideFromCsv: true },
                cell: ({ row }) => {
                    const item = row.original;
                    return (
                        <div className="flex justify-end items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleOpenModal(item)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-foreground transition-colors"
                            >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-destructive/30 bg-destructive/5 hover:bg-destructive/15 text-xs font-medium text-destructive transition-colors"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                            </button>
                        </div>
                    );
                },
            });
        }

        return cols;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canManageProducts, categories, companyCurrency]);

    return (
        <div className="space-y-6 pb-12">
            <PageHeader
                eyebrow="INVENTORY & STORE"
                title="Products & Catalog"
                count={products.length}
                subtitle="Manage commercial equipment, spare parts, service SKUs, and bulk Excel price lists."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative" ref={formatDropdownRef}>
                            <button
                                type="button"
                                onClick={() => setShowFormatDropdown((p) => !p)}
                                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
                            >
                                <span>Example Format</span>
                                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            </button>
                            {showFormatDropdown && (
                                <div className="absolute top-full mt-1.5 left-0 w-48 bg-card border border-border rounded-lg elevation-2 z-50 flex flex-col p-1">
                                    <a
                                        href="/files/Fike.xlsx"
                                        download="Fike.xlsx"
                                        onClick={() => setShowFormatDropdown(false)}
                                        className="px-3 py-2 text-xs font-medium hover:bg-secondary rounded-lg text-left text-foreground"
                                    >
                                        Fike Template (.xlsx)
                                    </a>
                                    <a
                                        href="/files/LIFECO.xlsx"
                                        download="1 - LIFECO GP List - 2025 - V15.09032025.xlsx"
                                        onClick={() => setShowFormatDropdown(false)}
                                        className="px-3 py-2 text-xs font-medium hover:bg-secondary rounded-lg text-left text-foreground"
                                    >
                                        LIFECO Template (.xlsx)
                                    </a>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsImportModalOpen(true)}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
                        >
                            <UploadCloud className="h-4 w-4 text-muted-foreground" />
                            <span>Import Excel</span>
                        </button>

                        {canManageProducts && (
                            <button
                                type="button"
                                onClick={() => handleOpenModal()}
                                className="btn-vermillion inline-flex items-center gap-1.5 h-9 px-4 text-xs"
                            >
                                <Plus className="h-4 w-4" />
                                <span>Add Item</span>
                            </button>
                        )}
                    </div>
                }
            />

            <div className="grid gap-4 grid-cols-1 sm:grid-cols-3">
                <StatCard
                    title="Items on Page"
                    value={products.length}
                    subtitle={`Page ${page} (${pageSize} per page)`}
                    icon={Package}
                    accentColor="orange"
                />
                <StatCard
                    title="Catalog Categories"
                    value={categories.length}
                    subtitle="Active item classifications"
                    icon={FolderTree}
                    href="/categories"
                    accentColor="blue"
                />
                <StatCard
                    title="Low Stock Alerts"
                    value={lowStockCount}
                    subtitle="Items below reorder threshold"
                    icon={AlertTriangle}
                    accentColor="rose"
                    trend={lowStockCount > 0 ? "down" : "neutral"}
                    trendLabel={lowStockCount > 0 ? "Needs reorder" : "Healthy"}
                />
            </div>

            <DataTable
                data={visibleProducts}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search item name, SKU code, brand... (Press /)"
                searchValue={searchQuery}
                onSearchChange={(val) => {
                    setSearchQuery(val);
                    setActiveCategoryTab("ALL");
                }}
                onSearchSubmit={(val) => {
                    setPage(1);
                    setDebouncedSearch(val.trim());
                }}
                statusTabs={categoryTabs.length > 2 ? categoryTabs : undefined}
                activeStatusTab={activeCategoryTab}
                onStatusTabChange={setActiveCategoryTab}
                exportFilename="products-catalog"
                densityStorageKey="fzp_density_products"
                serverPagination={{
                    page,
                    pageSize,
                    hasNextPage: products.length >= pageSize,
                    onPageChange: (nextPage) => setPage(Math.max(1, nextPage)),
                    onPageSizeChange: (nextSize) => {
                        setPageSize(nextSize);
                        setPage(1);
                    },
                }}
                emptyTitle="No catalog items found"
                emptyDescription="Try another search query, switch category filters, or import items via Excel."
            />

            {/* Add / Edit Item Modal */}
            {isModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !formLoading) setIsModalOpen(false);
                    }}
                >
                    <div className="bg-card text-card-foreground border border-border rounded-lg w-full max-w-xl elevation-2 overflow-hidden max-h-[90vh] flex flex-col">
                        <div className="px-5 py-4 border-b border-border flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2">
                                <Package className="h-4 w-4 text-primary" />
                                <h2 className="text-base font-bold tracking-[-0.015em] text-foreground">
                                    {editingProduct ? "Edit Catalog Item" : "Add New Catalog Item"}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <form
                            onSubmit={handleSubmit}
                            className="p-5 space-y-4 overflow-y-auto custom-scrollbar"
                        >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                        Item Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.name}
                                        onChange={(e) =>
                                            setFormData({ ...formData, name: e.target.value })
                                        }
                                        className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                        Category *
                                    </label>
                                    <select
                                        required
                                        value={formData.categoryId}
                                        onChange={(e) =>
                                            setFormData({
                                                ...formData,
                                                categoryId: Number(e.target.value),
                                            })
                                        }
                                        className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                    >
                                        <option value={0} disabled>
                                            Select...
                                        </option>
                                        {categories.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                        Price ({companyCurrency}) *
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        required
                                        min="0"
                                        value={formData.price}
                                        onChange={(e) =>
                                            setFormData({
                                                ...formData,
                                                price: Number(e.target.value),
                                            })
                                        }
                                        className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                        Item Code / SKU
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.itemCode}
                                        onChange={(e) =>
                                            setFormData({ ...formData, itemCode: e.target.value })
                                        }
                                        className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Brand
                                </label>
                                <input
                                    type="text"
                                    value={formData.brand}
                                    onChange={(e) =>
                                        setFormData({ ...formData, brand: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Description
                                </label>
                                <textarea
                                    rows={3}
                                    value={formData.description}
                                    onChange={(e) =>
                                        setFormData({ ...formData, description: e.target.value })
                                    }
                                    className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:border-foreground/50 resize-none"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Item Image (Optional)
                                </label>
                                <label className="w-full border border-dashed border-input hover:border-foreground/50 bg-background/50 transition-colors rounded-lg flex items-center justify-center p-4 cursor-pointer">
                                    <input
                                        type="file"
                                        className="hidden"
                                        accept="image/*"
                                        onChange={handleFileChange}
                                    />
                                    <div className="flex flex-col items-center gap-1 text-muted-foreground">
                                        <ImageIcon className="h-5 w-5" />
                                        <span className="text-xs font-medium">
                                            {formData.image
                                                ? formData.image.name
                                                : "Click to upload an image"}
                                        </span>
                                    </div>
                                </label>
                            </div>

                            <div className="flex justify-end gap-2 pt-4 border-t border-border">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="h-9 px-3.5 text-xs font-semibold rounded-lg border border-input bg-card hover:bg-secondary text-foreground transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={formLoading}
                                    className="btn-vermillion h-9 px-4 text-xs inline-flex items-center gap-1.5"
                                >
                                    {formLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>Save Item</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Import Excel Modal */}
            {isImportModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !importLoading) {
                            setIsImportModalOpen(false);
                            setImportFile(null);
                        }
                    }}
                >
                    <div className="bg-card text-card-foreground border border-border rounded-lg w-full max-w-md elevation-2 overflow-hidden">
                        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <UploadCloud className="h-4 w-4 text-primary" />
                                <h2 className="text-base font-bold tracking-[-0.015em] text-foreground">
                                    Import Catalog from Excel
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setIsImportModalOpen(false);
                                    setImportFile(null);
                                }}
                                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <form onSubmit={handleImportSubmit} className="p-5 space-y-4">
                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Select Format / Brand
                                </label>
                                <select
                                    value={importBrand}
                                    onChange={(e) => setImportBrand(e.target.value)}
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                >
                                    <option value="LIFECO">LIFECO Format</option>
                                    <option value="FIKE">FIKE Format (Encrypted)</option>
                                </select>
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Select Excel File (.xlsx, .xls)
                                </label>
                                <input
                                    type="file"
                                    required
                                    accept=".xlsx,.xls"
                                    onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                                    className="w-full text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-input file:text-xs file:font-semibold file:bg-secondary file:text-foreground hover:file:bg-secondary/80"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-4 border-t border-border">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsImportModalOpen(false);
                                        setImportFile(null);
                                    }}
                                    className="h-9 px-3.5 text-xs font-semibold rounded-lg border border-input bg-card hover:bg-secondary text-foreground transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={importLoading}
                                    className="btn-vermillion h-9 px-4 text-xs inline-flex items-center gap-1.5"
                                >
                                    {importLoading && (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    )}
                                    <span>Upload & Import</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Product"
                description={
                    deleteTarget
                        ? `Are you sure you want to delete "${deleteTarget.name}"? This action cannot be undone.`
                        : ""
                }
                confirmLabel="Delete"
                variant="destructive"
                loading={deleting}
                onConfirm={handleConfirmDelete}
                onCancel={() => {
                    if (!deleting) setDeleteTarget(null);
                }}
            />
        </div>
    );
};
