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
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'SalesInvoices', N'MyTechNtnRef') IS NOT NULL AND COL_LENGTH(N'SalesInvoices', N'CompanyNtnRef') IS NULL
    EXEC sp_rename N'SalesInvoices.MyTechNtnRef', N'CompanyNtnRef', N'COLUMN';
ELSE IF COL_LENGTH(N'SalesInvoices', N'CompanyNtnRef') IS NULL
    ALTER TABLE [SalesInvoices] ADD [CompanyNtnRef] nvarchar(max) NOT NULL DEFAULT N'';

IF COL_LENGTH(N'ArfExceptionRequests', N'MunawarComment') IS NOT NULL AND COL_LENGTH(N'ArfExceptionRequests', N'ApproverComment') IS NULL
    EXEC sp_rename N'ArfExceptionRequests.MunawarComment', N'ApproverComment', N'COLUMN';
ELSE IF COL_LENGTH(N'ArfExceptionRequests', N'ApproverComment') IS NULL
    ALTER TABLE [ArfExceptionRequests] ADD [ApproverComment] nvarchar(max) NULL;
");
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
