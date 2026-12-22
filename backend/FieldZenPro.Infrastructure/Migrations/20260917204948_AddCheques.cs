using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddCheques : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF COL_LENGTH(N'AmountRequestPayments', N'ChequeId') IS NULL
    ALTER TABLE [AmountRequestPayments] ADD [ChequeId] int NULL;
");

            migrationBuilder.Sql(@"
IF OBJECT_ID(N'Cheques', N'U') IS NULL
CREATE TABLE [Cheques] (
    [Id] int NOT NULL IDENTITY,
    [CreatedAt] datetime2 NOT NULL,
    [UpdatedAt] datetime2 NOT NULL,
    [IsDeleted] bit NOT NULL,
    [ChequeNumber] nvarchar(100) NOT NULL,
    [InitialAmount] decimal(18,2) NOT NULL,
    [PictureUrl] nvarchar(max) NOT NULL,
    [IsActive] bit NOT NULL,
    [TenantId] int NOT NULL,
    CONSTRAINT [PK_Cheques] PRIMARY KEY ([Id])
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AmountRequestPayments_ChequeId' AND object_id = OBJECT_ID(N'AmountRequestPayments'))
    CREATE INDEX [IX_AmountRequestPayments_ChequeId] ON [AmountRequestPayments] ([ChequeId]);
");

            migrationBuilder.Sql(@"
IF OBJECT_ID(N'FK_AmountRequestPayments_Cheques_ChequeId', N'F') IS NULL
AND NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys fk
    INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
    WHERE fk.parent_object_id = OBJECT_ID(N'AmountRequestPayments')
      AND COL_NAME(fk.parent_object_id, fkc.parent_column_id) = N'ChequeId'
)
    ALTER TABLE [AmountRequestPayments] ADD CONSTRAINT [FK_AmountRequestPayments_Cheques_ChequeId] FOREIGN KEY ([ChequeId]) REFERENCES [Cheques] ([Id]) ON DELETE SET NULL;
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_AmountRequestPayments_Cheques_ChequeId",
                table: "AmountRequestPayments");

            migrationBuilder.DropTable(
                name: "Cheques");

            migrationBuilder.DropIndex(
                name: "IX_AmountRequestPayments_ChequeId",
                table: "AmountRequestPayments");

            migrationBuilder.DropColumn(
                name: "ChequeId",
                table: "AmountRequestPayments");
        }
    }
}
