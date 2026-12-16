using FieldZenPro.Domain.Common;

namespace FieldZenPro.Domain.Entities.AI
{
    public class AiMessage : BaseEntity
    {
        public int ConversationId { get; set; }
        public AiConversation? Conversation { get; set; }

        [global::System.ComponentModel.DataAnnotations.MaxLength(24)]
        public string Role { get; set; } = "user";

        public string Content { get; set; } = string.Empty;
        public string? ToolCallsJson { get; set; }
        public int? ActionProposalId { get; set; }
        public global::System.DateTime CreatedAt { get; set; } = global::System.DateTime.UtcNow;
    }
}
