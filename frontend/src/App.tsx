import React, { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider, createRoutesFromElements, Route, Navigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { RoleProtectedRoute } from "./auth/RoleProtectedRoute";
import { FeatureProtectedRoute } from "./auth/FeatureProtectedRoute";
import { PlanFeature } from "./types/auth";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { CustomerPortalLayout } from "./layouts/CustomerPortalLayout";
import { LoginPage } from "./pages/LoginPage";
import { SyncProvider } from "./contexts/SyncContext";
import SyncStatusWidget from "./components/common/SyncStatusWidget";
import { NotificationProvider } from "./contexts/NotificationContext";

function lazyNamed<T extends Record<string, any>, K extends keyof T>(
    loader: () => Promise<T>,
    name: K
): React.LazyExoticComponent<React.ComponentType<any>> {
    return lazy<React.ComponentType<any>>(() =>
        loader().then((m) => ({ default: m[name] as React.ComponentType<any> }))
    );
}

export const OrderfulPageSkeleton: React.FC = () => (
    <div className="w-full space-y-5 py-2 animate-pulse" aria-busy="true" aria-label="Loading module">
        <div className="space-y-2">
            <div className="h-3 w-24 rounded bg-muted" />
            <div className="flex items-center justify-between gap-4">
                <div className="h-7 w-56 rounded-lg bg-muted" />
                <div className="h-9 w-32 rounded-lg bg-muted" />
            </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-lg bg-card border border-border" />
            <div className="h-24 rounded-lg bg-card border border-border" />
            <div className="h-24 rounded-lg bg-card border border-border" />
        </div>
        <div className="rounded-lg bg-card border border-border overflow-hidden">
            <div className="h-12 border-b border-border bg-muted/40 px-4 flex items-center justify-between">
                <div className="h-7 w-64 rounded-lg bg-muted" />
                <div className="h-7 w-24 rounded-lg bg-muted" />
            </div>
            <div className="divide-y divide-border">
                {[0, 1, 2, 3, 4].map((row) => (
                    <div key={row} className="h-12 px-4 flex items-center justify-between">
                        <div className="h-3.5 w-40 rounded bg-muted" />
                        <div className="h-3.5 w-28 rounded bg-muted" />
                        <div className="h-3.5 w-20 rounded bg-muted" />
                        <div className="h-6 w-16 rounded-lg bg-muted" />
                    </div>
                ))}
            </div>
        </div>
    </div>
);

// Lazy-loaded Route Pages (Named Exports)
const CompanySettingsPage = lazyNamed(() => import("./pages/CompanySettingsPage"), "CompanySettingsPage");
const SignupPage = lazyNamed(() => import("./pages/SignupPage"), "SignupPage");
const ForgotPasswordPage = lazyNamed(() => import("./pages/ForgotPasswordPage"), "ForgotPasswordPage");
const ResetPasswordPage = lazyNamed(() => import("./pages/ResetPasswordPage"), "ResetPasswordPage");
const DashboardPage = lazyNamed(() => import("./pages/DashboardPage"), "DashboardPage");
const CustomersPage = lazyNamed(() => import("./pages/CustomersPage"), "CustomersPage");
const SitesPage = lazyNamed(() => import("./pages/SitesPage"), "SitesPage");
const ProjectDocumentsPage = lazyNamed(() => import("./pages/ProjectDocumentsPage"), "ProjectDocumentsPage");
const CategoriesPage = lazyNamed(() => import("./pages/CategoriesPage"), "CategoriesPage");
const ProductsPage = lazyNamed(() => import("./pages/ProductsPage"), "ProductsPage");
const QuotationsPage = lazyNamed(() => import("./pages/QuotationsPage"), "QuotationsPage");
const ActivityMonitoringPage = lazyNamed(() => import("./pages/ActivityMonitoringPage"), "ActivityMonitoringPage");
const QuotationFormPage = lazyNamed(() => import("./pages/QuotationFormPage"), "QuotationFormPage");
const SupplyQuotationList = lazyNamed(() => import("./pages/SupplyQuotations/SupplyQuotationList"), "SupplyQuotationList");
const SupplyQuotationForm = lazyNamed(() => import("./pages/SupplyQuotations/SupplyQuotationForm"), "SupplyQuotationForm");
const SalesInvoiceList = lazyNamed(() => import("./pages/SalesInvoices/SalesInvoiceList"), "SalesInvoiceList");
const SalesInvoiceForm = lazyNamed(() => import("./pages/SalesInvoices/SalesInvoiceForm"), "SalesInvoiceForm");
const UsersPage = lazyNamed(() => import("./pages/UsersPage"), "UsersPage");
const AssetsPage = lazyNamed(() => import("./pages/AssetsPage"), "AssetsPage");
const WorkOrdersPage = lazyNamed(() => import("./pages/WorkOrdersPage"), "WorkOrdersPage");
const MyJobsPage = lazyNamed(() => import("./pages/MyJobsPage"), "MyJobsPage");
const JobExecutionPage = lazyNamed(() => import("./pages/JobExecutionPage"), "JobExecutionPage");
const StoreToolsPage = lazyNamed(() => import("./pages/Store/StoreToolsPage"), "StoreToolsPage");
const DailyLogsPage = lazyNamed(() => import("./pages/Store/DailyLogsPage"), "DailyLogsPage");
const DailyLogFormPage = lazyNamed(() => import("./pages/Store/DailyLogFormPage"), "DailyLogFormPage");
const DailyLogCheckInPage = lazyNamed(() => import("./pages/Store/DailyLogCheckInPage"), "DailyLogCheckInPage");
const StoreInventoryPage = lazyNamed(() => import("./pages/Store/StoreInventoryPage"), "StoreInventoryPage");
const InvoicesPage = lazyNamed(() => import("./pages/InvoicesPage"), "InvoicesPage");
const InventoryPage = lazyNamed(() => import("./pages/InventoryPage"), "InventoryPage");
const PayrollPage = lazyNamed(() => import("./pages/PayrollPage"), "PayrollPage");
const ContractsPage = lazyNamed(() => import("./pages/ContractsPage"), "ContractsPage");
const ProcurementPage = lazyNamed(() => import("./pages/ProcurementPage"), "ProcurementPage");
const ChecklistBuilderPage = lazyNamed(() => import("./pages/ChecklistBuilderPage"), "ChecklistBuilderPage");
const AuditLogsPage = lazyNamed(() => import("./pages/AuditLogsPage"), "AuditLogsPage");
const SyncDashboardPage = lazyNamed(() => import("./pages/SyncDashboardPage"), "SyncDashboardPage");
const SalesLeadsPage = lazyNamed(() => import("./pages/SalesLeadsPage"), "SalesLeadsPage");
const SalesmanDashboardPage = lazyNamed(() => import("./pages/SalesmanDashboardPage"), "SalesmanDashboardPage");
const SalesmanCalendarPage = lazyNamed(() => import("./pages/SalesmanCalendarPage"), "SalesmanCalendarPage");
const ActivityPage = lazyNamed(() => import("./pages/ActivityPage"), "ActivityPage");
const EstimatorActivityPage = lazyNamed(() => import("./pages/EstimatorActivityPage"), "EstimatorActivityPage");
const SiteVisitPage = lazyNamed(() => import("./pages/SiteVisitPage"), "SiteVisitPage");
const BoqDrawingsPortalPage = lazyNamed(() => import("./pages/BoqDrawingsPortalPage"), "BoqDrawingsPortalPage");
const CustomerPortalDashboardPage = lazyNamed(() => import("./pages/CustomerPortalDashboardPage"), "CustomerPortalDashboardPage");
const CustomerInvoicesPage = lazyNamed(() => import("./pages/CustomerInvoicesPage"), "CustomerInvoicesPage");
const SubscriptionPlansPage = lazyNamed(() => import("./pages/SubscriptionPlansPage"), "SubscriptionPlansPage");
const SubscriptionSuccessPage = lazyNamed(() => import("./pages/SubscriptionSuccessPage"), "SubscriptionSuccessPage");
const SubscriptionCancelPage = lazyNamed(() => import("./pages/SubscriptionCancelPage"), "SubscriptionCancelPage");
const ExpenseAuditorPage = lazyNamed(() => import("./pages/ExpenseAuditorPage"), "ExpenseAuditorPage");
const ProjectsPage = lazyNamed(() => import("./pages/ProjectsPage"), "ProjectsPage");
const ProjectDetailsPage = lazyNamed(() => import("./pages/ProjectDetailsPage"), "ProjectDetailsPage");
const OfficesListPage = lazyNamed(() => import("./pages/OfficesListPage"), "OfficesListPage");
const OfficeDetailsPage = lazyNamed(() => import("./pages/OfficeDetailsPage"), "OfficeDetailsPage");
const ExpensesPage = lazyNamed(() => import("./pages/ExpensesPage"), "ExpensesPage");
const PendingArfExpensesPage = lazyNamed(() => import("./pages/PendingArfExpensesPage"), "PendingArfExpensesPage");
const AddExpensePage = lazyNamed(() => import("./pages/AddExpensePage"), "AddExpensePage");
const ApplicationFormsPage = lazyNamed(() => import("./pages/ApplicationFormsPage"), "ApplicationFormsPage");
const NewApplicationFormPage = lazyNamed(() => import("./pages/NewApplicationFormPage"), "NewApplicationFormPage");
const VehicleTravelFormsPage = lazyNamed(() => import("./pages/VehicleTravelFormsPage"), "VehicleTravelFormsPage");
const NewVehicleTravelFormPage = lazyNamed(() => import("./pages/NewVehicleTravelFormPage"), "NewVehicleTravelFormPage");
const DprPrintView = lazyNamed(() => import("./pages/DprPrintView"), "DprPrintView");

// Lazy-loaded Route Pages (Default Exports)
const AmountRequestFormPage = lazy(() => import("./pages/AmountRequestFormPage"));
const ArfReturnsPage = lazy(() => import("./pages/ArfReturnsPage"));
const ArfExceptionsPage = lazy(() => import("./pages/ArfExceptionsPage"));
const AccountsArfDashboardPage = lazy(() => import("./pages/AccountsArfDashboardPage"));
const ManageChequesPage = lazy(() => import("./pages/ManageChequesPage"));
const EmployeeInfoListPage = lazy(() => import("./pages/hr/EmployeeInfoListPage"));
const EnterpriseHrmHubPage = lazy(() => import("./pages/hr/EnterpriseHrmHubPage"));
const EmployeeInfoFormPage = lazy(() => import("./pages/hr/EmployeeInfoFormPage"));
const ProcurementDashboardPage = lazy(() => import("./pages/procurementFlow/ProcurementDashboardPage"));
const VendorManagementPage = lazy(() => import("./pages/procurementFlow/VendorManagementPage"));
const CreateProcurementPage = lazy(() => import("./pages/procurementFlow/CreateProcurementPage"));
const PendingApprovalsPage = lazy(() => import("./pages/procurementFlow/PendingApprovalsPage"));
const ProcurementApprovedPage = lazy(() => import("./pages/procurementFlow/ProcurementApprovedPage"));
const AddSitePage = lazy(() => import("./pages/procurementFlow/AddSitePage"));
const PendingProcurementsPage = lazy(() => import("./pages/procurementFlow/PendingProcurementsPage"));
const CompletedProcurementsPage = lazy(() => import("./pages/procurementFlow/CompletedProcurementsPage"));
const RegionalHeadApprovalsPage = lazy(() => import("./pages/procurementFlow/RegionalHeadApprovalsPage"));
const ProcurementDetailsPage = lazy(() => import("./pages/procurementFlow/ProcurementDetailsPage"));
const PlatformApp = lazy(() => import("./platform/PlatformApp"));

// Smart root route: Logged out -> landing.html, Logged in -> dashboard/portal
const RootRoute = () => {
    const { isAuthenticated, hasRole } = useAuth();

    if (!isAuthenticated) {
        window.location.href = "/landing";
        return null;
    }

    return hasRole(["Customer"]) ? <Navigate to="/portal" replace /> : <Navigate to="/dashboard" replace />;
};

const router = createBrowserRouter(
    createRoutesFromElements(
        <Route>
            {/* Public Routes */}
            <Route path="/" element={<RootRoute />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route
                path="/platform/*"
                element={
                    <Suspense
                        fallback={
                            <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center text-sm font-medium tracking-wide">
                                Loading Platform Control Center...
                            </div>
                        }
                    >
                        <PlatformApp />
                    </Suspense>
                }
            />

            {/* Protected Routes */}
            <Route element={<ProtectedRoute />}>
                <Route element={<DashboardLayout />}>
                    <Route path="/dashboard" element={<DashboardPage />} />
                    {/* CRM - Manager/Admin Only */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} />}>
                        <Route path="/customers" element={<CustomersPage />} />
                        <Route path="/sites" element={<SitesPage />} />
                        <Route path="/project-documents" element={<ProjectDocumentsPage />} />
                        <Route path="/activity-monitoring" element={<ActivityMonitoringPage />} />
                    </Route>

                    {/* Catalog & Sales - Engineer/Manager/Admin Only */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Engineer", "Estimation", "Salesman", "Procurement Head"]} requiredCapabilities={["products.manage", "quotations.approve"]} />}>
                        <Route path="/categories" element={<CategoriesPage />} />
                        <Route path="/products" element={<ProductsPage />} />
                        <Route path="/quotations" element={<QuotationsPage />} />
                        <Route path="/quotations/new" element={<QuotationFormPage />} />
                        <Route path="/quotations/edit/:id" element={<QuotationFormPage />} />
                        <Route path="/quotations/revise/:id" element={<QuotationFormPage />} />
                        <Route path="/contracts" element={<ContractsPage />} />
                        <Route path="/sales/boq-portal" element={<BoqDrawingsPortalPage />} />
                    </Route>

                    {/* Supply Quotations & Sales Invoices */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO"]} requiredCapabilities={["supply_quotations.access"]} />}>
                        <Route path="/supply-quotations" element={<SupplyQuotationList />} />
                        <Route path="/supply-quotations/new" element={<SupplyQuotationForm />} />
                        <Route path="/supply-quotations/edit/:id" element={<SupplyQuotationForm />} />

                        <Route path="/sales-invoices" element={<SalesInvoiceList />} />
                        <Route path="/sales-invoices/new" element={<SalesInvoiceForm />} />
                        <Route path="/sales-invoices/edit/:id" element={<SalesInvoiceForm />} />
                    </Route>

                    {/* Sales & Leads - Internal Roles */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Salesman", "Estimation", "Engineer", "Worker", "Technician"]} />}>
                        <Route path="/sales/leads" element={<SalesLeadsPage />} />
                        <Route path="/sales/visit/:id" element={<SiteVisitPage />} />
                        <Route path="/sales/activity" element={<ActivityPage />} />
                        <Route path="/dashboard/estimator-activity" element={<EstimatorActivityPage />} />
                        <Route path="/sales/my-dashboard" element={<SalesmanDashboardPage />} />
                        <Route path="/sales/calendar" element={<SalesmanCalendarPage />} />
                    </Route>

                    {/* System Area / Admin - Manager/Admin Only */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} />}>
                        <Route path="/users" element={<UsersPage />} />
                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.HrPayroll} />}>
                            <Route path="/payroll" element={<PayrollPage />} />
                        </Route>
                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.ChecklistFormBuilder} />}>
                            <Route path="/checklists" element={<ChecklistBuilderPage />} />
                        </Route>
                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.AuditLogs} />}>
                            <Route path="/audit-logs" element={<AuditLogsPage />} />
                        </Route>
                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.OfflineSync} />}>
                            <Route path="/sync-dashboard" element={<SyncDashboardPage />} />
                        </Route>
                        <Route path="/subscription/plans" element={<SubscriptionPlansPage />} />
                    </Route>

                    {/* Operations / Dispatch - Manager/Admin Only */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} />}>
                        <Route path="/assets" element={<AssetsPage />} />
                        <Route path="/work-orders" element={<WorkOrdersPage />} />
                        <Route path="/inventory" element={<InventoryPage />} />
                        <Route path="/procurement" element={<ProcurementPage />} />
                    </Route>

                    {/* Finance & Invoicing - Manager/Admin Only */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} />}>
                        <Route path="/invoices" element={<InvoicesPage />} />
                    </Route>

                    {/* Field Services - Anyone with a Job (Engineer/Worker/Tech/Admin) */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Engineer", "Worker", "Technician"]} />}>
                        <Route path="/my-jobs" element={<MyJobsPage />} />
                        <Route path="/job/:id" element={<JobExecutionPage />} />
                    </Route>

                    <Route path="/amount-request" element={<AmountRequestFormPage />} />
                    <Route path="/arf-returns" element={<ArfReturnsPage />} />
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} requiredCapabilities={["settings.manage"]} />}>
                        <Route path="/settings/company" element={<CompanySettingsPage />} />
                    </Route>
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO"]} requiredCapabilities={["ceo.override"]} />}>
                        <Route path="/arf-exceptions" element={<ArfExceptionsPage />} />
                    </Route>
                    <Route path="/expenses" element={<ExpensesPage />} />
                    <Route path="/expenses/new" element={<AddExpensePage />} />
                    <Route path="/expenses/edit/:id" element={<AddExpensePage />} />
                    <Route path="/expenses/pending-arf" element={<PendingArfExpensesPage />} />
                    <Route path="/application-forms" element={<ApplicationFormsPage />} />
                    <Route path="/application-forms/new" element={<NewApplicationFormPage />} />
                    <Route path="/vehicle-travel-forms" element={<VehicleTravelFormsPage />} />
                    <Route path="/vehicle-travel-forms/new" element={<NewVehicleTravelFormPage />} />
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Accounts Head"]} requiredCapabilities={["accounts.access"]} />}>
                        <Route path="/accounts/arf-dashboard" element={<AccountsArfDashboardPage />} />
                    </Route>
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Accounts Head"]} requiredCapabilities={["accounts.release_payment"]} />}>
                        <Route path="/accounts/manage-cheques" element={<ManageChequesPage />} />
                    </Route>
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Accounts Head"]} requiredCapabilities={["accounts.access"]} />}>
                        <Route path="/accounts/expense-auditor" element={<ExpenseAuditorPage />} />
                    </Route>

                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Engineer", "Salesman", "Estimation", "Accounts Head", "Technician", "Worker"]} />}>
                        <Route path="/projects" element={<ProjectsPage />} />
                        <Route path="/projects/:id" element={<ProjectDetailsPage />} />
                        <Route path="/offices" element={<OfficesListPage />} />
                        <Route path="/offices/:id" element={<OfficeDetailsPage />} />
                    </Route>

                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Accounts Head"]} />}>
                        <Route path="/hr/employees" element={<EmployeeInfoListPage />} />
                        <Route path="/hr/employees/:id/edit" element={<EmployeeInfoFormPage />} />
                    </Route>
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Site Supervisor", "Accounts Head"]} />}>
                        <Route path="/hr/employees/new" element={<EmployeeInfoFormPage />} />
                    </Route>

                    {/* Enterprise HRM <-> Finance bridge */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Accounts Head", "Accounts Assistant", "Admin", "Manager"]} />}>
                        <Route path="/hr/enterprise-hrm" element={<EnterpriseHrmHubPage />} />
                    </Route>

                    {/* Procurement Flow */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Regional Head", "Site Supervisor", "Procurement Head", "Procurement Executive"]} />}>
                        <Route path="/procurement-flow/dashboard" element={<ProcurementDashboardPage />} />
                        <Route path="/procurement-flow/add-site" element={<AddSitePage />} />
                        <Route path="/procurement-flow/pending-approvals" element={<PendingApprovalsPage />} />
                        <Route path="/procurement-flow/vendors" element={<VendorManagementPage />} />
                        <Route path="/procurement-flow/:id" element={<ProcurementDetailsPage />} />

                        <Route element={<RoleProtectedRoute allowedRoles={["Regional Head", "CEO", "Project Director"]} />}>
                            <Route path="/procurement-flow/regional-approvals" element={<RegionalHeadApprovalsPage />} />
                        </Route>

                        <Route element={<RoleProtectedRoute allowedRoles={["Site Supervisor"]} />}>
                            <Route path="/procurement-flow/create" element={<CreateProcurementPage />} />
                        </Route>

                        <Route element={<RoleProtectedRoute allowedRoles={["Procurement Head"]} />}>
                            <Route path="/procurement-flow/approved" element={<ProcurementApprovedPage />} />
                        </Route>
                        <Route element={<RoleProtectedRoute allowedRoles={["Procurement Executive"]} />}>
                            <Route path="/procurement-flow/pending-procurements" element={<PendingProcurementsPage />} />
                            <Route path="/procurement-flow/completed-procurements" element={<CompletedProcurementsPage />} />
                        </Route>
                    </Route>

                    {/* Store Management Flow */}
                    <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Procurement Executive"]} />}>
                        <Route path="/store/tools" element={<StoreToolsPage />} />
                        <Route path="/store/logs" element={<DailyLogsPage />} />
                        <Route path="/store/logs/new" element={<DailyLogFormPage />} />
                        <Route path="/store/logs/checkin" element={<DailyLogCheckInPage />} />
                        <Route path="/store/inventory" element={<StoreInventoryPage />} />
                    </Route>
                </Route>

                {/* Subscription Finalization Routes (Full Screen, No Sidebar) */}
                <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director"]} />}>
                    <Route path="/subscription/success" element={<SubscriptionSuccessPage />} />
                    <Route path="/subscription/cancel" element={<SubscriptionCancelPage />} />
                </Route>

                {/* Print Routes */}
                <Route element={<RoleProtectedRoute allowedRoles={["CEO", "Project Director", "Engineer", "Salesman", "Estimation", "Accounts Head", "Technician", "Worker"]} />}>
                    <Route path="/dpr/:id/print" element={<DprPrintView />} />
                </Route>
            </Route>

            {/* ===== CUSTOMER PORTAL ===== */}
            <Route element={<ProtectedRoute />}>
                <Route element={<RoleProtectedRoute allowedRoles={["Customer"]} />}>
                    <Route element={<CustomerPortalLayout />}>
                        <Route path="/portal" element={<CustomerPortalDashboardPage />} />
                        <Route path="/portal/invoices" element={<CustomerInvoicesPage />} />
                    </Route>
                </Route>
            </Route>
        </Route>
    )
);

function App() {
    return (
        <AuthProvider>
            <SyncProvider>
                <NotificationProvider>
                    <Suspense
                        fallback={
                            <div className="min-h-screen bg-background text-foreground p-8">
                                <OrderfulPageSkeleton />
                            </div>
                        }
                    >
                        <RouterProvider router={router} />
                    </Suspense>
                    <SyncStatusWidget />
                    <Toaster
                        position="top-right"
                        toastOptions={{
                            className: "bg-card text-foreground border border-border rounded-lg text-sm shadow-sm",
                        }}
                    />
                </NotificationProvider>
            </SyncProvider>
        </AuthProvider>
    );
}

export default App;
