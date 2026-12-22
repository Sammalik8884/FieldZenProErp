using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddConcurrencyNumberingAndSeatLimits : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'WorkOrders', N'RowVersion') IS NULL ALTER TABLE [WorkOrders] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'WorkOrderChecklistResults', N'RowVersion') IS NULL ALTER TABLE [WorkOrderChecklistResults] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Warehouses', N'RowVersion') IS NULL ALTER TABLE [Warehouses] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'VisitPhotos', N'RowVersion') IS NULL ALTER TABLE [VisitPhotos] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Vendors', N'RowVersion') IS NULL ALTER TABLE [Vendors] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'VehicleTravelForms', N'RowVersion') IS NULL ALTER TABLE [VehicleTravelForms] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'VehicleTravelFormAttachments', N'RowVersion') IS NULL ALTER TABLE [VehicleTravelFormAttachments] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'TimeLogs', N'RowVersion') IS NULL ALTER TABLE [TimeLogs] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'TermsAndConditionsTemplates', N'RowVersion') IS NULL ALTER TABLE [TermsAndConditionsTemplates] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Tenants', N'MaxSessionsPerUser') IS NULL ALTER TABLE [Tenants] ADD [MaxSessionsPerUser] int NOT NULL DEFAULT 0;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'Tenants', N'MaxUsers') IS NULL ALTER TABLE [Tenants] ADD [MaxUsers] int NOT NULL DEFAULT 0;
IF COL_LENGTH(N'SystemRegions', N'RowVersion') IS NULL ALTER TABLE [SystemRegions] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SystemFailures', N'RowVersion') IS NULL ALTER TABLE [SystemFailures] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SupplyQuotations', N'RowVersion') IS NULL ALTER TABLE [SupplyQuotations] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SupplyQuotationItems', N'RowVersion') IS NULL ALTER TABLE [SupplyQuotationItems] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'stockTransfers', N'RowVersion') IS NULL ALTER TABLE [stockTransfers] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'stockTransferItems', N'RowVersion') IS NULL ALTER TABLE [stockTransferItems] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'StockAdjustments', N'RowVersion') IS NULL ALTER TABLE [StockAdjustments] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SiteVisits', N'RowVersion') IS NULL ALTER TABLE [SiteVisits] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Sites', N'RowVersion') IS NULL ALTER TABLE [Sites] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'SiteDocuments', N'RowVersion') IS NULL ALTER TABLE [SiteDocuments] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SalesLeads', N'RowVersion') IS NULL ALTER TABLE [SalesLeads] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SalesInvoices', N'RowVersion') IS NULL ALTER TABLE [SalesInvoices] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'SalesInvoiceItems', N'RowVersion') IS NULL ALTER TABLE [SalesInvoiceItems] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Rooms', N'RowVersion') IS NULL ALTER TABLE [Rooms] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'QuotationsItem', N'RowVersion') IS NULL ALTER TABLE [QuotationsItem] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'QuotationSettings', N'RowVersion') IS NULL ALTER TABLE [QuotationSettings] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Quotations', N'RowVersion') IS NULL ALTER TABLE [Quotations] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'PurchaseOrders', N'RowVersion') IS NULL ALTER TABLE [PurchaseOrders] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'PurchaseOrderItems', N'RowVersion') IS NULL ALTER TABLE [PurchaseOrderItems] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'ProjectSpotCheckSites', N'RowVersion') IS NULL ALTER TABLE [ProjectSpotCheckSites] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ProjectSpotCheckSiteItems', N'RowVersion') IS NULL ALTER TABLE [ProjectSpotCheckSiteItems] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ProcurementVendors', N'RowVersion') IS NULL ALTER TABLE [ProcurementVendors] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ProcurementRequests', N'RowVersion') IS NULL ALTER TABLE [ProcurementRequests] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ProcurementRequestItems', N'RowVersion') IS NULL ALTER TABLE [ProcurementRequestItems] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'ProcurementQuotes', N'RowVersion') IS NULL ALTER TABLE [ProcurementQuotes] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ProcurementQuoteItems', N'RowVersion') IS NULL ALTER TABLE [ProcurementQuoteItems] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Payslips', N'RowVersion') IS NULL ALTER TABLE [Payslips] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'PayrollEntries', N'RowVersion') IS NULL ALTER TABLE [PayrollEntries] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'PaymentTransactions', N'RowVersion') IS NULL ALTER TABLE [PaymentTransactions] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'Offices', N'RowVersion') IS NULL ALTER TABLE [Offices] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'JobEvidences', N'RowVersion') IS NULL ALTER TABLE [JobEvidences] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Invoices', N'RowVersion') IS NULL ALTER TABLE [Invoices] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'InvoiceItem', N'RowVersion') IS NULL ALTER TABLE [InvoiceItem] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'InventoryStocks', N'RowVersion') IS NULL ALTER TABLE [InventoryStocks] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'InspectionQuestions', N'RowVersion') IS NULL ALTER TABLE [InspectionQuestions] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Floors', N'RowVersion') IS NULL ALTER TABLE [Floors] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Expenses', N'RowVersion') IS NULL ALTER TABLE [Expenses] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ExpenseItems', N'RowVersion') IS NULL ALTER TABLE [ExpenseItems] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'EmployeeProfiles', N'RowVersion') IS NULL ALTER TABLE [EmployeeProfiles] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'EmployeeInfos', N'RowVersion') IS NULL ALTER TABLE [EmployeeInfos] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'DocumentSignatures', N'RowVersion') IS NULL ALTER TABLE [DocumentSignatures] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Customers', N'RowVersion') IS NULL ALTER TABLE [Customers] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Contracts', N'RowVersion') IS NULL ALTER TABLE [Contracts] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ContractItems', N'RowVersion') IS NULL ALTER TABLE [ContractItems] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'Cheques', N'RowVersion') IS NULL ALTER TABLE [Cheques] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Buildings', N'RowVersion') IS NULL ALTER TABLE [Buildings] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'BankAccounts', N'RowVersion') IS NULL ALTER TABLE [BankAccounts] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'AuditLogs', N'RowVersion') IS NULL ALTER TABLE [AuditLogs] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'Assets', N'RowVersion') IS NULL ALTER TABLE [Assets] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF COL_LENGTH(N'ArfReturns', N'RowVersion') IS NULL ALTER TABLE [ArfReturns] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ApplicationForms', N'RowVersion') IS NULL ALTER TABLE [ApplicationForms] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'ApplicationFormAttachments', N'RowVersion') IS NULL ALTER TABLE [ApplicationFormAttachments] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'AmountRequestPayments', N'RowVersion') IS NULL ALTER TABLE [AmountRequestPayments] ADD [RowVersion] rowversion NOT NULL;
IF COL_LENGTH(N'AmountRequestForms', N'RowVersion') IS NULL ALTER TABLE [AmountRequestForms] ADD [RowVersion] rowversion NOT NULL;
");

            migrationBuilder.Sql(@"
IF OBJECT_ID(N'DocumentSequences', N'U') IS NULL
CREATE TABLE [DocumentSequences] (
    [TenantId] int NOT NULL,
    [DocType] nvarchar(32) NOT NULL,
    [Period] nvarchar(16) NOT NULL,
    [NextValue] bigint NOT NULL,
    CONSTRAINT [PK_DocumentSequences] PRIMARY KEY ([TenantId], [DocType], [Period])
);
");

            // MyTech (tenant 3) must never be constrained by the new seat/session limits.
            migrationBuilder.Sql(@"
UPDATE [Tenants] SET [MaxUsers] = 25 WHERE [MaxUsers] = 0;
UPDATE [Tenants] SET [MaxSessionsPerUser] = 3 WHERE [MaxSessionsPerUser] = 0;
UPDATE [Tenants] SET [MaxUsers] = 500, [MaxSessionsPerUser] = 5 WHERE [Id] = 3;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DocumentSequences");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "WorkOrders");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "WorkOrderChecklistResults");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Warehouses");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "VisitPhotos");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Vendors");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "VehicleTravelForms");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "VehicleTravelFormAttachments");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "TimeLogs");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "TermsAndConditionsTemplates");

            migrationBuilder.DropColumn(
                name: "MaxSessionsPerUser",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "MaxUsers",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SystemRegions");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SystemFailures");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SupplyQuotations");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SupplyQuotationItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "stockTransfers");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "stockTransferItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "StockAdjustments");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SiteVisits");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Sites");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SiteDocuments");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SalesLeads");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SalesInvoices");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "SalesInvoiceItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Rooms");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "QuotationsItem");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "QuotationSettings");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "PurchaseOrders");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "PurchaseOrderItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProjectSpotCheckSites");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProjectSpotCheckSiteItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProcurementVendors");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProcurementRequests");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProcurementRequestItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProcurementQuotes");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ProcurementQuoteItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Payslips");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "PayrollEntries");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "PaymentTransactions");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Offices");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "JobEvidences");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "InvoiceItem");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "InspectionQuestions");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Floors");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Expenses");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ExpenseItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "EmployeeProfiles");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "EmployeeInfos");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "DocumentSignatures");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Customers");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Contracts");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ContractItems");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Cheques");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "BankAccounts");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "AuditLogs");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "Assets");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ArfReturns");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ApplicationForms");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "ApplicationFormAttachments");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "AmountRequestPayments");

            migrationBuilder.DropColumn(
                name: "RowVersion",
                table: "AmountRequestForms");
        }
    }
}
