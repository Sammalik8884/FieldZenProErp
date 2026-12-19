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
            migrationBuilder.AddColumn<string>(
                name: "CountryCode",
                table: "TenantSettings",
                type: "nvarchar(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "PK");

            migrationBuilder.AddColumn<string>(
                name: "BillingCurrency",
                table: "Tenants",
                type: "nvarchar(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "PKR");

            migrationBuilder.AddColumn<string>(
                name: "CountryCode",
                table: "Tenants",
                type: "nvarchar(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "PK");

            migrationBuilder.AddColumn<string>(
                name: "Currency",
                table: "PlatformInvoices",
                type: "nvarchar(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "PKR");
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
