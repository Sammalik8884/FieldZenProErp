using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddPlatformControlCenter : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'Tenants', N'AiMonthlyQuota') IS NULL ALTER TABLE [Tenants] ADD [AiMonthlyQuota] int NOT NULL DEFAULT 0;
IF COL_LENGTH(N'Tenants', N'AutoSuspendOnOverdue') IS NULL ALTER TABLE [Tenants] ADD [AutoSuspendOnOverdue] bit NOT NULL DEFAULT CAST(0 AS bit);
IF COL_LENGTH(N'Tenants', N'BillingCycle') IS NULL ALTER TABLE [Tenants] ADD [BillingCycle] nvarchar(24) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'City') IS NULL ALTER TABLE [Tenants] ADD [City] nvarchar(120) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'ContactEmail') IS NULL ALTER TABLE [Tenants] ADD [ContactEmail] nvarchar(256) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'ContactPhone') IS NULL ALTER TABLE [Tenants] ADD [ContactPhone] nvarchar(64) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'DeletedAt') IS NULL ALTER TABLE [Tenants] ADD [DeletedAt] datetime2 NULL;
IF COL_LENGTH(N'Tenants', N'EnabledModulesJson') IS NULL ALTER TABLE [Tenants] ADD [EnabledModulesJson] nvarchar(max) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'MonthlyFeePkr') IS NULL ALTER TABLE [Tenants] ADD [MonthlyFeePkr] decimal(18,2) NOT NULL DEFAULT 0.0;
IF COL_LENGTH(N'Tenants', N'Notes') IS NULL ALTER TABLE [Tenants] ADD [Notes] nvarchar(max) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'NtnNumber') IS NULL ALTER TABLE [Tenants] ADD [NtnNumber] nvarchar(64) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'PlanTier') IS NULL ALTER TABLE [Tenants] ADD [PlanTier] nvarchar(40) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'Slug') IS NULL ALTER TABLE [Tenants] ADD [Slug] nvarchar(120) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Tenants', N'SuspendedAt') IS NULL ALTER TABLE [Tenants] ADD [SuspendedAt] datetime2 NULL;
IF COL_LENGTH(N'Tenants', N'SuspensionReason') IS NULL ALTER TABLE [Tenants] ADD [SuspensionReason] nvarchar(max) NULL;

IF OBJECT_ID(N'PlatformAdminSecurities', N'U') IS NULL
CREATE TABLE [PlatformAdminSecurities] (
    [Id] int NOT NULL IDENTITY,
    [Email] nvarchar(256) NOT NULL,
    [ProtectedTotpSecret] nvarchar(max) NOT NULL,
    [TotpConfirmedAt] datetime2 NULL,
    [RecoveryCodeHashesJson] nvarchar(max) NOT NULL,
    [FailedAttempts] int NOT NULL,
    [LockoutUntil] datetime2 NULL,
    [LastLoginAt] datetime2 NULL,
    [CreatedAt] datetime2 NOT NULL,
    CONSTRAINT [PK_PlatformAdminSecurities] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'PlatformAnnouncements', N'U') IS NULL
CREATE TABLE [PlatformAnnouncements] (
    [Id] int NOT NULL IDENTITY,
    [Title] nvarchar(200) NOT NULL,
    [Message] nvarchar(max) NOT NULL,
    [Severity] nvarchar(24) NOT NULL,
    [IsActive] bit NOT NULL,
    [ExpiresAt] datetime2 NULL,
    [CreatedAt] datetime2 NOT NULL,
    CONSTRAINT [PK_PlatformAnnouncements] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'PlatformAuditLogs', N'U') IS NULL
CREATE TABLE [PlatformAuditLogs] (
    [Id] int NOT NULL IDENTITY,
    [ActorEmail] nvarchar(256) NOT NULL,
    [Action] nvarchar(100) NOT NULL,
    [TargetTenantId] int NULL,
    [TargetCompanyName] nvarchar(200) NOT NULL,
    [DetailsJson] nvarchar(max) NOT NULL,
    [IpAddress] nvarchar(64) NULL,
    [CreatedAt] datetime2 NOT NULL,
    CONSTRAINT [PK_PlatformAuditLogs] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'PlatformInvoices', N'U') IS NULL
CREATE TABLE [PlatformInvoices] (
    [Id] int NOT NULL IDENTITY,
    [TenantId] int NOT NULL,
    [InvoiceNumber] nvarchar(40) NOT NULL,
    [PeriodLabel] nvarchar(64) NOT NULL,
    [AmountPkr] decimal(18,2) NOT NULL,
    [Status] nvarchar(24) NOT NULL,
    [DueDate] datetime2 NOT NULL,
    [PaidAt] datetime2 NULL,
    [PaymentMethod] nvarchar(40) NULL,
    [PaymentReference] nvarchar(120) NULL,
    [Notes] nvarchar(max) NULL,
    [CreatedAt] datetime2 NOT NULL,
    CONSTRAINT [PK_PlatformInvoices] PRIMARY KEY ([Id])
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformAdminSecurities_Email' AND object_id = OBJECT_ID(N'PlatformAdminSecurities'))
    CREATE UNIQUE INDEX [IX_PlatformAdminSecurities_Email] ON [PlatformAdminSecurities] ([Email]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformAnnouncements_IsActive_ExpiresAt' AND object_id = OBJECT_ID(N'PlatformAnnouncements'))
    CREATE INDEX [IX_PlatformAnnouncements_IsActive_ExpiresAt] ON [PlatformAnnouncements] ([IsActive], [ExpiresAt]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformAuditLogs_CreatedAt' AND object_id = OBJECT_ID(N'PlatformAuditLogs'))
    CREATE INDEX [IX_PlatformAuditLogs_CreatedAt] ON [PlatformAuditLogs] ([CreatedAt]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformAuditLogs_TargetTenantId' AND object_id = OBJECT_ID(N'PlatformAuditLogs'))
    CREATE INDEX [IX_PlatformAuditLogs_TargetTenantId] ON [PlatformAuditLogs] ([TargetTenantId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformInvoices_InvoiceNumber' AND object_id = OBJECT_ID(N'PlatformInvoices'))
    CREATE UNIQUE INDEX [IX_PlatformInvoices_InvoiceNumber] ON [PlatformInvoices] ([InvoiceNumber]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformInvoices_Status_DueDate' AND object_id = OBJECT_ID(N'PlatformInvoices'))
    CREATE INDEX [IX_PlatformInvoices_Status_DueDate] ON [PlatformInvoices] ([Status], [DueDate]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PlatformInvoices_TenantId' AND object_id = OBJECT_ID(N'PlatformInvoices'))
    CREATE INDEX [IX_PlatformInvoices_TenantId] ON [PlatformInvoices] ([TenantId]);
");

            migrationBuilder.Sql(@"
UPDATE [Tenants]
SET [PlanTier] = CASE WHEN [PlanTier] = N'' THEN N'Growth' ELSE [PlanTier] END,
    [BillingCycle] = CASE WHEN [BillingCycle] = N'' THEN N'Monthly' ELSE [BillingCycle] END,
    [AiMonthlyQuota] = CASE WHEN [AiMonthlyQuota] = 0 THEN 500 ELSE [AiMonthlyQuota] END,
    [EnabledModulesJson] = CASE WHEN [EnabledModulesJson] = N'' THEN N'[""crm"",""quotations"",""work_orders"",""finance_arf"",""inventory_store"",""procurement"",""hr_payroll"",""project_docs"",""compliance"",""ai_copilot""]' ELSE [EnabledModulesJson] END;
");

            migrationBuilder.Sql(@"
UPDATE [Tenants]
SET [PlanTier] = N'Enterprise',
    [AutoSuspendOnOverdue] = 0,
    [AiMonthlyQuota] = 5000,
    [SubscriptionExpiresAt] = CASE WHEN [SubscriptionExpiresAt] < '2035-01-01' THEN '2035-12-31T23:59:59' ELSE [SubscriptionExpiresAt] END,
    [EnabledModulesJson] = N'[""crm"",""quotations"",""work_orders"",""finance_arf"",""inventory_store"",""procurement"",""hr_payroll"",""project_docs"",""compliance"",""ai_copilot""]'
WHERE [Id] = 3;
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlatformAdminSecurities");

            migrationBuilder.DropTable(
                name: "PlatformAnnouncements");

            migrationBuilder.DropTable(
                name: "PlatformAuditLogs");

            migrationBuilder.DropTable(
                name: "PlatformInvoices");

            migrationBuilder.DropColumn(
                name: "AiMonthlyQuota",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "AutoSuspendOnOverdue",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "BillingCycle",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "City",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "ContactEmail",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "ContactPhone",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "DeletedAt",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "EnabledModulesJson",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "MonthlyFeePkr",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "Notes",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "NtnNumber",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "PlanTier",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "Slug",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "SuspendedAt",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "SuspensionReason",
                table: "Tenants");
        }
    }
}
