using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddShowStampToQuotation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "ShowStamp",
                table: "Quotations",
                type: "bit",
                nullable: false,
                defaultValue: false);

            // Idempotent: 20260829132611_AddArfReturnsAndDebt already creates ArfReturns with IsDebt.
            migrationBuilder.Sql("IF COL_LENGTH('ArfReturns', 'IsDebt') IS NULL ALTER TABLE [ArfReturns] ADD [IsDebt] bit NOT NULL DEFAULT CAST(0 AS bit);");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ShowStamp",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "IsDebt",
                table: "ArfReturns");
        }
    }
}
