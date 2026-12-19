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
            migrationBuilder.CreateTable(
                name: "HrmFinancialVouchers",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IsDeleted = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    VoucherNumber = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    IdempotencyKey = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: false),
                    EventType = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    HrmCompanyId = table.Column<int>(type: "int", nullable: false),
                    HrmSourceEntityId = table.Column<int>(type: "int", nullable: false),
                    HrmReferenceCode = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: false),
                    PeriodYear = table.Column<int>(type: "int", nullable: true),
                    PeriodMonth = table.Column<int>(type: "int", nullable: true),
                    Currency = table.Column<string>(type: "nvarchar(8)", maxLength: 8, nullable: false),
                    SummaryDescription = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    GrossAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    NetPayableAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    StatutoryLiabilitiesAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    RecoveriesAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    TotalDebit = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    TotalCredit = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    LinkedAmountRequestFormId = table.Column<int>(type: "int", nullable: true),
                    LinkedArfNumber = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: true),
                    LinkedExpenseId = table.Column<int>(type: "int", nullable: true),
                    PaymentStatus = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    DisbursedAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    DisbursedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    PaymentReference = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true),
                    RawPayloadJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HrmFinancialVouchers", x => x.Id);
                    table.ForeignKey(
                        name: "FK_HrmFinancialVouchers_AmountRequestForms_LinkedAmountRequestFormId",
                        column: x => x.LinkedAmountRequestFormId,
                        principalTable: "AmountRequestForms",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_HrmFinancialVouchers_Expenses_LinkedExpenseId",
                        column: x => x.LinkedExpenseId,
                        principalTable: "Expenses",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "HrmTenantConnections",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IsDeleted = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    ProductKey = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    HrmApiBaseUrl = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false),
                    HrmFrontendUrl = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false),
                    HrmCompanyId = table.Column<int>(type: "int", nullable: false),
                    HrmCompanyName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    SharedSecret = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    IsConnected = table.Column<bool>(type: "bit", nullable: false),
                    AutoCreateDisbursementArf = table.Column<bool>(type: "bit", nullable: false),
                    AutoSyncExpensesAndPayslips = table.Column<bool>(type: "bit", nullable: false),
                    ConnectedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    LastSyncedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    LastSyncSummary = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HrmTenantConnections", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "HrmFinancialVoucherLines",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    VoucherId = table.Column<int>(type: "int", nullable: false),
                    AccountCode = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    AccountName = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    AccountCategory = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    CostCenterOrDepartment = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: true),
                    EmployeeName = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: true),
                    Debit = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Credit = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Narration = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true),
                    TenantId = table.Column<int>(type: "int", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HrmFinancialVoucherLines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_HrmFinancialVoucherLines_HrmFinancialVouchers_VoucherId",
                        column: x => x.VoucherId,
                        principalTable: "HrmFinancialVouchers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_HrmFinancialVoucherLines_VoucherId",
                table: "HrmFinancialVoucherLines",
                column: "VoucherId");

            migrationBuilder.CreateIndex(
                name: "IX_HrmFinancialVouchers_LinkedAmountRequestFormId",
                table: "HrmFinancialVouchers",
                column: "LinkedAmountRequestFormId");

            migrationBuilder.CreateIndex(
                name: "IX_HrmFinancialVouchers_LinkedExpenseId",
                table: "HrmFinancialVouchers",
                column: "LinkedExpenseId");

            migrationBuilder.CreateIndex(
                name: "IX_HrmFinancialVouchers_TenantId_IdempotencyKey",
                table: "HrmFinancialVouchers",
                columns: new[] { "TenantId", "IdempotencyKey" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_HrmTenantConnections_TenantId",
                table: "HrmTenantConnections",
                column: "TenantId",
                unique: true,
                filter: "[IsDeleted] = 0");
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
