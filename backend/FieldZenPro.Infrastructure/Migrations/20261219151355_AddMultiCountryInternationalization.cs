using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddMultiCountryInternationalization : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'TenantSettings', N'CountryCode') IS NULL ALTER TABLE [TenantSettings] ADD [CountryCode] nvarchar(8) NOT NULL DEFAULT N'PK';
IF COL_LENGTH(N'Tenants', N'BillingCurrency') IS NULL ALTER TABLE [Tenants] ADD [BillingCurrency] nvarchar(8) NOT NULL DEFAULT N'PKR';
IF COL_LENGTH(N'Tenants', N'CountryCode') IS NULL ALTER TABLE [Tenants] ADD [CountryCode] nvarchar(8) NOT NULL DEFAULT N'PK';
IF COL_LENGTH(N'PlatformInvoices', N'Currency') IS NULL ALTER TABLE [PlatformInvoices] ADD [Currency] nvarchar(8) NOT NULL DEFAULT N'PKR';
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CountryCode",
                table: "TenantSettings");

            migrationBuilder.DropColumn(
                name: "BillingCurrency",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "CountryCode",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "Currency",
                table: "PlatformInvoices");
        }
    }
}
