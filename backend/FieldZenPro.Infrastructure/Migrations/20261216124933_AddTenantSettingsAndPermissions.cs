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
            migrationBuilder.CreateTable(
                name: "TenantRolePermissions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    RoleName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Capability = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    IsGranted = table.Column<bool>(type: "bit", nullable: false),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TenantRolePermissions", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "TenantSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    LegalName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    DisplayName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Tagline = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    NtnNumber = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    StrnNumber = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Phone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SecondaryPhone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SupportEmail = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Website = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    HeadOfficeAddress = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    RegionalOfficesJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    LogoUrl = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    HeaderImageUrl = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    FooterImageUrl = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    StampUrl = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    UseLegacyStaticLetterhead = table.Column<bool>(type: "bit", nullable: false),
                    SignatoryName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SignatoryTitle = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SignatoryPhone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SignatoryEmail = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    EstimationSignatoryName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    EstimationSignatoryTitle = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    EstimationSignatoryPhone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    EstimationSignatoryEmail = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    InvoiceIssuerName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    InvoiceIssuerEmail = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PrimaryBankName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PrimaryBankAccountTitle = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PrimaryBankIban = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SecondaryBankName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SecondaryBankAccountTitle = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SecondaryBankIban = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    MonthlyReportEmails = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Currency = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    TimeZone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    DefaultGstPercent = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    DefaultProvincialTaxPercent = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    DefaultIncomeTaxPercent = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    QuotationPrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    InvoicePrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    EmployeePrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ArfPrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PoPrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    WorkOrderPrefix = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    WorkflowRulesJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TenantSettings", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "UserPermissions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    UserId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    Capability = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    IsGranted = table.Column<bool>(type: "bit", nullable: false),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserPermissions", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TenantRolePermissions_TenantId_RoleName_Capability",
                table: "TenantRolePermissions",
                columns: new[] { "TenantId", "RoleName", "Capability" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_TenantSettings_TenantId",
                table: "TenantSettings",
                column: "TenantId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UserPermissions_TenantId_UserId_Capability",
                table: "UserPermissions",
                columns: new[] { "TenantId", "UserId", "Capability" },
                unique: true);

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
