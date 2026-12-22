using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddChequeBankFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'Cheques', N'AccountName') IS NULL
    ALTER TABLE [Cheques] ADD [AccountName] nvarchar(150) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Cheques', N'AccountNumber') IS NULL
    ALTER TABLE [Cheques] ADD [AccountNumber] nvarchar(50) NOT NULL DEFAULT N'';
IF COL_LENGTH(N'Cheques', N'BankName') IS NULL
    ALTER TABLE [Cheques] ADD [BankName] nvarchar(150) NOT NULL DEFAULT N'';
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AccountName",
                table: "Cheques");

            migrationBuilder.DropColumn(
                name: "AccountNumber",
                table: "Cheques");

            migrationBuilder.DropColumn(
                name: "BankName",
                table: "Cheques");
        }
    }
}
