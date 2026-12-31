using System;
using System.Collections.Generic;
using System.Text.Json;

namespace FieldZenPro.Application.DTOs.AI
{
    public class AiNotConfiguredException : Exception
    {
        public AiNotConfiguredException(string message = "Zen AI provider is not configured. Set AI:ApiKey to enable AI features.")
            : base(message) { }
    }

    public class AiQuotaExceededException : Exception
    {
        public int MonthlyQuota { get; }
        public int MonthlyUsed { get; }
        public string ErrorCode { get; }

        public AiQuotaExceededException(int monthlyQuota, int monthlyUsed)
            : base($"Monthly AI request quota ({monthlyQuota}) exceeded for your company plan.")
        {
            MonthlyQuota = monthlyQuota;
            MonthlyUsed = monthlyUsed;
            ErrorCode = "ai_quota_exceeded";
        }

        public AiQuotaExceededException(int monthlyQuota, int monthlyUsed, string errorCode, string customMessage)
            : base(customMessage)
        {
            MonthlyQuota = monthlyQuota;
            MonthlyUsed = monthlyUsed;
            ErrorCode = string.IsNullOrWhiteSpace(errorCode) ? "ai_quota_exceeded" : errorCode;
        }
    }

    public class AiStatusDto
    {
        public bool Configured { get; set; }
        public string Provider { get; set; } = string.Empty;
        public string Model { get; set; } = string.Empty;
        public string VisionModel { get; set; } = string.Empty;
        public bool AiEnabled { get; set; } = true;
        public bool IsCeo { get; set; }
        public string RoleScope { get; set; } = string.Empty;
        public List<string> AssignedModules { get; set; } = new();
        public bool BoqSpreadsheetReady { get; set; } = true;
        public bool BoqMediaReady { get; set; }
        public string CompanyName { get; set; } = string.Empty;
        public string Currency { get; set; } = "PKR";
        public int MonthlyQuota { get; set; }
        public int MonthlyUsed { get; set; }
        public int UsedThisMonth { get; set; }
        public int RemainingQuota { get; set; }
        public int RemainingThisMonth { get; set; }
        public int? UserMonthlyLimit { get; set; }
        public int UserUsedThisMonth { get; set; }
        public int EffectiveRemainingThisMonth { get; set; }
        public string YearMonth { get; set; } = string.Empty;
    }

    public class AiUserUsageItemDto
    {
        public string UserId { get; set; } = string.Empty;
        public string FullName { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string PrimaryRole { get; set; } = string.Empty;
        public int RequestsUsed { get; set; }
        public int? RoleMonthlyLimit { get; set; }
    }

    public class AiGovernanceSummaryDto
    {
        public bool Configured { get; set; }
        public string Provider { get; set; } = string.Empty;
        public string ChatModel { get; set; } = string.Empty;
        public string VisionModel { get; set; } = string.Empty;
        public bool AiEnabled { get; set; } = true;
        public string YearMonth { get; set; } = string.Empty;
        public int CompanyMonthlyQuota { get; set; }
        public int CompanyMonthlyUsed { get; set; }
        public int CompanyRemaining { get; set; }
        public long PromptTokens { get; set; }
        public long CompletionTokens { get; set; }
        public int SalesmanMonthlyLimit { get; set; } = 100;
        public int EstimationMonthlyLimit { get; set; } = 200;
        public int OtherStaffMonthlyLimit { get; set; } = 75;
        public List<AiUserUsageItemDto> UserBreakdown { get; set; } = new();
    }

    public class UpdateAiGovernanceRequestDto
    {
        public bool AiEnabled { get; set; } = true;
        public int CompanyMonthlyQuota { get; set; } = 500;
        public int SalesmanMonthlyLimit { get; set; } = 100;
        public int EstimationMonthlyLimit { get; set; } = 200;
        public int OtherStaffMonthlyLimit { get; set; } = 75;
    }

    public class AiConversationSummaryDto
    {
        public int Id { get; set; }
        public string Title { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public DateTime UpdatedAt { get; set; }
        public int MessageCount { get; set; }
    }

    public class AiConversationDetailDto
    {
        public int Id { get; set; }
        public string Title { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public DateTime UpdatedAt { get; set; }
        public List<AiMessageDto> Messages { get; set; } = new();
    }

    public class AiToolCallRecord
    {
        public string Name { get; set; } = string.Empty;
        public string Summary { get; set; } = string.Empty;
        public string ArgumentsJson { get; set; } = "{}";
        public string ResultJson { get; set; } = "{}";
    }

    public class AiActionProposalDto
    {
        public int Id { get; set; }
        public int? ConversationId { get; set; }
        public string ActionType { get; set; } = string.Empty;
        public string Summary { get; set; } = string.Empty;
        public string PayloadJson { get; set; } = "{}";
        public JsonElement? Payload { get; set; }
        public string Status { get; set; } = "Pending";
        public string? ResultJson { get; set; }
        public JsonElement? Result { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime? ExecutedAt { get; set; }
    }

    public class AiMessageDto
    {
        public int Id { get; set; }
        public int ConversationId { get; set; }
        public string Role { get; set; } = "user";
        public string Content { get; set; } = string.Empty;
        public List<AiToolCallRecord>? ToolCalls { get; set; }
        public int? ActionProposalId { get; set; }
        public AiActionProposalDto? ActionProposal { get; set; }
        public AiActionProposalDto? Proposal { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    public class AiUsageDto
    {
        public int MonthlyQuota { get; set; }
        public int MonthlyUsed { get; set; }
        public int RemainingQuota { get; set; }
        public long PromptTokens { get; set; }
        public long CompletionTokens { get; set; }
    }

    public class AiChatRequestDto
    {
        public int? ConversationId { get; set; }
        public string Message { get; set; } = string.Empty;
        public string? Prompt { get; set; }
        public string? CurrentPath { get; set; }
    }

    public class AiChatResponseDto
    {
        public int ConversationId { get; set; }
        public string ConversationTitle { get; set; } = string.Empty;
        public int UserMessageId { get; set; }
        public int MessageId { get; set; }
        public string Role { get; set; } = "assistant";
        public string Reply { get; set; } = string.Empty;
        public string Content { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public List<AiToolCallRecord> ToolCalls { get; set; } = new();
        public int? ActionProposalId { get; set; }
        public AiActionProposalDto? ActionProposal { get; set; }
        public AiMessageDto Message { get; set; } = new();
        public int UsedThisMonth { get; set; }
        public int RemainingThisMonth { get; set; }
        public AiUsageDto Usage { get; set; } = new();
    }

    public class BoqExtractedLine
    {
        public string? ReferenceNumber { get; set; }
        public string Description { get; set; } = string.Empty;
        public string Unit { get; set; } = "Nos";
        public int Quantity { get; set; } = 1;
        public string? SectionItemTypeHint { get; set; }
    }

    public class BoqMatchedItemDto
    {
        public int LineNumber { get; set; }
        public string? ReferenceNumber { get; set; }
        public string Description { get; set; } = string.Empty;
        public string BoqDescription { get; set; } = string.Empty;
        public string? MatchedDescription { get; set; }
        public string Unit { get; set; } = "Nos";
        public int Quantity { get; set; }
        public decimal UnitPrice { get; set; }
        public decimal LineTotal { get; set; }
        public string MatchSource { get; set; } = "UnmatchedReviewRequired";
        public double Confidence { get; set; }
        public int ConfidencePercent { get; set; }
        public int? ProductId { get; set; }
        public string ItemType { get; set; } = "Local";
        public string? SourceReference { get; set; }
        public string? Remarks { get; set; }
        public bool IsMissingFromCatalog { get; set; }
    }

    public class BoqToQuoteResultDto
    {
        public int QuotationId { get; set; }
        public string QuoteNumber { get; set; } = string.Empty;
        public int CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public string EditPath { get; set; } = string.Empty;
        public int TotalLines { get; set; }
        public int HistoricalMatchedCount { get; set; }
        public int CatalogMatchedCount { get; set; }
        public int UnmatchedCount { get; set; }
        public List<string> UnmatchedItems { get; set; } = new();
        public decimal GstPercentage { get; set; }
        public decimal ExchangeRate { get; set; }
        public decimal SubTotal { get; set; }
        public decimal GstAmount { get; set; }
        public decimal GrandTotal { get; set; }
        public string Currency { get; set; } = "PKR";
        public List<BoqMatchedItemDto> Items { get; set; } = new();
    }

    public class BoqTextToQuoteRequestDto
    {
        public string BoqText { get; set; } = string.Empty;
        public string? Text { get; set; }
        public int? CustomerId { get; set; }
        public string? CustomerName { get; set; }
        public int? SiteId { get; set; }
        public string? QuoteHeadline { get; set; }
        public string? BoqReferenceNumber { get; set; }
        public string? ProjectCode { get; set; }
        public decimal? GstPercentage { get; set; }
    }
}
