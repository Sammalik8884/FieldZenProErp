using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddTenantSettingsAndPermissions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF OBJECT_ID(N'TenantRolePermissions', N'U') IS NULL
CREATE TABLE [TenantRolePermissions] (
    [Id] int NOT NULL IDENTITY,
    [RoleName] nvarchar(64) NOT NULL,
    [Capability] nvarchar(64) NOT NULL,
    [IsGranted] bit NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_TenantRolePermissions] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'TenantSettings', N'U') IS NULL
CREATE TABLE [TenantSettings] (
    [Id] int NOT NULL IDENTITY,
    [LegalName] nvarchar(max) NOT NULL,
    [DisplayName] nvarchar(max) NOT NULL,
    [Tagline] nvarchar(max) NOT NULL,
    [NtnNumber] nvarchar(max) NOT NULL,
    [StrnNumber] nvarchar(max) NOT NULL,
    [Phone] nvarchar(max) NOT NULL,
    [SecondaryPhone] nvarchar(max) NOT NULL,
    [SupportEmail] nvarchar(max) NOT NULL,
    [Website] nvarchar(max) NOT NULL,
    [HeadOfficeAddress] nvarchar(max) NOT NULL,
    [RegionalOfficesJson] nvarchar(max) NOT NULL,
    [LogoUrl] nvarchar(max) NULL,
    [HeaderImageUrl] nvarchar(max) NULL,
    [FooterImageUrl] nvarchar(max) NULL,
    [StampUrl] nvarchar(max) NULL,
    [UseLegacyStaticLetterhead] bit NOT NULL,
    [SignatoryName] nvarchar(max) NOT NULL,
    [SignatoryTitle] nvarchar(max) NOT NULL,
    [SignatoryPhone] nvarchar(max) NOT NULL,
    [SignatoryEmail] nvarchar(max) NOT NULL,
    [EstimationSignatoryName] nvarchar(max) NOT NULL,
    [EstimationSignatoryTitle] nvarchar(max) NOT NULL,
    [EstimationSignatoryPhone] nvarchar(max) NOT NULL,
    [EstimationSignatoryEmail] nvarchar(max) NOT NULL,
    [InvoiceIssuerName] nvarchar(max) NOT NULL,
    [InvoiceIssuerEmail] nvarchar(max) NOT NULL,
    [PrimaryBankName] nvarchar(max) NOT NULL,
    [PrimaryBankAccountTitle] nvarchar(max) NOT NULL,
    [PrimaryBankIban] nvarchar(max) NOT NULL,
    [SecondaryBankName] nvarchar(max) NOT NULL,
    [SecondaryBankAccountTitle] nvarchar(max) NOT NULL,
    [SecondaryBankIban] nvarchar(max) NOT NULL,
    [MonthlyReportEmails] nvarchar(max) NOT NULL,
    [Currency] nvarchar(max) NOT NULL,
    [TimeZone] nvarchar(max) NOT NULL,
    [DefaultGstPercent] decimal(18,2) NOT NULL,
    [DefaultProvincialTaxPercent] decimal(18,2) NOT NULL,
    [DefaultIncomeTaxPercent] decimal(18,2) NOT NULL,
    [QuotationPrefix] nvarchar(max) NOT NULL,
    [InvoicePrefix] nvarchar(max) NOT NULL,
    [EmployeePrefix] nvarchar(max) NOT NULL,
    [ArfPrefix] nvarchar(max) NOT NULL,
    [PoPrefix] nvarchar(max) NOT NULL,
    [WorkOrderPrefix] nvarchar(max) NOT NULL,
    [WorkflowRulesJson] nvarchar(max) NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_TenantSettings] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'UserPermissions', N'U') IS NULL
CREATE TABLE [UserPermissions] (
    [Id] int NOT NULL IDENTITY,
    [UserId] nvarchar(450) NOT NULL,
    [Capability] nvarchar(64) NOT NULL,
    [IsGranted] bit NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_UserPermissions] PRIMARY KEY ([Id])
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_TenantRolePermissions_TenantId_RoleName_Capability' AND object_id = OBJECT_ID(N'TenantRolePermissions'))
    CREATE UNIQUE INDEX [IX_TenantRolePermissions_TenantId_RoleName_Capability] ON [TenantRolePermissions] ([TenantId], [RoleName], [Capability]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_TenantSettings_TenantId' AND object_id = OBJECT_ID(N'TenantSettings'))
    CREATE UNIQUE INDEX [IX_TenantSettings_TenantId] ON [TenantSettings] ([TenantId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_UserPermissions_TenantId_UserId_Capability' AND object_id = OBJECT_ID(N'UserPermissions'))
    CREATE UNIQUE INDEX [IX_UserPermissions_TenantId_UserId_Capability] ON [UserPermissions] ([TenantId], [UserId], [Capability]);
");

            // 1. Normalize legacy SiteDocuments category names
            migrationBuilder.Sql(@"
UPDATE [SiteDocuments]
SET [DocumentType] = N'Letters/Communication'
WHERE [DocumentType] IN (N'Letters/Communication By Mytech', N'Letters/Communication By FieldZenPro');
");

            // 2. Seed Tenant 3 (MyTech Engineering) historical branding, prefixes, bank details, workflow routing & user capabilities
            migrationBuilder.Sql(@"
IF EXISTS (SELECT 1 FROM [Tenants] WHERE [Id] = 3)
BEGIN
    IF NOT EXISTS (SELECT 1 FROM [TenantSettings] WHERE [TenantId] = 3)
    BEGIN
        INSERT INTO [TenantSettings] (
            [TenantId], [LegalName], [DisplayName], [Tagline], [NtnNumber], [StrnNumber],
            [Phone], [SecondaryPhone], [SupportEmail], [Website], [HeadOfficeAddress], [RegionalOfficesJson],
            [UseLegacyStaticLetterhead],
            [SignatoryName], [SignatoryTitle], [SignatoryPhone], [SignatoryEmail],
            [EstimationSignatoryName], [EstimationSignatoryTitle], [EstimationSignatoryPhone], [EstimationSignatoryEmail],
            [InvoiceIssuerName], [InvoiceIssuerEmail],
            [PrimaryBankName], [PrimaryBankAccountTitle], [PrimaryBankIban],
            [SecondaryBankName], [SecondaryBankAccountTitle], [SecondaryBankIban],
            [MonthlyReportEmails], [Currency], [TimeZone],
            [DefaultGstPercent], [DefaultProvincialTaxPercent], [DefaultIncomeTaxPercent],
            [QuotationPrefix], [InvoicePrefix], [EmployeePrefix], [ArfPrefix], [PoPrefix], [WorkOrderPrefix],
            [WorkflowRulesJson]
        )
        VALUES (
            3,
            N'MY TECH ENGINEERING COMPANY (PVT) LTD.',
            N'MyTech Engineering',
            N'Industrial & Commercial Solutions',
            N'7600035-3',
            N'0408990001131',
            N'+92-81-2844718',
            N'+92-300-9233273',
            N'info@mytecheng.com',
            N'www.mytecheng.com',
            N'Office# 301, 3rd Floor, Munawar Centre, Jinnah Road, Quetta',
            N'[]',
            1,
            N'Mr. Munawar Hasan', N'Director Sales & Projects', N'+92-300-9233273', N'munawar.hasan@mytecheng.com',
            N'Engr. Muhammad Huzefa', N'Estimation & Design Engineer', N'+92-306-7666644', N'm.huzefa@mytecheng.com',
            N'Ahmed Faisal', N'ahmed.faisal@mytecheng.com',
            N'United Bank Limited (UBL)', N'MY TECH ENGINEERING COMPANY', N'PK51 UNIL 0109-000290402836',
            N'MEEZAN BANK LIMITED', N'MY TECH ENGINEERING COMPANY PVT LTD.', N'PK45MEZN0001190102659738',
            N'munawar.hasan@mytecheng.com',
            N'PKR', N'Asia/Karachi',
            18.00, 16.00, 0.00,
            N'MTQ', N'MTI-A', N'MTEC EN', N'ARF', N'PO', N'JOB',
            N'{""CeoEmails"":[""munawar.hasan@mytecheng.com""],""DirectorEmails"":[""shahbaz.ali@mytecheng.com""],""AccountsNotifyEmails"":[""faisal.ghani@mytecheng.com"",""abdul.majeed@mytecheng.com"",""asma@mytecheng.com""],""EstimationLeadEmails"":[""m.huzefa@mytecheng.com"",""ali.azeem@mytecheng.com""],""SubmitterApproverMap"":{""riffat.nazir@mytecheng.com"":""ali.azeem@mytecheng.com""}}'
        );
    END

    INSERT INTO [UserPermissions] ([TenantId], [UserId], [Capability], [IsGranted])
    SELECT 3, u.[Id], g.[Cap], 1
    FROM [AspNetUsers] u
    INNER JOIN (VALUES
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'ceo.override'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'director.approve'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'accounts.access'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'accounts.release_payment'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'quotations.approve'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'supply_quotations.access'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'products.manage'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'sales.team_view'),
        (N'MUNAWAR.HASAN@MYTECHENG.COM', N'settings.manage'),
        (N'SHAHBAZ.ALI@MYTECHENG.COM', N'director.approve'),
        (N'SHAHBAZ.ALI@MYTECHENG.COM', N'accounts.access'),
        (N'SHAHBAZ.ALI@MYTECHENG.COM', N'quotations.approve'),
        (N'SHAHBAZ.ALI@MYTECHENG.COM', N'sales.team_view'),
        (N'SHAHBAZ.ALI@MYTECHENG.COM', N'settings.manage'),
        (N'FAISAL.GHANI@MYTECHENG.COM', N'accounts.access'),
        (N'FAISAL.GHANI@MYTECHENG.COM', N'accounts.release_payment'),
        (N'ABDUL.MAJEED@MYTECHENG.COM', N'accounts.access'),
        (N'ABDUL.MAJEED@MYTECHENG.COM', N'accounts.release_payment'),
        (N'ASMA@MYTECHENG.COM', N'accounts.access'),
        (N'ASMA@MYTECHENG.COM', N'accounts.release_payment'),
        (N'M.HUZEFA@MYTECHENG.COM', N'quotations.approve'),
        (N'M.HUZEFA@MYTECHENG.COM', N'products.manage'),
        (N'M.HUZEFA@MYTECHENG.COM', N'supply_quotations.access'),
        (N'ALI.AZEEM@MYTECHENG.COM', N'quotations.approve'),
        (N'AHMED.FAISAL@MYTECHENG.COM', N'supply_quotations.access'),
        (N'KALEEMULLAH@MYTECHENG.COM', N'supply_quotations.access'),
        (N'KALEEMMULLAH@MYTECHENG.COM', N'supply_quotations.access'),
        (N'TAHIR.SHAREEF@MYTECHENG.COM', N'sales.team_view')
    ) AS g([Email], [Cap]) ON u.[NormalizedEmail] = g.[Email]
    WHERE u.[TenantId] = 3
      AND NOT EXISTS (
          SELECT 1 FROM [UserPermissions] up
          WHERE up.[TenantId] = 3 AND up.[UserId] = u.[Id] AND up.[Capability] = g.[Cap]
      );

    -- Also preserve full capabilities for owner accounts inside Tenant 3
    INSERT INTO [UserPermissions] ([TenantId], [UserId], [Capability], [IsGranted])
    SELECT 3, u.[Id], c.[Cap], 1
    FROM [AspNetUsers] u
    CROSS JOIN (VALUES
        (N'ceo.override'), (N'director.approve'), (N'accounts.access'), (N'accounts.release_payment'),
        (N'quotations.approve'), (N'supply_quotations.access'), (N'products.manage'), (N'sales.team_view'), (N'settings.manage')
    ) AS c([Cap])
    WHERE u.[TenantId] = 3
      AND u.[NormalizedEmail] LIKE N'USAMAMALIKWORK%@GMAIL.COM'
      AND NOT EXISTS (
          SELECT 1 FROM [UserPermissions] up
          WHERE up.[TenantId] = 3 AND up.[UserId] = u.[Id] AND up.[Capability] = c.[Cap]
      );
END

-- 3. Seed neutral defaults for any other pre-existing companies
INSERT INTO [TenantSettings] (
    [TenantId], [LegalName], [DisplayName], [Tagline], [NtnNumber], [StrnNumber],
    [Phone], [SecondaryPhone], [SupportEmail], [Website], [HeadOfficeAddress], [RegionalOfficesJson],
    [UseLegacyStaticLetterhead],
    [SignatoryName], [SignatoryTitle], [SignatoryPhone], [SignatoryEmail],
    [EstimationSignatoryName], [EstimationSignatoryTitle], [EstimationSignatoryPhone], [EstimationSignatoryEmail],
    [InvoiceIssuerName], [InvoiceIssuerEmail],
    [PrimaryBankName], [PrimaryBankAccountTitle], [PrimaryBankIban],
    [SecondaryBankName], [SecondaryBankAccountTitle], [SecondaryBankIban],
    [MonthlyReportEmails], [Currency], [TimeZone],
    [DefaultGstPercent], [DefaultProvincialTaxPercent], [DefaultIncomeTaxPercent],
    [QuotationPrefix], [InvoicePrefix], [EmployeePrefix], [ArfPrefix], [PoPrefix], [WorkOrderPrefix],
    [WorkflowRulesJson]
)
SELECT
    t.[Id], t.[CompanyName], t.[CompanyName], N'Engineering & Field Operations', N'', N'',
    N'', N'', N'', N'', N'', N'[]',
    0,
    N'', N'', N'', N'',
    N'', N'', N'', N'',
    N'', N'',
    N'', N'', N'',
    N'', N'', N'',
    N'', N'PKR', N'Asia/Karachi',
    18.00, 16.00, 0.00,
    N'QT', N'INV-', N'EMP', N'ARF', N'PO', N'JOB',
    N'{}'
FROM [Tenants] t
WHERE t.[Id] <> 3
  AND NOT EXISTS (SELECT 1 FROM [TenantSettings] ts WHERE ts.[TenantId] = t.[Id]);
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TenantRolePermissions");

            migrationBuilder.DropTable(
                name: "TenantSettings");

            migrationBuilder.DropTable(
                name: "UserPermissions");
        }
    }
}
