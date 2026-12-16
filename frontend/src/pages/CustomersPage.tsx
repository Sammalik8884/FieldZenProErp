import { useState, useEffect, useMemo } from "react";
import { Plus, Edit, Trash2, Loader2, Users, UserCheck, Building2, X } from "lucide-react";
import { StatCard } from "../components/dashboard/StatCard";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { customerService } from "../services/customerService";
import { CustomerDto, CreateCustomerDto } from "../types/customer";
import { toast } from "react-hot-toast";

type CustomerTab = "Clients" | "Customers" | "All";

export const CustomersPage = () => {
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<CustomerTab>("Clients");

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [editingCustomer, setEditingCustomer] = useState<CustomerDto | null>(null);
    const [formData, setFormData] = useState<CreateCustomerDto>({
        name: "",
        email: "",
        phone: "",
        address: "",
        taxNumber: "",
    });

    const [deleteTarget, setDeleteTarget] = useState<CustomerDto | null>(null);
    const [deleting, setDeleting] = useState(false);

    const fetchCustomers = async () => {
        try {
            setLoading(true);
            const data = await customerService.getAll();
            setCustomers(data);
        } catch {
            toast.error("Failed to load customers.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCustomers();
    }, []);

    const prospectCount = useMemo(
        () => customers.filter((c) => c.isProspect).length,
        [customers]
    );
    const finalizedCount = useMemo(
        () => customers.filter((c) => !c.isProspect).length,
        [customers]
    );

    const tabFilteredCustomers = useMemo(() => {
        if (activeTab === "All") return customers;
        if (activeTab === "Clients") return customers.filter((c) => c.isProspect);
        return customers.filter((c) => !c.isProspect);
    }, [customers, activeTab]);

    const statusTabs = useMemo(
        () => [
            { key: "Clients", label: "Clients (Prospects)", count: prospectCount },
            { key: "Customers", label: "Finalized Customers", count: finalizedCount },
            { key: "All", label: "All Accounts", count: customers.length },
        ],
        [prospectCount, finalizedCount, customers.length]
    );

    const handleOpenModal = (customer?: CustomerDto) => {
        if (customer) {
            setEditingCustomer(customer);
            setFormData({
                name: customer.name,
                email: customer.email,
                phone: customer.phone || "",
                address: customer.address || "",
                taxNumber: "",
            });
        } else {
            setEditingCustomer(null);
            setFormData({ name: "", email: "", phone: "", address: "", taxNumber: "" });
        }
        setIsModalOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormLoading(true);
        try {
            if (editingCustomer) {
                await customerService.update(editingCustomer.id, formData);
                toast.success("Customer updated successfully");
            } else {
                await customerService.create(formData);
                toast.success("Customer created successfully");
            }
            setIsModalOpen(false);
            fetchCustomers();
        } catch (error: any) {
            toast.error(
                error.response?.data?.Error ||
                    error.response?.data?.Message ||
                    "Error saving customer"
            );
        } finally {
            setFormLoading(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await customerService.delete(deleteTarget.id);
            toast.success("Customer deleted successfully");
            setDeleteTarget(null);
            fetchCustomers();
        } catch (error: any) {
            const bodyStr =
                typeof error.response?.data === "object"
                    ? JSON.stringify(error.response?.data)
                    : error.response?.data;
            const errorMsg =
                error.response?.data?.Error ||
                error.response?.data?.error ||
                bodyStr ||
                error.message;
            toast.error(errorMsg);
        } finally {
            setDeleting(false);
        }
    };

    const columns = useMemo<DataTableColumnDef<CustomerDto>[]>(
        () => [
            {
                id: "name",
                header: "Account Name",
                accessorKey: "name",
                meta: { label: "Account Name", csvHeader: "Name" },
                cell: ({ row }) => (
                    <span className="font-semibold text-foreground">{row.original.name}</span>
                ),
            },
            {
                id: "email",
                header: "Email",
                accessorKey: "email",
                meta: { label: "Email", csvHeader: "Email" },
                cell: ({ row }) => (
                    <span className="text-muted-foreground">{row.original.email}</span>
                ),
            },
            {
                id: "phone",
                header: "Phone",
                accessorFn: (r) => r.phone || "",
                meta: { label: "Phone", csvHeader: "Phone" },
                cell: ({ row }) => (
                    <span className="text-muted-foreground tabular-nums">
                        {row.original.phone || "—"}
                    </span>
                ),
            },
            {
                id: "address",
                header: "Address",
                accessorFn: (r) => r.address || "",
                meta: { label: "Address", csvHeader: "Address" },
                cell: ({ row }) => (
                    <span className="text-muted-foreground text-xs truncate max-w-[240px] block">
                        {row.original.address || "—"}
                    </span>
                ),
            },
            {
                id: "type",
                header: "Stage",
                accessorFn: (r) => (r.isProspect ? "Client (Prospect)" : "Customer"),
                meta: { label: "Stage", csvHeader: "Stage" },
                cell: ({ row }) => (
                    <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase tracking-[0.03em] border ${
                            row.original.isProspect
                                ? "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25"
                                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                        }`}
                    >
                        {row.original.isProspect ? "Client" : "Customer"}
                    </span>
                ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", hideFromCsv: true },
                cell: ({ row }) => {
                    const customer = row.original;
                    return (
                        <div className="flex justify-end items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleOpenModal(customer)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-input bg-card hover:bg-secondary text-xs font-medium text-foreground transition-colors"
                            >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(customer)}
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
        []
    );

    const addLabel = activeTab === "Customers" ? "Add Customer" : "Add Client";

    return (
        <div className="space-y-6 pb-12">
            <PageHeader
                eyebrow="CRM & SALES"
                title="Clients & Customers"
                count={customers.length}
                subtitle="Manage commercial prospects, converted accounts, and billing contact details."
                actions={
                    <button
                        type="button"
                        onClick={() => handleOpenModal()}
                        className="btn-vermillion inline-flex items-center gap-2 h-9 px-4 text-xs"
                    >
                        <Plus className="h-4 w-4" />
                        <span>{addLabel}</span>
                    </button>
                }
            />

            <div className="grid gap-4 grid-cols-1 sm:grid-cols-3">
                <StatCard
                    title="Total Directory"
                    value={customers.length}
                    subtitle="All registered CRM accounts"
                    icon={Building2}
                    accentColor="orange"
                />
                <StatCard
                    title="Clients (Prospects)"
                    value={prospectCount}
                    subtitle="Active sales opportunities"
                    icon={Users}
                    accentColor="blue"
                />
                <StatCard
                    title="Finalized Customers"
                    value={finalizedCount}
                    subtitle="Converted billing accounts"
                    icon={UserCheck}
                    accentColor="emerald"
                />
            </div>

            <DataTable
                data={tabFilteredCustomers}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search name, email, phone, address... (Press /)"
                statusTabs={statusTabs}
                activeStatusTab={activeTab}
                onStatusTabChange={(key) => setActiveTab(key as CustomerTab)}
                exportFilename="customers"
                densityStorageKey="fzp_density_customers"
                defaultPageSize={25}
                emptyTitle="No accounts found"
                emptyDescription="Add a new client or switch account stage filters above."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => handleOpenModal()}
                        className="btn-vermillion inline-flex items-center gap-1.5 h-8 px-3.5 text-xs"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{addLabel}</span>
                    </button>
                }
            />

            {/* Add / Edit Modal */}
            {isModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !formLoading) setIsModalOpen(false);
                    }}
                >
                    <div className="bg-card text-card-foreground border border-border rounded-lg w-full max-w-md elevation-2 overflow-hidden">
                        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                            <h2 className="text-base font-bold tracking-[-0.015em] text-foreground">
                                {editingCustomer ? "Edit Account" : "Add New Account"}
                            </h2>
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
                                    Name *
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
                                    Email *
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={formData.email}
                                    onChange={(e) =>
                                        setFormData({ ...formData, email: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Phone
                                </label>
                                <input
                                    type="text"
                                    value={formData.phone}
                                    onChange={(e) =>
                                        setFormData({ ...formData, phone: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Address
                                </label>
                                <input
                                    type="text"
                                    value={formData.address}
                                    onChange={(e) =>
                                        setFormData({ ...formData, address: e.target.value })
                                    }
                                    className="w-full h-9 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:border-foreground/50"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                    Tax Number
                                </label>
                                <input
                                    type="text"
                                    value={formData.taxNumber}
                                    onChange={(e) =>
                                        setFormData({ ...formData, taxNumber: e.target.value })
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
                                    <span>Save Account</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Customer"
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
