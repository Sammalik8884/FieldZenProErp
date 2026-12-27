import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    useTable,
    flexRender,
    tableFeatures,
    columnVisibilityFeature,
    columnFilteringFeature,
    globalFilteringFeature,
    rowSortingFeature,
    rowPaginationFeature,
    createFilteredRowModel,
    createSortedRowModel,
    createPaginatedRowModel,
    filterFns,
    sortFns,
    type ColumnDef,
    type RowData,
    type SortingState,
    type ColumnVisibilityState,
    type PaginationState,
} from "@tanstack/react-table";
import {
    Search,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    Download,
    Columns3,
    Rows3,
    Rows4,
    ChevronLeft,
    ChevronRight,
    X,
    Inbox,
} from "lucide-react";

export interface DataTableColumnMeta<TData = any> {
    align?: "left" | "right" | "center";
    className?: string;
    headerClassName?: string;
    label?: string;
    csvHeader?: string;
    csvValue?: (row: TData) => string | number | null | undefined;
    hideFromCsv?: boolean;
}

export const dataTableFeatures = tableFeatures({
    columnVisibilityFeature,
    columnFilteringFeature,
    globalFilteringFeature,
    rowSortingFeature,
    rowPaginationFeature,
    filteredRowModel: createFilteredRowModel(),
    sortedRowModel: createSortedRowModel(),
    paginatedRowModel: createPaginatedRowModel(),
    filterFns,
    sortFns,
    columnMeta: {} as DataTableColumnMeta<any>,
});

export type DataTableColumnDef<TData extends RowData, TValue = any> = ColumnDef<
    typeof dataTableFeatures,
    TData,
    TValue
>;

export interface DataTableStatusTab {
    key: string;
    label: string;
    count?: number;
}

export interface ServerPaginationConfig {
    page: number;
    pageSize: number;
    hasNextPage: boolean;
    totalCount?: number;
    onPageChange: (nextPage: number) => void;
    onPageSizeChange?: (nextPageSize: number) => void;
}

export interface DataTableProps<TData extends RowData> {
    data: TData[];
    columns: DataTableColumnDef<TData, any>[];
    loading?: boolean;
    searchPlaceholder?: string;
    /** Optional controlled search value (useful for server-side search or custom hierarchical filtering) */
    searchValue?: string;
    onSearchChange?: (value: string) => void;
    onSearchSubmit?: (value: string) => void;
    /** Status filter chips */
    statusTabs?: DataTableStatusTab[];
    activeStatusTab?: string;
    onStatusTabChange?: (tabKey: string) => void;
    /** CSV export filename (without .csv). Pass false to hide export button. */
    exportFilename?: string | false;
    /** Storage key suffix for persisting row density */
    densityStorageKey?: string;
    defaultDensity?: "compact" | "comfortable";
    defaultPageSize?: 10 | 25 | 50 | 100;
    /** Optional server-driven pagination override */
    serverPagination?: ServerPaginationConfig;
    /** Disable client pagination when caller supplies pre-ordered hierarchical rows or custom paging */
    disableClientPagination?: boolean;
    toolbarActions?: React.ReactNode;
    emptyTitle?: string;
    emptyDescription?: string;
    emptyAction?: React.ReactNode;
    getRowClassName?: (row: TData) => string;
    onRowClick?: (row: TData) => void;
    /** Optional responsive stacked mobile card renderer (< 768px) to eliminate horizontal table scrolling */
    mobileCard?: (row: TData) => React.ReactNode;
}

const PAGE_SIZES = [10, 25, 50, 100] as const;

function escapeCsvCell(val: unknown): string {
    if (val === null || val === undefined) return "";
    const str = String(val);
    if (str.includes('"') || str.includes(",") || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

export function DataTable<TData extends RowData>({
    data,
    columns,
    loading = false,
    searchPlaceholder = "Search records... (Press /)",
    searchValue,
    onSearchChange,
    onSearchSubmit,
    statusTabs,
    activeStatusTab,
    onStatusTabChange,
    exportFilename = "export",
    densityStorageKey = "fzp_table_density",
    defaultDensity = "comfortable",
    defaultPageSize = 25,
    serverPagination,
    disableClientPagination = false,
    toolbarActions,
    emptyTitle = "No records found",
    emptyDescription = "Adjust your search or filter criteria to view matching records.",
    emptyAction,
    getRowClassName,
    onRowClick,
    mobileCard,
}: DataTableProps<TData>) {
    const isControlledSearch = searchValue !== undefined && onSearchChange !== undefined;

    const [internalGlobalFilter, setInternalGlobalFilter] = useState("");
    const [sorting, setSorting] = useState<SortingState>([]);
    const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
    const [pagination, setPagination] = useState<PaginationState>({
        pageIndex: 0,
        pageSize: disableClientPagination ? 100000 : defaultPageSize,
    });
    const [density, setDensity] = useState<"compact" | "comfortable">(() => {
        if (typeof window === "undefined") return defaultDensity;
        try {
            const saved = localStorage.getItem(densityStorageKey);
            if (saved === "compact" || saved === "comfortable") return saved;
        } catch {
            // Ignore
        }
        return defaultDensity;
    });
    const [showColumnsMenu, setShowColumnsMenu] = useState(false);
    const [jumpPageInput, setJumpPageInput] = useState("");

    const searchInputRef = useRef<HTMLInputElement>(null);
    const columnsMenuRef = useRef<HTMLDivElement>(null);

    const effectiveSearch = isControlledSearch ? searchValue : internalGlobalFilter;

    // '/' keyboard shortcut to focus search input when not typing in an input
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }
            e.preventDefault();
            searchInputRef.current?.focus();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    // Close column visibility dropdown on outside click
    useEffect(() => {
        if (!showColumnsMenu) return;
        const onMouseDown = (e: MouseEvent) => {
            if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target as Node)) {
                setShowColumnsMenu(false);
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [showColumnsMenu]);

    // Reset to first page on status tab or internal filter change
    useEffect(() => {
        if (!serverPagination && !disableClientPagination) {
            setPagination((prev) => ({ ...prev, pageIndex: 0 }));
        }
    }, [activeStatusTab, internalGlobalFilter, serverPagination, disableClientPagination]);

    const table = useTable(
        {
            features: dataTableFeatures,
            data,
            columns,
            manualPagination: Boolean(serverPagination) || disableClientPagination,
            state: {
                sorting,
                columnVisibility,
                globalFilter: isControlledSearch ? "" : internalGlobalFilter,
                pagination,
            },
            onSortingChange: setSorting,
            onColumnVisibilityChange: setColumnVisibility,
            onGlobalFilterChange: setInternalGlobalFilter,
            onPaginationChange: setPagination,
        },
        (state) => state
    );

    const toggleDensity = () => {
        setDensity((prev) => {
            const next = prev === "compact" ? "comfortable" : "compact";
            try {
                localStorage.setItem(densityStorageKey, next);
            } catch {
                // Ignore
            }
            return next;
        });
    };

    const hideableColumns = useMemo(
        () =>
            table
                .getAllLeafColumns()
                .filter((col) => col.getCanHide() && col.id !== "actions"),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [table, columns, columnVisibility]
    );

    const handleExportCsv = () => {
        if (!exportFilename) return;
        const exportRows =
            serverPagination || disableClientPagination
                ? table.getPrePaginatedRowModel().rows
                : table.getFilteredRowModel().rows;

        const visibleCols = table.getVisibleLeafColumns().filter((col) => {
            const meta = col.columnDef.meta as DataTableColumnMeta<TData> | undefined;
            if (meta?.hideFromCsv) return false;
            if (col.id === "actions") return false;
            return Boolean(col.accessorFn || meta?.csvValue);
        });

        const headers = visibleCols.map((col) => {
            const meta = col.columnDef.meta as DataTableColumnMeta<TData> | undefined;
            if (meta?.csvHeader) return escapeCsvCell(meta.csvHeader);
            if (meta?.label) return escapeCsvCell(meta.label);
            if (typeof col.columnDef.header === "string") return escapeCsvCell(col.columnDef.header);
            return escapeCsvCell(col.id);
        });

        const lines = [headers.join(",")];
        for (const row of exportRows) {
            const cells = visibleCols.map((col) => {
                const meta = col.columnDef.meta as DataTableColumnMeta<TData> | undefined;
                if (meta?.csvValue) {
                    return escapeCsvCell(meta.csvValue(row.original));
                }
                return escapeCsvCell(row.getValue(col.id));
            });
            lines.push(cells.join(","));
        }

        const csvBlob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
            type: "text/csv;charset=utf-8;",
        });
        const url = URL.createObjectURL(csvBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${exportFilename}-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const visibleRows = table.getRowModel().rows;
    const totalFilteredRows = table.getFilteredRowModel().rows.length;
    const cellPadding = density === "compact" ? "px-4 py-2" : "px-4 py-3.5";
    const visibleColumnCount = Math.max(1, table.getVisibleLeafColumns().length);

    // Client pagination metrics
    const pageCount = Math.max(1, table.getPageCount());
    const currentPage = pagination.pageIndex + 1;
    const rangeStart = totalFilteredRows === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
    const rangeEnd = Math.min((pagination.pageIndex + 1) * pagination.pageSize, totalFilteredRows);

    const handleJumpSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const num = Number(jumpPageInput);
        if (!Number.isFinite(num) || num < 1) return;
        if (serverPagination) {
            serverPagination.onPageChange(num);
        } else {
            const clamped = Math.min(Math.max(1, Math.floor(num)), pageCount);
            table.setPageIndex(clamped - 1);
        }
        setJumpPageInput("");
    };

    return (
        <div className="orderful-card overflow-hidden flex flex-col">
            {/* Optional Status Filter Chips Strip */}
            {statusTabs && statusTabs.length > 0 && onStatusTabChange && (
                <div className="px-4 pt-3 pb-2.5 border-b border-border bg-background/50 flex flex-wrap items-center gap-1.5">
                    {statusTabs.map((tab) => {
                        const isActive = activeStatusTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => onStatusTabChange(tab.key)}
                                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border ${
                                    isActive
                                        ? "bg-[#1E3A8A] text-white border-[#1E3A8A] dark:bg-white dark:text-[#0F172A] dark:border-white"
                                        : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-input"
                                }`}
                            >
                                <span>{tab.label}</span>
                                {tab.count !== undefined && (
                                    <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none ${
                                            isActive
                                                ? "bg-white/15 text-white dark:bg-[#101828]/12 dark:text-[#0F172A]"
                                                : "bg-secondary text-muted-foreground"
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Main Toolbar */}
            <div className="p-3 sm:px-4 border-b border-border bg-card flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                {/* Search Input */}
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        onSearchSubmit?.(effectiveSearch);
                    }}
                    className="relative w-full sm:w-80"
                >
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={effectiveSearch}
                        onChange={(e) => {
                            const val = e.target.value;
                            if (isControlledSearch) {
                                onSearchChange(val);
                            } else {
                                setInternalGlobalFilter(val);
                            }
                        }}
                        placeholder={searchPlaceholder}
                        className="w-full h-9 bg-background border border-input rounded-lg pl-9 pr-8 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/50 transition-colors"
                    />
                    {effectiveSearch ? (
                        <button
                            type="button"
                            onClick={() => {
                                if (isControlledSearch) {
                                    onSearchChange("");
                                    onSearchSubmit?.("");
                                } else {
                                    setInternalGlobalFilter("");
                                }
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            aria-label="Clear search"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    ) : (
                        <kbd className="hidden sm:inline-flex absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground bg-card border border-border rounded pointer-events-none">
                            /
                        </kbd>
                    )}
                </form>

                {/* Right Controls: Custom Slot + Density + Columns + Export CSV */}
                <div className="flex flex-wrap items-center gap-2">
                    {toolbarActions}

                    {/* Compact / Comfortable Row Density Toggle */}
                    <button
                        type="button"
                        onClick={toggleDensity}
                        className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                        title={`Row density: ${density === "compact" ? "Compact" : "Comfortable"} (click to toggle)`}
                    >
                        {density === "compact" ? (
                            <Rows4 className="h-3.5 w-3.5" />
                        ) : (
                            <Rows3 className="h-3.5 w-3.5" />
                        )}
                        <span className="hidden md:inline">
                            {density === "compact" ? "Compact" : "Comfortable"}
                        </span>
                    </button>

                    {/* Column Visibility Dropdown */}
                    {hideableColumns.length > 1 && (
                        <div className="relative" ref={columnsMenuRef}>
                            <button
                                type="button"
                                onClick={() => setShowColumnsMenu((prev) => !prev)}
                                className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                                title="Toggle visible columns"
                            >
                                <Columns3 className="h-3.5 w-3.5" />
                                <span className="hidden md:inline">Columns</span>
                            </button>

                            {showColumnsMenu && (
                                <div className="absolute right-0 top-full mt-1.5 w-52 bg-card border border-border rounded-lg elevation-2 p-1.5 z-30">
                                    <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                                        Visible Columns
                                    </div>
                                    <div className="max-h-60 overflow-y-auto space-y-0.5 custom-scrollbar">
                                        {hideableColumns.map((col) => {
                                            const meta = col.columnDef.meta as
                                                | DataTableColumnMeta<TData>
                                                | undefined;
                                            const label =
                                                meta?.label ||
                                                (typeof col.columnDef.header === "string"
                                                    ? col.columnDef.header
                                                    : col.id);
                                            return (
                                                <label
                                                    key={col.id}
                                                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary text-xs text-foreground cursor-pointer select-none"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={col.getIsVisible()}
                                                        onChange={col.getToggleVisibilityHandler()}
                                                        className="rounded border-input accent-[#1E3A8A]"
                                                    />
                                                    <span className="truncate">{label}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* 1-Click Export CSV */}
                    {exportFilename && (
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            disabled={loading || data.length === 0}
                            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors disabled:opacity-45"
                            title="Export visible rows to CSV"
                        >
                            <Download className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Export CSV</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Optional Mobile Stacked Cards (< 768px) */}
            {mobileCard && (
                <div className="md:hidden divide-y divide-border bg-card">
                    {loading ? (
                        [0, 1, 2, 3].map((idx) => (
                            <div key={`m-skel-${idx}`} className="p-4 space-y-2.5 animate-pulse">
                                <div className="h-4 rounded bg-muted w-2/3" />
                                <div className="h-3.5 rounded bg-muted w-1/2" />
                                <div className="h-8 rounded bg-muted w-full" />
                            </div>
                        ))
                    ) : visibleRows.length === 0 ? (
                        <div className="px-5 py-12 text-center">
                            <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                                <div className="h-10 w-10 rounded-lg bg-background border border-border flex items-center justify-center mb-3">
                                    <Inbox className="h-5 w-5 text-muted-foreground" />
                                </div>
                                <p className="text-sm font-semibold text-foreground">{emptyTitle}</p>
                                <p className="text-xs text-muted-foreground mt-1">{emptyDescription}</p>
                                {emptyAction && <div className="mt-4">{emptyAction}</div>}
                            </div>
                        </div>
                    ) : (
                        visibleRows.map((row) => (
                            <div
                                key={row.id}
                                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                                className={onRowClick ? "cursor-pointer" : ""}
                            >
                                {mobileCard(row.original)}
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Table Scroll Container */}
            <div className={`${mobileCard ? "hidden md:block " : ""}overflow-x-auto max-h-[68vh] custom-scrollbar`}>
                <table className="w-full text-sm text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#F8FAFC] dark:bg-[#1E3A8A] text-[11px] uppercase tracking-[0.04em] font-semibold text-muted-foreground border-b border-border">
                        {table.getHeaderGroups().map((headerGroup) => (
                            <tr key={headerGroup.id}>
                                {headerGroup.headers.map((header) => {
                                    const meta = header.column.columnDef.meta as
                                        | DataTableColumnMeta<TData>
                                        | undefined;
                                    const canSort = header.column.getCanSort();
                                    const sorted = header.column.getIsSorted();
                                    const alignClass =
                                        meta?.align === "right"
                                            ? "text-right justify-end"
                                            : meta?.align === "center"
                                            ? "text-center justify-center"
                                            : "text-left justify-start";

                                    return (
                                        <th
                                            key={header.id}
                                            className={`px-4 py-3 font-semibold select-none whitespace-nowrap ${
                                                meta?.align === "right"
                                                    ? "text-right"
                                                    : meta?.align === "center"
                                                    ? "text-center"
                                                    : "text-left"
                                            } ${meta?.headerClassName || ""}`}
                                        >
                                            {header.isPlaceholder ? null : canSort ? (
                                                <button
                                                    type="button"
                                                    onClick={header.column.getToggleSortingHandler()}
                                                    className={`inline-flex items-center gap-1.5 hover:text-foreground transition-colors ${alignClass}`}
                                                >
                                                    <span>
                                                        {flexRender(
                                                            header.column.columnDef.header,
                                                            header.getContext()
                                                        )}
                                                    </span>
                                                    {sorted === "asc" ? (
                                                        <ArrowUp className="h-3 w-3 text-primary" />
                                                    ) : sorted === "desc" ? (
                                                        <ArrowDown className="h-3 w-3 text-primary" />
                                                    ) : (
                                                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                                                    )}
                                                </button>
                                            ) : (
                                                flexRender(
                                                    header.column.columnDef.header,
                                                    header.getContext()
                                                )
                                            )}
                                        </th>
                                    );
                                })}
                            </tr>
                        ))}
                    </thead>

                    <tbody className="divide-y divide-border bg-card">
                        {loading ? (
                            [0, 1, 2, 3, 4].map((skeletonIdx) => (
                                <tr key={`skeleton-${skeletonIdx}`} className="animate-pulse">
                                    {Array.from({ length: visibleColumnCount }).map((_, colIdx) => (
                                        <td key={colIdx} className={cellPadding}>
                                            <div className="h-4 rounded bg-muted w-3/4" />
                                        </td>
                                    ))}
                                </tr>
                            ))
                        ) : visibleRows.length === 0 ? (
                            <tr>
                                <td colSpan={visibleColumnCount} className="px-6 py-14 text-center">
                                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                                        <div className="h-10 w-10 rounded-lg bg-background border border-border flex items-center justify-center mb-3">
                                            <Inbox className="h-5 w-5 text-muted-foreground" />
                                        </div>
                                        <p className="text-sm font-semibold text-foreground">{emptyTitle}</p>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            {emptyDescription}
                                        </p>
                                        {emptyAction && <div className="mt-4">{emptyAction}</div>}
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            visibleRows.map((row) => {
                                const customClass = getRowClassName ? getRowClassName(row.original) : "";
                                return (
                                    <tr
                                        key={row.id}
                                        onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                                        className={`hover:bg-[#101828]/[0.025] dark:hover:bg-white/[0.03] transition-colors ${
                                            onRowClick ? "cursor-pointer" : ""
                                        } ${customClass}`}
                                    >
                                        {row.getVisibleCells().map((cell) => {
                                            const meta = cell.column.columnDef.meta as
                                                | DataTableColumnMeta<TData>
                                                | undefined;
                                            return (
                                                <td
                                                    key={cell.id}
                                                    className={`${cellPadding} ${
                                                        meta?.align === "right"
                                                            ? "text-right"
                                                            : meta?.align === "center"
                                                            ? "text-center"
                                                            : "text-left"
                                                    } ${meta?.className || ""}`}
                                                >
                                                    {flexRender(
                                                        cell.column.columnDef.cell,
                                                        cell.getContext()
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination Footer */}
            {serverPagination ? (
                <div className="px-4 py-2.5 border-t border-border bg-background/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-3">
                        <span>
                            {serverPagination.totalCount !== undefined
                                ? `Showing ${(serverPagination.page - 1) * serverPagination.pageSize + (data.length > 0 ? 1 : 0)}–${(serverPagination.page - 1) * serverPagination.pageSize + data.length} of ${serverPagination.totalCount}`
                                : `Page ${serverPagination.page} · ${data.length} items shown`}
                        </span>
                        {serverPagination.onPageSizeChange && (
                            <div className="flex items-center gap-1.5">
                                <span>Rows:</span>
                                <select
                                    value={serverPagination.pageSize}
                                    onChange={(e) =>
                                        serverPagination.onPageSizeChange?.(Number(e.target.value))
                                    }
                                    className="h-7 px-2 rounded-lg bg-card border border-input text-foreground text-xs focus:outline-none"
                                >
                                    {PAGE_SIZES.map((s) => (
                                        <option key={s} value={s}>
                                            {s}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <form onSubmit={handleJumpSubmit} className="hidden sm:flex items-center gap-1">
                            <span>Go to:</span>
                            <input
                                type="number"
                                min={1}
                                value={jumpPageInput}
                                onChange={(e) => setJumpPageInput(e.target.value)}
                                placeholder="#"
                                className="w-12 h-7 px-2 rounded-lg bg-card border border-input text-foreground text-xs focus:outline-none"
                            />
                        </form>
                        <button
                            type="button"
                            disabled={serverPagination.page <= 1 || loading}
                            onClick={() => serverPagination.onPageChange(serverPagination.page - 1)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card text-foreground hover:bg-secondary disabled:opacity-45 transition-colors font-medium"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Prev</span>
                        </button>
                        <button
                            type="button"
                            disabled={!serverPagination.hasNextPage || loading}
                            onClick={() => serverPagination.onPageChange(serverPagination.page + 1)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card text-foreground hover:bg-secondary disabled:opacity-45 transition-colors font-medium"
                        >
                            <span>Next</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            ) : !disableClientPagination ? (
                <div className="px-4 py-2.5 border-t border-border bg-background/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-3 flex-wrap">
                        <span>
                            Showing <strong className="font-semibold text-foreground">{rangeStart}</strong>–
                            <strong className="font-semibold text-foreground">{rangeEnd}</strong> of{" "}
                            <strong className="font-semibold text-foreground">{totalFilteredRows}</strong>
                        </span>
                        <div className="flex items-center gap-1.5">
                            <span>Rows:</span>
                            <select
                                value={pagination.pageSize}
                                onChange={(e) => table.setPageSize(Number(e.target.value))}
                                className="h-7 px-2 rounded-lg bg-card border border-input text-foreground text-xs focus:outline-none"
                            >
                                {PAGE_SIZES.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {pageCount > 1 && (
                            <form onSubmit={handleJumpSubmit} className="hidden sm:flex items-center gap-1">
                                <span>Jump:</span>
                                <input
                                    type="number"
                                    min={1}
                                    max={pageCount}
                                    value={jumpPageInput}
                                    onChange={(e) => setJumpPageInput(e.target.value)}
                                    placeholder={String(currentPage)}
                                    className="w-12 h-7 px-2 rounded-lg bg-card border border-input text-foreground text-xs focus:outline-none"
                                />
                            </form>
                        )}
                        <span className="px-1">
                            Page <strong className="font-semibold text-foreground">{currentPage}</strong> of{" "}
                            <strong className="font-semibold text-foreground">{pageCount}</strong>
                        </span>
                        <button
                            type="button"
                            disabled={!table.getCanPreviousPage()}
                            onClick={() => table.previousPage()}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card text-foreground hover:bg-secondary disabled:opacity-45 transition-colors font-medium"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Prev</span>
                        </button>
                        <button
                            type="button"
                            disabled={!table.getCanNextPage()}
                            onClick={() => table.nextPage()}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card text-foreground hover:bg-secondary disabled:opacity-45 transition-colors font-medium"
                        >
                            <span>Next</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
