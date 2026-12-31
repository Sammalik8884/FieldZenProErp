using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;

namespace FieldZenPro.Infrastructure.AI
{
    public record AiChatTurnMessage(string Role, string Content);

    public class AiChatCompletionResult
    {
        public string Content { get; set; } = string.Empty;
        public List<AiToolCallRecord> ToolCalls { get; set; } = new();
        public List<int> CreatedProposalIds { get; set; } = new();
        public long PromptTokens { get; set; }
        public long CompletionTokens { get; set; }
    }

    public interface IZenToolExecutor
    {
        int? ConversationId { get; set; }
        IReadOnlyList<int> CreatedProposalIds { get; }
        Task WarmRoleContextAsync(CancellationToken ct = default);
        string GetRoleScopeDescription();
        IReadOnlyList<string> GetAssignedModules();
        string GetRolePlaybookPrompt(string? currentPath = null);
        IReadOnlyList<object> GetGeminiToolDeclarations();
        IReadOnlyList<object> GetOpenAiToolDefinitions();
        Task<string> ExecuteToolAsync(string toolName, string? argumentsJson, CancellationToken ct = default);
        Task<AiActionProposalDto> ConfirmProposalAsync(int proposalId, CancellationToken ct = default);
        Task<AiActionProposalDto> CancelProposalAsync(int proposalId, CancellationToken ct = default);
    }

    public interface IChatModelProvider
    {
        string ProviderName { get; }
        string ModelName { get; }
        bool IsConfigured { get; }

        Task<AiChatCompletionResult> CompleteChatAsync(
            string systemInstruction,
            IReadOnlyList<AiChatTurnMessage> history,
            IZenToolExecutor toolExecutor,
            CancellationToken ct = default);

        Task<List<BoqExtractedLine>> ExtractBoqLinesFromMediaAsync(
            byte[] bytes,
            string mimeType,
            string fileName,
            CancellationToken ct = default);
    }

    public interface IChatModelProviderFactory
    {
        AiOptions GetOptions();
        IChatModelProvider GetProvider();
    }
}
