using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddEnterpriseHrmFinanceIntegration : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF OBJECT_ID(N'HrmFinancialVouchers', N'U') IS NULL
CREATE TABLE [HrmFinancialVouchers] (
    [Id] int NOT NULL IDENTITY,
    [IsDeleted] bit NOT NULL,
    [CreatedAt] datetime2 NOT NULL,
    [VoucherNumber] nvarchar(40) NOT NULL,
    [IdempotencyKey] nvarchar(160) NOT NULL,
    [EventType] nvarchar(40) NOT NULL,
    [HrmCompanyId] int NOT NULL,
    [HrmSourceEntityId] int NOT NULL,
    [HrmReferenceCode] nvarchar(60) NOT NULL,
    [PeriodYear] int NULL,
    [PeriodMonth] int NULL,
    [Currency] nvarchar(8) NOT NULL,
    [SummaryDescription] nvarchar(500) NOT NULL,
    [GrossAmount] decimal(18,2) NOT NULL,
    [NetPayableAmount] decimal(18,2) NOT NULL,
    [StatutoryLiabilitiesAmount] decimal(18,2) NOT NULL,
    [RecoveriesAmount] decimal(18,2) NOT NULL,
    [TotalDebit] decimal(18,2) NOT NULL,
    [TotalCredit] decimal(18,2) NOT NULL,
    [LinkedAmountRequestFormId] int NULL,
    [LinkedArfNumber] nvarchar(40) NULL,
    [LinkedExpenseId] int NULL,
    [PaymentStatus] nvarchar(40) NOT NULL,
    [DisbursedAmount] decimal(18,2) NOT NULL,
    [DisbursedAt] datetime2 NULL,
    [PaymentReference] nvarchar(300) NULL,
    [RawPayloadJson] nvarchar(max) NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_HrmFinancialVouchers] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_HrmFinancialVouchers_AmountRequestForms_LinkedAmountRequestFormId] FOREIGN KEY ([LinkedAmountRequestFormId]) REFERENCES [AmountRequestForms] ([Id]),
    CONSTRAINT [FK_HrmFinancialVouchers_Expenses_LinkedExpenseId] FOREIGN KEY ([LinkedExpenseId]) REFERENCES [Expenses] ([Id])
);
IF OBJECT_ID(N'HrmTenantConnections', N'U') IS NULL
CREATE TABLE [HrmTenantConnections] (
    [Id] int NOT NULL IDENTITY,
    [IsDeleted] bit NOT NULL,
    [CreatedAt] datetime2 NOT NULL,
    [ProductKey] nvarchar(50) NOT NULL,
    [HrmApiBaseUrl] nvarchar(300) NOT NULL,
    [HrmFrontendUrl] nvarchar(300) NOT NULL,
    [HrmCompanyId] int NOT NULL,
    [HrmCompanyName] nvarchar(200) NOT NULL,
    [SharedSecret] nvarchar(128) NOT NULL,
    [IsConnected] bit NOT NULL,
    [AutoCreateDisbursementArf] bit NOT NULL,
    [AutoSyncExpensesAndPayslips] bit NOT NULL,
    [ConnectedAt] datetime2 NULL,
    [LastSyncedAt] datetime2 NULL,
    [LastSyncSummary] nvarchar(500) NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_HrmTenantConnections] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'HrmFinancialVoucherLines', N'U') IS NULL
CREATE TABLE [HrmFinancialVoucherLines] (
    [Id] int NOT NULL IDENTITY,
    [VoucherId] int NOT NULL,
    [AccountCode] nvarchar(20) NOT NULL,
    [AccountName] nvarchar(120) NOT NULL,
    [AccountCategory] nvarchar(20) NOT NULL,
    [CostCenterOrDepartment] nvarchar(120) NULL,
    [EmployeeName] nvarchar(160) NULL,
    [Debit] decimal(18,2) NOT NULL,
    [Credit] decimal(18,2) NOT NULL,
    [Narration] nvarchar(300) NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_HrmFinancialVoucherLines] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_HrmFinancialVoucherLines_HrmFinancialVouchers_VoucherId] FOREIGN KEY ([VoucherId]) REFERENCES [HrmFinancialVouchers] ([Id]) ON DELETE CASCADE
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_HrmFinancialVoucherLines_VoucherId' AND object_id = OBJECT_ID(N'HrmFinancialVoucherLines'))
    CREATE INDEX [IX_HrmFinancialVoucherLines_VoucherId] ON [HrmFinancialVoucherLines] ([VoucherId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_HrmFinancialVouchers_LinkedAmountRequestFormId' AND object_id = OBJECT_ID(N'HrmFinancialVouchers'))
    CREATE INDEX [IX_HrmFinancialVouchers_LinkedAmountRequestFormId] ON [HrmFinancialVouchers] ([LinkedAmountRequestFormId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_HrmFinancialVouchers_LinkedExpenseId' AND object_id = OBJECT_ID(N'HrmFinancialVouchers'))
    CREATE INDEX [IX_HrmFinancialVouchers_LinkedExpenseId] ON [HrmFinancialVouchers] ([LinkedExpenseId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_HrmFinancialVouchers_TenantId_IdempotencyKey' AND object_id = OBJECT_ID(N'HrmFinancialVouchers'))
    CREATE UNIQUE INDEX [IX_HrmFinancialVouchers_TenantId_IdempotencyKey] ON [HrmFinancialVouchers] ([TenantId], [IdempotencyKey]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_HrmTenantConnections_TenantId' AND object_id = OBJECT_ID(N'HrmTenantConnections'))
    CREATE UNIQUE INDEX [IX_HrmTenantConnections_TenantId] ON [HrmTenantConnections] ([TenantId]) WHERE [IsDeleted] = 0;
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "HrmFinancialVoucherLines");

            migrationBuilder.DropTable(
                name: "HrmTenantConnections");

            migrationBuilder.DropTable(
                name: "HrmFinancialVouchers");
        }
    }
}
