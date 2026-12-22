using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddInvoiceTypeAndItemReference : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'SalesInvoices', N'InvoiceType') IS NULL
    ALTER TABLE [SalesInvoices] ADD [InvoiceType] nvarchar(max) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'SalesInvoiceItems', N'ItemReferenceNumber') IS NULL
    ALTER TABLE [SalesInvoiceItems] ADD [ItemReferenceNumber] nvarchar(max) NOT NULL DEFAULT N'';
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "InvoiceType",
                table: "SalesInvoices");

            migrationBuilder.DropColumn(
                name: "ItemReferenceNumber",
                table: "SalesInvoiceItems");
        }
    }
}
