using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddUserSessionsAndSecurityLockdown : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF OBJECT_ID(N'UserSessions', N'U') IS NULL
CREATE TABLE [UserSessions] (
    [Id] uniqueidentifier NOT NULL,
    [UserId] nvarchar(450) NOT NULL,
    [TenantId] int NOT NULL,
    [RefreshTokenHash] nvarchar(128) NOT NULL,
    [PreviousTokenHash] nvarchar(128) NULL,
    [CreatedAt] datetime2 NOT NULL,
    [LastUsedAt] datetime2 NOT NULL,
    [ExpiresAt] datetime2 NOT NULL,
    [RevokedAt] datetime2 NULL,
    [RevokeReason] nvarchar(100) NULL,
    [Ip] nvarchar(64) NULL,
    [UserAgent] nvarchar(256) NULL,
    [IsImpersonation] bit NOT NULL,
    CONSTRAINT [PK_UserSessions] PRIMARY KEY ([Id])
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_UserSessions_PreviousTokenHash' AND object_id = OBJECT_ID(N'UserSessions'))
    CREATE INDEX [IX_UserSessions_PreviousTokenHash] ON [UserSessions] ([PreviousTokenHash]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_UserSessions_RefreshTokenHash' AND object_id = OBJECT_ID(N'UserSessions'))
    CREATE INDEX [IX_UserSessions_RefreshTokenHash] ON [UserSessions] ([RefreshTokenHash]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_UserSessions_UserId_RevokedAt' AND object_id = OBJECT_ID(N'UserSessions'))
    CREATE INDEX [IX_UserSessions_UserId_RevokedAt] ON [UserSessions] ([UserId], [RevokedAt]);
");

            // Security lockdown: the old seeded default administrator (admin@mytecherp.com / Password@123) must
            // never be usable. Idempotent - does nothing when the account does not exist.
            migrationBuilder.Sql(@"
                IF OBJECT_ID(N'AspNetUsers', N'U') IS NOT NULL
                BEGIN
                    UPDATE AspNetUsers
                    SET LockoutEnabled = 1,
                        LockoutEnd = '9999-12-31T23:59:59.0000000+00:00'
                    WHERE NormalizedEmail = N'ADMIN@MYTECHERP.COM';
                END");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "UserSessions");
        }
    }
}
