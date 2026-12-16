import { useState, useEffect, useMemo } from "react";
import { MapPin, Plus, Edit, Trash2, Loader2, Building2, Globe, X } from "lucide-react";
import { StatCard } from "../components/dashboard/StatCard";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { siteService } from "../services/siteService";
import { customerService } from "../services/customerService";
import { SiteDto, CreateSiteDto } from "../types/site";
import { CustomerDto } from "../types/customer";
import { toast } from "react-hot-toast";

export const SitesPage = () => {
    const [sites, setSites] = useState<SiteDto[]>([]);
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeCityTab, setActiveCityTab] = useState<string>("ALL");

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [editingSite, setEditingSite] = useState<SiteDto | null>(null);
    const [formData, setFormData] = useState<CreateSiteDto>({
        name: "",
        address: "",
        city: "",
        customerId: 0,
    });

    const [deleteTarget, setDeleteTarget] = useState<SiteDto | null>(null);
    const [deleting, setDeleting] = useState(false);

    const fetchData = async () => {
        try {
            setLoading(true);
            const [sitesData, customersData] = await Promise.all([
                siteService.getAll(),
                customerService.getAll(),
            ]);
            setSites(sitesData);
            setCustomers(customersData);
        } catch {
            toast.error("Failed to load data.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const linkedCustomerCount = useMemo(
        () => new Set(sites.map((s) => s.customerId)).size,
        [sites]
    );

    const cityGroups = useMemo(() => {
        const counts = new Map<string, number>();
        for (const s of sites) {
            const city = s.city?.trim();
            if (city) {
                counts.set(city, (counts.get(city) || 0) + 1);
            }
        }
        return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    }, [sites]);

    const statusTabs = useMemo(() => {
        const topCities = cityGroups.slice(0, 6).map(([city, count]) => ({
            key: city,
            label: city,
            count,
        }));
        return [{ key: "ALL", label: "All Locations", count: sites.length }, ...topCities];
    }, [cityGroups, sites.length]);

    const filteredSites = useMemo(() => {
        if (activeCityTab === "ALL") return sites;
        return sites.filter((s) => (s.city?.trim() || "") === activeCityTab);
    }, [sites, activeCityTab]);

    const handleOpenModal = (site?: SiteDto) => {
        if (site) {
            setEditingSite(site);
            setFormData({
                name: site.name,
                address: site.address || "",
                city: site.city || "",
                customerId: site.customerId,
            });
        } else {
            setEditingSite(null);
            setFormData({
                name: "",
                address: "",
                city: "",
                customerId: customers.length > 0 ? customers[0].id : 0,
            });
        }
        setIsModalOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (formData.customerId === 0) {
            toast.error("Please select a valid customer.");
            return;
        }

        setFormLoading(true);
        try {
            if (editingSite) {
                await siteService.update(editingSite.id, formData);
                toast.success("Site updated successfully");
            } else {
                await siteService.create(formData);
                toast.success("Site created successfully");
            }
            setIsModalOpen(false);
            fetchData();
        } catch (error: any) {
            toast.error(
                error.response?.data?.Error ||
                    error.response?.data?.Message ||
                    "Error saving site"
            );
        } finally {
            setFormLoading(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await siteService.delete(deleteTarget.id);
            toast.success("Site deleted successfully");
            setDeleteTarget(null);
            fetchData();
        } catch (error: any) {
            toast.error(
                error.response?.data?.Error ||
                    error.response?.data?.error ||
                    "Failed to delete site. Please check server logs."
            );
        } finally {
            setDeleting(false);
        }
    };

    const columns = useMemo<DataTableColumnDef<SiteDto>[]>(
        () => [
            {
                id: "name",
                header: "Site Name",
                accessorKey: "name",
                meta: { label: "Site Name", csvHeader: "Site Name" },
                cell: ({ row }) => (
                    <div className="flex items-center gap-2 font-semibold text-foreground">
                        <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span>{row.original.name}</span>
                    </div>
                ),
            },
            {
                id: "customerName",
                header: "Customer",
                accessorFn: (r) => r.customerName || "",
                meta: { label: "Customer", csvHeader: "Customer" },
                cell: ({ row }) => (
                    <span className="font-medium text-foreground">
                        {row.original.customerName || "—"}
                    </span>
                ),
            },
            {
                id: "address",
                header: "Address",
                accessorFn: (r) => r.address || "",
                meta: { label: "Address", csvHeader: "Address" },
                cell: ({ row }) => (
                    <span className="text-muted-foreground text-xs">
                        {row.original.address || "—"}
                    </span>
                ),
            },
            {
                id: "city",
                header: "City",
                accessorFn: (r) => r.city || "",
                meta: { label: "City", csvHeader: "City" },
                cell: ({ row }) =>
                    row.original.city ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-background border border-border text-foreground">
                            {row.original.city}
                        </span>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", hideFromCsv: true },
                cell: ({ row }) => {
                    const site = row.original;
                    return (
                        <div className="flex justify-end items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleOpenModal(site)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-foreground transition-colors"
                            >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(site)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-destructive/30 bg-destructive/5 hover:bg-destructive/15 text-xs font-medium text-destructive transition-colors"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                            </button>
                        </div>
                    );
                },
            },
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [customers]
    );

    return (
        <div className="space-y-6 pb-12">
            <PageHeader
                eyebrow="CRM & SALES"
                title="Sites & Locations"
                count={sites.length}
                subtitle="Manage physical buildings, facilities, and regional job locations linked to your customers."
                actions={
                    <button
                        type="button"
                        onClick={() => handleOpenModal()}
                        className="btn-vermillion inline-flex items-center gap-2 h-9 px-4 text-xs"
                    >
                        <Plus className="h-4 w-4" />
                        <span>Add Site</span>
                    </button>
                }
            />

            <div className="grid gap-4 grid-cols-1 sm:grid-cols-3">
                <StatCard
                    title="Registered Sites"
                    value={sites.length}
                    subtitle="Active physical locations"
                    icon={MapPin}
                    accentColor="orange"
                />
                <StatCard
                    title="Customers Covered"
                    value={linkedCustomerCount}
                    subtitle="Accounts with linked sites"
                    icon={Building2}
                    accentColor="blue"
                />
                <StatCard
                    title="Cities / Regions"
                    value={cityGroups.length}
                    subtitle="Geographic footprint"
                    icon={Globe}
                    accentColor="emerald"
                />
            </div>

            <DataTable
                data={filteredSites}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search site name, customer, address, city... (Press /)"
                statusTabs={statusTabs.length > 1 ? statusTabs : undefined}
                activeStatusTab={activeCityTab}
                onStatusTabChange={setActiveCityTab}
                exportFilename="sites"
                densityStorageKey="fzp_density_sites"
                defaultPageSize={25}
                emptyTitle="No sites found"
                emptyDescription="Register a customer site location or clear active filters."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => handleOpenModal()}
                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3.5 text-xs"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Site</span>
                    </button>
                }
            />

            {/* Add / Edit Site Modal */}
            {isModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !formLoading) setIsModalOpen(false);
                    }}
                >
                    <div className="bg-card text-card-foreground border border-border rounded-lg w-full max-w-md elevation-2 overflow-hidden">
                        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <MapPin className="h-4 w-4 text-primary" />
                                <h2 className="text-base font-bold tracking-[-0.015em] text-foreground">
                                    {editingSite ? "Edit Site Location" : "Add New Site"}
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

                        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Customer *
                                </label>
                                <select
                                    required
                                    value={formData.customerId}
                                    onChange={(e) =>
                                        setFormData({
                                            ...formData,
                                            customerId: Number(e.target.value),
                                        })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                >
                                    <option value={0} disabled>
                                        Select a customer...
                                    </option>
                                    {customers.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Site Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={formData.name}
                                    onChange={(e) =>
                                        setFormData({ ...formData, name: e.target.value })
                                    }
                                    placeholder="e.g. Headquarters, North Plant..."
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Address *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={formData.address}
                                    onChange={(e) =>
                                        setFormData({ ...formData, address: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    City
                                </label>
                                <input
                                    type="text"
                                    value={formData.city}
                                    onChange={(e) =>
                                        setFormData({ ...formData, city: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-4 mt-2 border-t border-border">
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
                                    <span>Save Site</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Site"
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
