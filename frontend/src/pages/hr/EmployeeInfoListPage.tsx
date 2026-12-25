import { useState, useEffect, useMemo } from "react";
import { Plus, Edit, Trash2, X, Eye, Users, UserCheck, Briefcase, Clock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { employeeInfoService } from "../../services/hr/employeeInfoService";
import { EmployeeInfo } from "../../types/hr/employeeInfo";
import { toast } from "react-hot-toast";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatCard } from "../../components/dashboard/StatCard";
import { DataTable, type DataTableColumnDef } from "../../components/ui/DataTable";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";

export default function EmployeeInfoListPage() {
    const { countryProfile } = useAuth();
    const [employees, setEmployees] = useState<EmployeeInfo[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [filterType, setFilterType] = useState<"All" | "Permanent Employee" | "Temporary Employee">("All");
    const [statusFilter, setStatusFilter] = useState<"All" | "Active" | "Inactive">("All");
    const [selectedEmployee, setSelectedEmployee] = useState<EmployeeInfo | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<EmployeeInfo | null>(null);
    const [deleting, setDeleting] = useState(false);
    const navigate = useNavigate();

    const fetchEmployees = async () => {
        setIsLoading(true);
        try {
            const data = await employeeInfoService.getAll("");
            setEmployees(Array.isArray(data) ? data : []);
        } catch (error: any) {
            const msg =
                error?.response?.data?.error ||
                error?.response?.data?.message ||
                "Failed to load employees";
            toast.error(msg);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchEmployees();
    }, []);

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await employeeInfoService.delete(deleteTarget.id);
            toast.success("Employee record deleted");
            setDeleteTarget(null);
            fetchEmployees();
        } catch {
            toast.error("Failed to delete employee");
        } finally {
            setDeleting(false);
        }
    };

    const permanentCount = employees.filter((e) => e.employmentType === "Permanent Employee").length;
    const temporaryCount = employees.filter((e) => e.employmentType === "Temporary Employee").length;
    const activeCount = employees.filter((e) => e.isActive !== false).length;

    const filteredEmployees = useMemo(() => {
        return employees.filter((emp) => {
            const matchesType = filterType === "All" || emp.employmentType === filterType;
            let matchesStatus = true;
            if (statusFilter === "Active") matchesStatus = emp.isActive !== false;
            if (statusFilter === "Inactive") matchesStatus = emp.isActive === false;
            return matchesType && matchesStatus;
        });
    }, [employees, filterType, statusFilter]);

    const statusTabs = useMemo(
        () => [
            { key: "All", label: "All Employees", count: employees.length },
            { key: "Permanent Employee", label: "Permanent", count: permanentCount },
            { key: "Temporary Employee", label: "Temporary", count: temporaryCount },
        ],
        [employees.length, permanentCount, temporaryCount]
    );

    const columns = useMemo<DataTableColumnDef<EmployeeInfo>[]>(
        () => [
            {
                id: "employeeNumber",
                header: "Employee #",
                accessorFn: (row) => row.employeeNumber || "",
                meta: { label: "Employee #", csvHeader: "Employee Number" },
                cell: ({ row }) => (
                    <span className="font-mono font-bold text-xs sm:text-sm text-foreground whitespace-nowrap">
                        {row.original.employeeNumber || `EMP-${row.original.id}`}
                    </span>
                ),
            },
            {
                id: "employeeName",
                header: "Employee Name",
                accessorFn: (row) => `${row.employeeName || ""} ${row.emailAddress || ""} ${row.mobileNumber || ""}`,
                meta: {
                    label: "Employee Name",
                    csvHeader: "Name",
                    csvValue: (r) => r.employeeName || "",
                },
                cell: ({ row }) => {
                    const emp = row.original;
                    return (
                        <div className="flex items-center gap-2.5 min-w-[180px]">
                            <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center text-xs font-extrabold shrink-0">
                                {(emp.employeeName || "?").charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                                <div className="font-semibold text-foreground truncate">{emp.employeeName || "—"}</div>
                                {(emp.emailAddress || emp.mobileNumber) && (
                                    <div className="text-xs text-muted-foreground truncate">
                                        {[emp.mobileNumber, emp.emailAddress].filter(Boolean).join(" · ")}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "designation",
                header: "Designation",
                accessorFn: (row) => row.designation || "",
                meta: { label: "Designation", csvHeader: "Designation" },
                cell: ({ row }) => (
                    <span className="text-sm text-foreground">{row.original.designation || "—"}</span>
                ),
            },
            {
                id: "employmentType",
                header: "Contract Type",
                accessorFn: (row) => row.employmentType || "",
                meta: { label: "Contract Type", csvHeader: "Employment Type" },
                cell: ({ row }) => {
                    const isPerm = row.original.employmentType === "Permanent Employee";
                    return (
                        <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
                                isPerm
                                    ? "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]"
                                    : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                        >
                            {isPerm ? "Permanent" : row.original.employmentType || "Temporary"}
                        </span>
                    );
                },
            },
            {
                id: "nationalId",
                header: countryProfile.nationalIdLabel,
                accessorFn: (row) => row.employeeCnicNumber || "",
                meta: { label: countryProfile.nationalIdLabel, csvHeader: countryProfile.nationalIdLabel },
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                        {row.original.employeeCnicNumber || "—"}
                    </span>
                ),
            },
            {
                id: "status",
                header: "Status",
                accessorFn: (row) => (row.isActive !== false ? "Active" : "Inactive"),
                meta: { align: "center", label: "Status", csvHeader: "Status" },
                cell: ({ row }) =>
                    row.original.isActive !== false ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active
                        </span>
                    ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            Inactive
                        </span>
                    ),
            },
            {
                id: "actions",
                header: "Actions",
                enableSorting: false,
                meta: { align: "right", label: "Actions", hideFromCsv: true },
                cell: ({ row }) => {
                    const emp = row.original;
                    return (
                        <div className="flex justify-end items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                                onClick={() => setSelectedEmployee(emp)}
                                title="View Profile"
                            >
                                <Eye className="h-3.5 w-3.5 text-primary" />
                                <span>View</span>
                            </button>
                            <button
                                type="button"
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-secondary text-foreground inline-flex items-center justify-center transition-colors"
                                onClick={() => navigate(`/hr/employees/${emp.id}/edit`)}
                                title="Edit Employee"
                            >
                                <Edit className="h-3.5 w-3.5" />
                            </button>
                            <button
                                type="button"
                                className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-rose-50 hover:border-rose-200 text-muted-foreground hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                                onClick={() => setDeleteTarget(emp)}
                                title="Delete Employee"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    );
                },
            },
        ],
        [countryProfile.nationalIdLabel, navigate]
    );

    const InfoRow = ({ label, value }: { label: string; value?: string }) => (
        <div className="flex flex-col">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{label}</span>
            <span className="text-sm font-medium text-foreground mt-0.5">{value || "—"}</span>
        </div>
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="HR, Governance & Settings"
                title="Employee Directory"
                count={employees.length}
                subtitle="Manage permanent and temporary personnel records, contact details, national IDs, and next-of-kin files."
                actions={
                    <button
                        type="button"
                        onClick={() => navigate("/hr/employees/new")}
                        className="h-10 px-4 btn-vermillion text-sm inline-flex items-center gap-2 whitespace-nowrap"
                    >
                        <Plus className="h-4 w-4" />
                        <span>Add Employee</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Personnel"
                    value={employees.length}
                    subtitle="Registered employee files"
                    icon={Users}
                    accentColor="blue"
                />
                <StatCard
                    title="Active On-Roll"
                    value={activeCount}
                    subtitle="Currently active staff"
                    icon={UserCheck}
                    accentColor="emerald"
                />
                <StatCard
                    title="Permanent Staff"
                    value={permanentCount}
                    subtitle="Full-time permanent roster"
                    icon={Briefcase}
                    accentColor="indigo"
                />
                <StatCard
                    title="Temporary / Project"
                    value={temporaryCount}
                    subtitle="Site & seasonal workforce"
                    icon={Clock}
                    accentColor="amber"
                />
            </div>

            <DataTable
                data={filteredEmployees}
                columns={columns}
                loading={isLoading}
                statusTabs={statusTabs}
                activeStatusTab={filterType}
                onStatusTabChange={(k) => setFilterType(k as any)}
                searchPlaceholder={`Search name, employee #, designation, or ${countryProfile.nationalIdLabel}... (Press /)`}
                exportFilename="employee-directory"
                densityStorageKey="fzp_employees_density"
                defaultPageSize={10}
                onRowClick={(row) => setSelectedEmployee(row)}
                toolbarActions={
                    <div className="inline-flex items-center rounded-lg border border-border bg-secondary p-0.5">
                        {(["All", "Active", "Inactive"] as const).map((st) => (
                            <button
                                key={st}
                                type="button"
                                onClick={() => setStatusFilter(st)}
                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                                    statusFilter === st
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {st}
                            </button>
                        ))}
                    </div>
                }
                emptyTitle="No employees found"
                emptyDescription="Add permanent or temporary staff members to maintain complete HR and site assignment records."
                emptyAction={
                    <button
                        type="button"
                        onClick={() => navigate("/hr/employees/new")}
                        className="h-9 px-4 btn-vermillion text-xs inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Employee</span>
                    </button>
                }
            />

            {/* Clean Light-Theme Employee Detail Modal */}
            {selectedEmployee && (
                <div
                    className="fixed inset-0 bg-black/45 backdrop-blur-[2px] z-50 flex items-center justify-center p-4"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) setSelectedEmployee(null);
                    }}
                >
                    <div className="bg-card border border-border rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto elevation-2">
                        <div className="sticky top-0 bg-card border-b border-border px-6 py-4 flex justify-between items-center z-10">
                            <div>
                                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Personnel File
                                </div>
                                <h2 className="text-lg font-bold text-foreground">Employee Profile</h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedEmployee(null)}
                                className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-6 space-y-6">
                            <div className="flex flex-wrap items-center justify-between gap-4 bg-secondary/40 border border-border rounded-xl p-4">
                                <div className="flex items-center gap-3.5">
                                    <div className="h-14 w-14 bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] rounded-xl flex items-center justify-center text-xl font-extrabold">
                                        {selectedEmployee.employeeName?.charAt(0) || "?"}
                                    </div>
                                    <div>
                                        <h3 className="text-xl font-extrabold text-foreground">
                                            {selectedEmployee.employeeName || "Unknown"}
                                        </h3>
                                        <p className="text-sm text-muted-foreground">
                                            {selectedEmployee.designation || "No Designation"}
                                        </p>
                                        <div className="flex items-center gap-2 mt-1.5">
                                            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]">
                                                {selectedEmployee.employmentType}
                                            </span>
                                            <span
                                                className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                                                    selectedEmployee.isActive
                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                        : "bg-rose-50 text-rose-700 border-rose-200"
                                                }`}
                                            >
                                                {selectedEmployee.isActive ? "Active" : "Inactive"}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/hr/employees/${selectedEmployee.id}/edit`)}
                                    className="h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold inline-flex items-center gap-1.5"
                                >
                                    <Edit className="h-3.5 w-3.5 text-primary" />
                                    <span>Edit Record</span>
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="border border-border rounded-xl p-4 space-y-3">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary border-b border-border pb-2">
                                        Personal Details
                                    </h4>
                                    <div className="grid grid-cols-2 gap-3">
                                        <InfoRow label="Employee No" value={selectedEmployee.employeeNumber} />
                                        <InfoRow
                                            label={countryProfile.nationalIdLabel}
                                            value={selectedEmployee.employeeCnicNumber}
                                        />
                                        <InfoRow label="Father / Spouse" value={selectedEmployee.fatherHusbandName} />
                                        <InfoRow label="Gender" value={selectedEmployee.gender} />
                                        <InfoRow label="Date of Birth" value={selectedEmployee.dateOfBirth} />
                                        <InfoRow label="Place of Birth" value={selectedEmployee.placeOfBirth} />
                                    </div>
                                </div>

                                <div className="border border-border rounded-xl p-4 space-y-3">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary border-b border-border pb-2">
                                        Contact &amp; Compensation
                                    </h4>
                                    <div className="grid grid-cols-2 gap-3">
                                        <InfoRow label="Mobile" value={selectedEmployee.mobileNumber} />
                                        <InfoRow label="Email" value={selectedEmployee.emailAddress} />
                                        <InfoRow label="Office Phone" value={selectedEmployee.officePhoneNo} />
                                        <InfoRow label="Gross Salary" value={selectedEmployee.grossSalary} />
                                        <InfoRow label="Branch Code" value={selectedEmployee.accountBranchCode} />
                                    </div>
                                </div>

                                <div className="md:col-span-2 border border-border rounded-xl p-4 space-y-3">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary border-b border-border pb-2">
                                        Address Information
                                    </h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <InfoRow label="Present Address" value={selectedEmployee.presentAddress} />
                                        <InfoRow label="Permanent Address" value={selectedEmployee.permanentAddress} />
                                        <InfoRow label="Mailing Address" value={selectedEmployee.mailingAddress} />
                                    </div>
                                </div>

                                <div className="md:col-span-2 border border-border rounded-xl p-4 space-y-3">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary border-b border-border pb-2">
                                        Next of Kin
                                    </h4>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                        <InfoRow label="Full Name" value={selectedEmployee.kinFullName} />
                                        <InfoRow label="Relationship" value={selectedEmployee.kinRelationship} />
                                        <InfoRow
                                            label={countryProfile.nationalIdLabel}
                                            value={selectedEmployee.kinCnicNumber}
                                        />
                                        <InfoRow label="Mobile" value={selectedEmployee.kinMobileNumber} />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete Employee Record"
                description={
                    deleteTarget
                        ? `Are you sure you want to delete ${deleteTarget.employeeName || "this employee"}? This action cannot be undone.`
                        : ""
                }
                confirmLabel="Delete Employee"
                variant="destructive"
                loading={deleting}
                onConfirm={confirmDelete}
                onCancel={() => setDeleteTarget(null)}
            />
        </div>
    );
}
