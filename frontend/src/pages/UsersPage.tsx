import { useState, useEffect, useMemo } from "react";
import {
    Users,
    Plus,
    Shield,
    Mail,
    CheckCircle2,
    XCircle,
    Loader2,
    ChevronDown,
    Edit2,
    Trash2,
    UserCheck,
    Wrench,
    X,
} from "lucide-react";
import { authService } from "../services/authService";
import { toast } from "react-hot-toast";
import { SearchableObjectSelect } from "../components/common/SearchableObjectSelect";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../components/ui/PageHeader";
import { StatCard } from "../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../components/ui/DataTable";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

const VALID_ROLES = [
    "Project Director",
    "Engineer",
    "Technician",
    "Customer",
    "Salesman",
    "Estimation",
    "Accounts Head",
    "Software Developer",
    "Procurement Head",
    "Procurement Executive",
    "Site Supervisor",
    "Temporary Employee",
    "Permanent Employee",
    "Accounts Assistant",
    "Document Controller",
    "Regional Head",
    "CEO",
];

export const UsersPage = () => {
    const { formatMoney } = useAuth();
    const [users, setUsers] = useState<any[]>([]);
    const [roles, setRoles] = useState<string[]>([]);
    const [sites, setSites] = useState<any[]>([]);
    const [regions, setRegions] = useState<string[]>([]);
    const [customRegion, setCustomRegion] = useState("");
    const [isAddingCustomRegion, setIsAddingCustomRegion] = useState(false);
    const [customSite, setCustomSite] = useState("");
    const [isAddingCustomSite, setIsAddingCustomSite] = useState(false);
    const [loading, setLoading] = useState(true);

    // Filter state
    const [statusTab, setStatusTab] = useState<"all" | "active" | "inactive">("all");
    const [roleFilter, setRoleFilter] = useState<string>("");

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isRolesDropdownOpen, setIsRolesDropdownOpen] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [isEditMode, setIsEditMode] = useState(false);
    const [editingUserId, setEditingUserId] = useState<string | null>(null);

    const [userToDelete, setUserToDelete] = useState<any>(null);
    const [deleting, setDeleting] = useState(false);

    const [formData, setFormData] = useState({
        fullName: "",
        email: "",
        password: "",
        roles: [] as string[],
        designation: "",
        siteId: "",
        region: "",
        isActive: true,
        customArfLimit: "" as number | string,
    });

    const fetchData = async () => {
        try {
            setLoading(true);
            const [usersData, rolesData, sitesData, regionsData] = await Promise.all([
                authService.getUsers(),
                authService.getRoles(),
                import("../services/apiClient").then((m) =>
                    m.apiClient
                        .get("/Sites")
                        .then((r) => r.data)
                        .catch(() => [])
                ),
                import("../services/apiClient").then((m) =>
                    m.apiClient
                        .get("/Regions")
                        .then((r) => r.data)
                        .catch(() => [])
                ),
            ]);
            setUsers(Array.isArray(usersData) ? usersData : []);
            setSites(Array.isArray(sitesData) ? sitesData : []);
            setRegions(Array.isArray(regionsData) ? regionsData : []);

            const filteredRoles = (Array.isArray(rolesData) ? rolesData : []).filter((r: string) =>
                VALID_ROLES.includes(r)
            );
            setRoles(filteredRoles.length > 0 ? filteredRoles : VALID_ROLES);
        } catch {
            toast.error("Failed to load users or roles. You may not have permission.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleOpenModal = (user?: any) => {
        if (user) {
            setIsEditMode(true);
            setEditingUserId(user.id);
            setFormData({
                fullName: user.fullName || "",
                email: user.email || "",
                password: "",
                roles: user.roles || [],
                designation: user.designation || "",
                siteId: user.siteId ? String(user.siteId) : "",
                region: user.region || "",
                isActive: user.isActive ?? true,
                customArfLimit: user.customArfLimit || "",
            });
        } else {
            setIsEditMode(false);
            setEditingUserId(null);
            setFormData({
                fullName: "",
                email: "",
                password: "",
                roles: ["Technician"],
                designation: "",
                siteId: "",
                region: "",
                isActive: true,
                customArfLimit: "",
            });
        }
        setIsRolesDropdownOpen(false);
        setIsAddingCustomSite(false);
        setIsAddingCustomRegion(false);
        setIsModalOpen(true);
    };

    const handleDeleteUser = async () => {
        if (!userToDelete) return;
        setDeleting(true);
        try {
            await authService.deleteUser(userToDelete.id);
            toast.success("User deleted successfully");
            setUserToDelete(null);
            fetchData();
        } catch (error: any) {
            toast.error(error.response?.data?.error || "Error deleting user");
        } finally {
            setDeleting(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (formData.roles.length === 0) {
            toast.error("Please assign at least one role.");
            return;
        }
        setFormLoading(true);
        try {
            const payload = {
                ...formData,
                roles: formData.roles,
                siteId: formData.siteId ? parseInt(String(formData.siteId), 10) : null,
                customArfLimit: formData.customArfLimit ? Number(formData.customArfLimit) : null,
            };

            if (isEditMode && editingUserId) {
                const res = await authService.updateUser(editingUserId, payload);
                toast.success(res.message || "User updated successfully");
            } else {
                const res = await authService.createUser(payload);
                toast.success(res.message || "User created successfully");
            }

            setIsModalOpen(false);
            fetchData();
        } catch (error: any) {
            const status = error.response?.status;
            const data = error.response?.data;
            if (status === 403) {
                toast.error("You don't have permission to manage users.");
            } else if (status === 401) {
                toast.error("Your session has expired. Please sign in again.");
            } else {
                const msg =
                    data?.error ||
                    data?.Error ||
                    data?.message ||
                    data?.Message ||
                    (Array.isArray(data?.errors) ? data.errors.join(", ") : null) ||
                    error.message ||
                    "Error saving user. Check password complexity requirements.";
                toast.error(msg);
            }
        } finally {
            setFormLoading(false);
        }
    };

    const activeUsersCount = users.filter((u) => u.isActive !== false).length;
    const inactiveUsersCount = users.length - activeUsersCount;
    const leadershipCount = users.filter((u) =>
        (u.roles || []).some((r: string) =>
            ["CEO", "Project Director", "Regional Head", "Accounts Head", "Procurement Head"].includes(r)
        )
    ).length;
    const fieldOpsCount = users.filter((u) =>
        (u.roles || []).some((r: string) =>
            ["Engineer", "Technician", "Site Supervisor", "Salesman", "Estimation"].includes(r)
        )
    ).length;

    const filteredUsers = useMemo(() => {
        return users.filter((u) => {
            const isAct = u.isActive !== false;
            if (statusTab === "active" && !isAct) return false;
            if (statusTab === "inactive" && isAct) return false;
            if (roleFilter && !(u.roles || []).includes(roleFilter)) return false;
            return true;
        });
    }, [users, statusTab, roleFilter]);

    const statusTabs = useMemo(
        () => [
            { key: "all", label: "All Users", count: users.length },
            { key: "active", label: "Active", count: activeUsersCount },
            { key: "inactive", label: "Inactive", count: inactiveUsersCount },
        ],
        [users.length, activeUsersCount, inactiveUsersCount]
    );

    const columns = useMemo<DataTableColumnDef<any>[]>(
        () => [
            {
                id: "user",
                header: "Team Member",
                accessorFn: (row) => `${row.fullName || ""} ${row.email || ""}`,
                meta: {
                    label: "Team Member",
                    csvHeader: "Full Name",
                    csvValue: (r) => `${r.fullName || ""} (${r.email || ""})`,
                },
                cell: ({ row }) => {
                    const u = row.original;
                    const initials = (u.fullName || u.email || "U")
                        .split(" ")
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((p: string) => p[0]?.toUpperCase())
                        .join("");
                    return (
                        <div className="flex items-center gap-3 min-w-[210px]">
                            <div className="h-9 w-9 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center shrink-0 text-xs font-extrabold">
                                {initials || "U"}
                            </div>
                            <div className="min-w-0">
                                <div className="font-semibold text-foreground truncate">
                                    {u.fullName || "Unnamed User"}
                                </div>
                                <div className="text-xs text-muted-foreground flex items-center gap-1 truncate mt-0.5">
                                    <Mail className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{u.email}</span>
                                </div>
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "designation",
                header: "Designation & Scope",
                accessorFn: (row) => `${row.designation || ""} ${row.region || ""}`,
                meta: {
                    label: "Designation & Scope",
                    csvHeader: "Designation",
                    csvValue: (r) => r.designation || "",
                },
                cell: ({ row }) => {
                    const u = row.original;
                    return (
                        <div className="min-w-[140px]">
                            {u.designation ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-secondary text-foreground border border-border">
                                    {u.designation}
                                </span>
                            ) : (
                                <span className="text-muted-foreground text-xs">—</span>
                            )}
                            {u.region && (
                                <div className="text-[11px] text-muted-foreground mt-1">Region: {u.region}</div>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "roles",
                header: "Assigned Role(s)",
                accessorFn: (row) => (row.roles || []).join(", "),
                meta: { label: "Assigned Role(s)", csvHeader: "Roles" },
                cell: ({ row }) => {
                    const list: string[] = row.original.roles || [];
                    if (list.length === 0) {
                        return <span className="text-muted-foreground text-xs">No role assigned</span>;
                    }
                    return (
                        <div className="flex flex-wrap gap-1.5 min-w-[170px]">
                            {list.map((role) => (
                                <span
                                    key={role}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] whitespace-nowrap"
                                >
                                    <Shield className="h-3 w-3 shrink-0" />
                                    <span>{role}</span>
                                </span>
                            ))}
                        </div>
                    );
                },
            },
            {
                id: "customArfLimit",
                header: "ARF Limit",
                accessorFn: (row) => Number(row.customArfLimit) || 0,
                meta: {
                    align: "right",
                    label: "ARF Limit",
                    csvHeader: "Custom ARF Limit",
                    csvValue: (r) => (r.customArfLimit ? r.customArfLimit : "Role Default"),
                },
                cell: ({ row }) =>
                    row.original.customArfLimit ? (
                        <span className="font-bold text-foreground tabular-nums whitespace-nowrap">
                            {formatMoney(row.original.customArfLimit)}
                        </span>
                    ) : (
                        <span className="text-xs text-muted-foreground whitespace-nowrap">Role Default</span>
                    ),
            },
            {
                id: "status",
                header: "Status",
                accessorFn: (row) => (row.isActive !== false ? "Active" : "Inactive"),
                meta: { align: "center", label: "Status", csvHeader: "Status" },
                cell: ({ row }) =>
                    row.original.isActive !== false ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Active</span>
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                            <XCircle className="h-3 w-3" />
                            <span>Inactive</span>
                        </span>
                    ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const u = row.original;
                    return (
                        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => handleOpenModal(u)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                title="Edit User & Roles"
                            >
                                <Edit2 className="h-3.5 w-3.5 text-primary" />
                                <span>Edit</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setUserToDelete(u)}
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                title="Delete User"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    );
                },
            },
        ],
        [formatMoney]
    );

    const inputClass =
        "w-full h-10 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary";

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="HR, Governance & Settings"
                title="Users & Roles"
                count={users.length}
                subtitle="Manage team accounts, organizational roles, site/region assignments, and custom ARF approval limits."
                actions={
                    <button
                        type="button"
                        onClick={() => handleOpenModal()}
                        className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                    >
                        <Plus className="h-4 w-4" />
                        <span>Invite User</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total User Accounts"
                    value={users.length}
                    subtitle="Provisioned workspace logins"
                    icon={Users}
                    accentColor="blue"
                />
                <StatCard
                    title="Active Accounts"
                    value={activeUsersCount}
                    subtitle={`${inactiveUsersCount} deactivated`}
                    icon={UserCheck}
                    accentColor="emerald"
                    trend="up"
                    trendLabel={users.length > 0 ? `${Math.round((activeUsersCount / users.length) * 100)}% active` : "0%"}
                />
                <StatCard
                    title="Directors & Approvers"
                    value={leadershipCount}
                    subtitle="CEO, PD, Regional & Dept Heads"
                    icon={Shield}
                    accentColor="indigo"
                />
                <StatCard
                    title="Field & Operations Crew"
                    value={fieldOpsCount}
                    subtitle="Engineers, Techs, Sales & Site"
                    icon={Wrench}
                    accentColor="amber"
                />
            </div>

            <DataTable
                data={filteredUsers}
                columns={columns}
                loading={loading}
                statusTabs={statusTabs}
                activeStatusTab={statusTab}
                onStatusTabChange={(k) => setStatusTab(k as any)}
                searchPlaceholder="Search name, email, role, or designation... (Press /)"
                exportFilename="users-and-roles"
                densityStorageKey="fzp_users_density"
                defaultPageSize={10}
                toolbarActions={
                    <select
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                        className="h-8 px-2.5 rounded-lg border border-input bg-card text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                        aria-label="Filter by role"
                    >
                        <option value="">All Roles</option>
                        {roles.map((r) => (
                            <option key={r} value={r}>
                                {r}
                            </option>
                        ))}
                    </select>
                }
                emptyTitle="No matching users found"
                emptyDescription="Invite a team member or clear your active role/status filters."
                mobileCard={(u) => {
                    const initials = (u.fullName || u.email || "U")
                        .split(" ")
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((p: string) => p[0]?.toUpperCase())
                        .join("");
                    const roleList: string[] = u.roles || [];
                    return (
                        <div className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="h-9 w-9 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center shrink-0 text-xs font-extrabold">
                                        {initials || "U"}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-semibold text-foreground text-sm truncate">
                                            {u.fullName || "Unnamed User"}
                                        </div>
                                        <div className="text-xs text-muted-foreground flex items-center gap-1 truncate mt-0.5">
                                            <Mail className="h-3 w-3 shrink-0" />
                                            <span className="truncate">{u.email}</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="shrink-0">
                                    {u.isActive !== false ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            <CheckCircle2 className="h-3 w-3" />
                                            <span>Active</span>
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                            <XCircle className="h-3 w-3" />
                                            <span>Inactive</span>
                                        </span>
                                    )}
                                </div>
                            </div>

                            {(u.designation || u.region || u.customArfLimit) && (
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                    {u.designation && (
                                        <span className="px-2 py-0.5 rounded-md font-semibold bg-secondary text-foreground border border-border">
                                            {u.designation}
                                        </span>
                                    )}
                                    {u.region && <span>Region: {u.region}</span>}
                                    <span>
                                        ARF Limit:{" "}
                                        <strong className="text-foreground">
                                            {u.customArfLimit ? formatMoney(u.customArfLimit) : "Role Default"}
                                        </strong>
                                    </span>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <div className="flex flex-wrap gap-1.5 min-w-0">
                                    {roleList.length === 0 ? (
                                        <span className="text-muted-foreground text-xs">No role assigned</span>
                                    ) : (
                                        roleList.map((role) => (
                                            <span
                                                key={role}
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]"
                                            >
                                                <Shield className="h-3 w-3 shrink-0" />
                                                <span>{role}</span>
                                            </span>
                                        ))
                                    )}
                                </div>
                                <div className="flex items-center gap-1.5 ml-auto shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleOpenModal(u)}
                                        className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                    >
                                        <Edit2 className="h-3.5 w-3.5 text-primary" />
                                        <span>Edit</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setUserToDelete(u)}
                                        className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                        title="Delete User"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                }}
            />

            {/* Create / Edit User Modal */}
            {isModalOpen && (
                <div
                    className="fixed inset-0 z-50 overflow-y-auto bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !formLoading) setIsModalOpen(false);
                    }}
                >
                    <div className="bg-card border border-border rounded-xl w-full max-w-lg elevation-2 overflow-hidden my-6">
                        <div className="px-6 py-4 border-b border-border bg-muted/30 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                                    <Users className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-foreground">
                                        {isEditMode ? "Edit Team Member" : "Invite New Team Member"}
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        Assign role permissions, site scope, and optional ARF limit
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Full Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.fullName}
                                        onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                                        className={inputClass}
                                        placeholder="e.g. Ahmed Faisal"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Designation</label>
                                    <input
                                        type="text"
                                        value={formData.designation}
                                        onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                                        className={inputClass}
                                        placeholder="e.g. Senior Technician"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    disabled={isEditMode}
                                    value={formData.email}
                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                    className={`${inputClass} disabled:opacity-60`}
                                    placeholder="name@company.com"
                                />
                            </div>

                            {!isEditMode && (
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                                        Temporary Password
                                    </label>
                                    <input
                                        type="password"
                                        required={!isEditMode}
                                        minLength={6}
                                        value={formData.password}
                                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                        className={inputClass}
                                        placeholder="Min 6 chars, 1 uppercase, 1 number, 1 symbol"
                                    />
                                    <p className="text-[11px] text-muted-foreground mt-1">
                                        Include at least one uppercase letter, lowercase letter, number, and symbol.
                                    </p>
                                </div>
                            )}

                            <div>
                                <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Assigned Roles</label>
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setIsRolesDropdownOpen(!isRolesDropdownOpen)}
                                        className={`${inputClass} text-left flex justify-between items-center`}
                                    >
                                        <span
                                            className={`block truncate ${
                                                formData.roles.length === 0 ? "text-muted-foreground" : "text-foreground font-medium"
                                            }`}
                                        >
                                            {formData.roles.length === 0 ? "Select roles..." : formData.roles.join(", ")}
                                        </span>
                                        <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                                    </button>

                                    {isRolesDropdownOpen && (
                                        <div className="mt-1.5 w-full bg-card text-foreground border border-border rounded-xl shadow-lg max-h-52 overflow-y-auto p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
                                            {roles.map((role) => (
                                                <label
                                                    key={role}
                                                    className="flex items-center gap-2 text-xs font-medium cursor-pointer hover:bg-secondary p-2 rounded-lg"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.roles.includes(role)}
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setFormData({ ...formData, roles: [...formData.roles, role] });
                                                            } else {
                                                                setFormData({
                                                                    ...formData,
                                                                    roles: formData.roles.filter((r) => r !== role),
                                                                });
                                                            }
                                                        }}
                                                        className="rounded border-border text-primary focus:ring-primary h-4 w-4"
                                                    />
                                                    <span className="truncate">{role}</span>
                                                </label>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {(formData.roles.includes("Procurement Executive") ||
                                formData.roles.includes("Site Supervisor")) && (
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Assigned Site</label>
                                    {!isAddingCustomSite ? (
                                        <SearchableObjectSelect
                                            options={[
                                                ...sites.map((site) => ({ label: site.name, value: site.id.toString() })),
                                                { label: "+ Add Custom Site", value: "ADD_CUSTOM" },
                                            ]}
                                            value={formData.siteId}
                                            onChange={(val) => {
                                                if (val === "ADD_CUSTOM") {
                                                    setIsAddingCustomSite(true);
                                                } else {
                                                    setFormData({ ...formData, siteId: val.toString() });
                                                }
                                            }}
                                            placeholder="Select a site..."
                                        />
                                    ) : (
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={customSite}
                                                onChange={(e) => setCustomSite(e.target.value)}
                                                className={inputClass}
                                                placeholder="Enter new site name"
                                                autoFocus
                                            />
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    if (!customSite.trim()) return;
                                                    try {
                                                        const apiClient = (await import("../services/apiClient")).apiClient;
                                                        const res = await apiClient.post("/Sites", {
                                                            name: customSite,
                                                            address: "",
                                                            city: "",
                                                            customerId: 0,
                                                        });
                                                        toast.success("Site added");
                                                        const newSiteId = res.data.id;
                                                        setSites([...sites, { id: newSiteId, name: customSite }]);
                                                        setFormData({ ...formData, siteId: newSiteId.toString() });
                                                        setIsAddingCustomSite(false);
                                                        setCustomSite("");
                                                    } catch {
                                                        toast.error("Failed to add custom site");
                                                    }
                                                }}
                                                className="h-10 px-3.5 btn-vermillion text-xs"
                                            >
                                                Save
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsAddingCustomSite(false);
                                                    setCustomSite("");
                                                }}
                                                className="h-10 px-3 rounded-lg text-xs font-semibold border border-border hover:bg-secondary"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {formData.roles.includes("Regional Head") && (
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                                        Assigned Region
                                    </label>
                                    {!isAddingCustomRegion ? (
                                        <select
                                            required
                                            value={formData.region}
                                            onChange={(e) => {
                                                if (e.target.value === "ADD_CUSTOM") {
                                                    setIsAddingCustomRegion(true);
                                                } else {
                                                    setFormData({ ...formData, region: e.target.value });
                                                }
                                            }}
                                            className={inputClass}
                                        >
                                            <option value="" disabled>
                                                Select a region...
                                            </option>
                                            {regions.map((r) => (
                                                <option key={r} value={r}>
                                                    {r}
                                                </option>
                                            ))}
                                            <option value="ADD_CUSTOM">+ Add Custom Region</option>
                                        </select>
                                    ) : (
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={customRegion}
                                                onChange={(e) => setCustomRegion(e.target.value)}
                                                className={inputClass}
                                                placeholder="Enter custom region"
                                                autoFocus
                                            />
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    if (!customRegion.trim()) return;
                                                    try {
                                                        const apiClient = (await import("../services/apiClient")).apiClient;
                                                        await apiClient.post("/Regions", `"${customRegion}"`, {
                                                            headers: { "Content-Type": "application/json" },
                                                        });
                                                        toast.success("Region added");
                                                        setRegions([...regions, customRegion]);
                                                        setFormData({ ...formData, region: customRegion });
                                                        setIsAddingCustomRegion(false);
                                                        setCustomRegion("");
                                                    } catch {
                                                        toast.error("Failed to add region");
                                                    }
                                                }}
                                                className="h-10 px-3.5 btn-vermillion text-xs"
                                            >
                                                Save
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setIsAddingCustomRegion(false)}
                                                className="h-10 px-3 border border-border rounded-lg text-xs font-semibold"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                                <div>
                                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                                        Custom ARF Limit (Optional)
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        step={1}
                                        value={formData.customArfLimit}
                                        onChange={(e) => setFormData({ ...formData, customArfLimit: e.target.value })}
                                        className={inputClass}
                                        placeholder="Role default if blank"
                                    />
                                </div>
                                {isEditMode && (
                                    <label className="h-10 px-3 rounded-lg border border-border bg-secondary/40 flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-foreground">Account Active</span>
                                        <input
                                            type="checkbox"
                                            checked={formData.isActive}
                                            onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                                        />
                                    </label>
                                )}
                            </div>

                            <div className="flex justify-end gap-2.5 pt-4 border-t border-border">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="h-9 px-4 text-xs font-semibold border border-border bg-card hover:bg-secondary rounded-lg transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={formLoading}
                                    className="h-9 px-5 text-xs btn-vermillion inline-flex items-center gap-1.5 disabled:opacity-60"
                                >
                                    {formLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{isEditMode ? "Save Changes" : "Create User"}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(userToDelete)}
                title="Delete User Account"
                description={
                    userToDelete
                        ? `Are you sure you want to permanently remove ${userToDelete.fullName || userToDelete.email}?`
                        : ""
                }
                confirmLabel="Delete User"
                variant="destructive"
                loading={deleting}
                onConfirm={handleDeleteUser}
                onCancel={() => setUserToDelete(null)}
            />
        </div>
    );
};
