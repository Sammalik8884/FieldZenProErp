using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FieldZenPro.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddZenAiCopilot : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
IF OBJECT_ID(N'AiActionProposals', N'U') IS NULL
CREATE TABLE [AiActionProposals] (
    [Id] int NOT NULL IDENTITY,
    [ConversationId] int NULL,
    [UserId] nvarchar(128) NOT NULL,
    [ActionType] nvarchar(64) NOT NULL,
    [Summary] nvarchar(500) NOT NULL,
    [PayloadJson] nvarchar(max) NOT NULL,
    [Status] nvarchar(24) NOT NULL,
    [ResultJson] nvarchar(max) NULL,
    [CreatedAt] datetime2 NOT NULL,
    [ExecutedAt] datetime2 NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_AiActionProposals] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'AiConversations', N'U') IS NULL
CREATE TABLE [AiConversations] (
    [Id] int NOT NULL IDENTITY,
    [UserId] nvarchar(128) NOT NULL,
    [Title] nvarchar(200) NOT NULL,
    [CreatedAt] datetime2 NOT NULL,
    [UpdatedAt] datetime2 NOT NULL,
    [IsDeleted] bit NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_AiConversations] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'TenantAiUsages', N'U') IS NULL
CREATE TABLE [TenantAiUsages] (
    [Id] int NOT NULL IDENTITY,
    [YearMonth] nvarchar(7) NOT NULL,
    [RequestCount] int NOT NULL,
    [PromptTokens] bigint NOT NULL,
    [CompletionTokens] bigint NOT NULL,
    [UpdatedAt] datetime2 NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_TenantAiUsages] PRIMARY KEY ([Id])
);
IF OBJECT_ID(N'AiMessages', N'U') IS NULL
CREATE TABLE [AiMessages] (
    [Id] int NOT NULL IDENTITY,
    [ConversationId] int NOT NULL,
    [Role] nvarchar(24) NOT NULL,
    [Content] nvarchar(max) NOT NULL,
    [ToolCallsJson] nvarchar(max) NULL,
    [ActionProposalId] int NULL,
    [CreatedAt] datetime2 NOT NULL,
    [TenantId] int NOT NULL,
    [RowVersion] rowversion NOT NULL,
    CONSTRAINT [PK_AiMessages] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_AiMessages_AiConversations_ConversationId] FOREIGN KEY ([ConversationId]) REFERENCES [AiConversations] ([Id]) ON DELETE CASCADE
);
");

            migrationBuilder.Sql(@"
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiActionProposals_TenantId_UserId_Status' AND object_id = OBJECT_ID(N'AiActionProposals'))
    CREATE INDEX [IX_AiActionProposals_TenantId_UserId_Status] ON [AiActionProposals] ([TenantId], [UserId], [Status]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiConversations_TenantId_UserId_UpdatedAt' AND object_id = OBJECT_ID(N'AiConversations'))
    CREATE INDEX [IX_AiConversations_TenantId_UserId_UpdatedAt] ON [AiConversations] ([TenantId], [UserId], [UpdatedAt]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiMessages_ConversationId_CreatedAt' AND object_id = OBJECT_ID(N'AiMessages'))
    CREATE INDEX [IX_AiMessages_ConversationId_CreatedAt] ON [AiMessages] ([ConversationId], [CreatedAt]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_TenantAiUsages_TenantId_YearMonth' AND object_id = OBJECT_ID(N'TenantAiUsages'))
    CREATE UNIQUE INDEX [IX_TenantAiUsages_TenantId_YearMonth] ON [TenantAiUsages] ([TenantId], [YearMonth]);
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AiActionProposals");

            migrationBuilder.DropTable(
                name: "AiMessages");

            migrationBuilder.DropTable(
                name: "TenantAiUsages");

            migrationBuilder.DropTable(
                name: "AiConversations");
        }
    }
}
