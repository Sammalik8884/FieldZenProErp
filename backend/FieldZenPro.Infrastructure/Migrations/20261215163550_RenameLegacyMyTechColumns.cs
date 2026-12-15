using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class RenameLegacyMyTechColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "MyTechNtnRef",
                table: "SalesInvoices",
                newName: "CompanyNtnRef");

            migrationBuilder.RenameColumn(
                name: "MunawarComment",
                table: "ArfExceptionRequests",
                newName: "ApproverComment");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "CompanyNtnRef",
                table: "SalesInvoices",
                newName: "MyTechNtnRef");

            migrationBuilder.RenameColumn(
                name: "ApproverComment",
                table: "ArfExceptionRequests",
                newName: "MunawarComment");
        }
    }
}
