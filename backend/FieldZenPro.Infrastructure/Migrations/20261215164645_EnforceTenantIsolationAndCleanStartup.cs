using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class EnforceTenantIsolationAndCleanStartup : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "SiteToolStocks",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "SalesMeetingReminders",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "ProjectTechnicalHandoverAttachments",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "Notifications",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "MomAttendees",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "MomAttachments",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "MeetingMinutesExecutionAttendees",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "MeetingMinutesExecutionAttachments",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "MaterialReceivingItems",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "IncidentRecordItems",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "ChecklistQuestions",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "TenantId",
                table: "ArfExceptionRequests",
                type: "int",
                nullable: false,
                defaultValue: 0);

            // Store* sync columns: 20260622180000_AddSyncFieldsToStoreEntities has no [Migration] metadata, so fresh databases never got
            // them (production got them from the old startup script). Idempotent, and in its OWN batch so the backfill below compiles.
            migrationBuilder.Sql(@"
IF COL_LENGTH('StoreTools', 'TenantId') IS NULL ALTER TABLE [StoreTools] ADD [TenantId] int NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreTools', 'IsDeleted') IS NULL ALTER TABLE [StoreTools] ADD [IsDeleted] bit NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreTools', 'UpdatedAt') IS NULL ALTER TABLE [StoreTools] ADD [UpdatedAt] datetime2 NOT NULL DEFAULT '2000-01-01T00:00:00.0000000';

IF COL_LENGTH('StoreDailyLogs', 'TenantId') IS NULL ALTER TABLE [StoreDailyLogs] ADD [TenantId] int NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreDailyLogs', 'IsDeleted') IS NULL ALTER TABLE [StoreDailyLogs] ADD [IsDeleted] bit NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreDailyLogs', 'UpdatedAt') IS NULL ALTER TABLE [StoreDailyLogs] ADD [UpdatedAt] datetime2 NOT NULL DEFAULT '2000-01-01T00:00:00.0000000';

IF COL_LENGTH('StoreDailyLogItems', 'TenantId') IS NULL ALTER TABLE [StoreDailyLogItems] ADD [TenantId] int NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreDailyLogItems', 'IsDeleted') IS NULL ALTER TABLE [StoreDailyLogItems] ADD [IsDeleted] bit NOT NULL DEFAULT 0;
IF COL_LENGTH('StoreDailyLogItems', 'UpdatedAt') IS NULL ALTER TABLE [StoreDailyLogItems] ADD [UpdatedAt] datetime2 NOT NULL DEFAULT '2000-01-01T00:00:00.0000000';
");
            // ── Backfill: every pre-existing row inherits the company of its parent (idempotent: only TenantId = 0) ──
            migrationBuilder.Sql(@"
UPDATE n SET n.TenantId = u.TenantId FROM Notifications n JOIN AspNetUsers u ON n.UserId = u.Id WHERE n.TenantId = 0;
UPDATE r SET r.TenantId = u.TenantId FROM SalesMeetingReminders r JOIN AspNetUsers u ON r.SalesmanUserId = u.Id WHERE r.TenantId = 0;
UPDATE sts SET sts.TenantId = s.TenantId FROM SiteToolStocks sts JOIN Sites s ON sts.SiteId = s.Id WHERE sts.TenantId = 0;
UPDATE cq SET cq.TenantId = c.TenantId FROM ChecklistQuestions cq JOIN Categories c ON cq.CategoryId = c.Id WHERE cq.TenantId = 0;
UPDATE a SET a.TenantId = u.TenantId FROM ArfExceptionRequests a JOIN AspNetUsers u ON UPPER(a.EmployeeEmail) = u.NormalizedEmail WHERE a.TenantId = 0;
UPDATE i SET i.TenantId = f.TenantId FROM MaterialReceivingItems i JOIN MaterialReceivingForms f ON i.MaterialReceivingFormId = f.Id WHERE i.TenantId = 0;
UPDATE x SET x.TenantId = m.TenantId FROM MomAttendees x JOIN MomMeetings m ON x.MomMeetingId = m.Id WHERE x.TenantId = 0;
UPDATE x SET x.TenantId = m.TenantId FROM MomAttachments x JOIN MomMeetings m ON x.MomMeetingId = m.Id WHERE x.TenantId = 0;
UPDATE x SET x.TenantId = m.TenantId FROM MeetingMinutesExecutionAttendees x JOIN MeetingMinutesExecutions m ON x.MeetingMinutesExecutionId = m.Id WHERE x.TenantId = 0;
UPDATE x SET x.TenantId = m.TenantId FROM MeetingMinutesExecutionAttachments x JOIN MeetingMinutesExecutions m ON x.MeetingMinutesExecutionId = m.Id WHERE x.TenantId = 0;
UPDATE x SET x.TenantId = h.TenantId FROM ProjectTechnicalHandoverAttachments x JOIN ProjectTechnicalHandovers h ON x.ProjectTechnicalHandoverId = h.Id WHERE x.TenantId = 0;
UPDATE x SET x.TenantId = r.TenantId FROM IncidentRecordItems x JOIN IncidentRecords r ON x.IncidentRecordId = r.Id WHERE x.TenantId = 0;

-- Rows whose parent could not be resolved belong to the original (single) customer, MyTech = tenant 3, when it exists.
IF EXISTS (SELECT 1 FROM Tenants WHERE Id = 3)
BEGIN
    UPDATE Notifications SET TenantId = 3 WHERE TenantId = 0;
    UPDATE SalesMeetingReminders SET TenantId = 3 WHERE TenantId = 0;
    UPDATE SiteToolStocks SET TenantId = 3 WHERE TenantId = 0;
    UPDATE ChecklistQuestions SET TenantId = 3 WHERE TenantId = 0;
    UPDATE ArfExceptionRequests SET TenantId = 3 WHERE TenantId = 0;
    UPDATE MaterialReceivingItems SET TenantId = 3 WHERE TenantId = 0;
    UPDATE MomAttendees SET TenantId = 3 WHERE TenantId = 0;
    UPDATE MomAttachments SET TenantId = 3 WHERE TenantId = 0;
    UPDATE MeetingMinutesExecutionAttendees SET TenantId = 3 WHERE TenantId = 0;
    UPDATE MeetingMinutesExecutionAttachments SET TenantId = 3 WHERE TenantId = 0;
    UPDATE ProjectTechnicalHandoverAttachments SET TenantId = 3 WHERE TenantId = 0;
    UPDATE IncidentRecordItems SET TenantId = 3 WHERE TenantId = 0;
    -- Legacy rows created by the old startup script with no company.
    UPDATE StoreTools SET TenantId = 3 WHERE TenantId = 0;
    UPDATE StoreDailyLogs SET TenantId = 3 WHERE TenantId = 0;
    UPDATE StoreDailyLogItems SET TenantId = 3 WHERE TenantId = 0;
END");
            migrationBuilder.CreateIndex(
                name: "IX_SiteToolStocks_TenantId",
                table: "SiteToolStocks",
                column: "TenantId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_SiteToolStocks_TenantId",
                table: "SiteToolStocks");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "SiteToolStocks");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "SalesMeetingReminders");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "ProjectTechnicalHandoverAttachments");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "Notifications");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "MomAttendees");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "MomAttachments");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "MeetingMinutesExecutionAttendees");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "MeetingMinutesExecutionAttachments");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "MaterialReceivingItems");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "IncidentRecordItems");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "ChecklistQuestions");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "ArfExceptionRequests");
        }
    }
}
