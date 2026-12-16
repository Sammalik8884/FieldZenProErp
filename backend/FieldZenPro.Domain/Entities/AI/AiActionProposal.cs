using FieldZenPro.Domain.Common;

namespace FieldZenPro.Domain.Entities.AI
{
    public class AiActionProposal : BaseEntity
    {
        public int? ConversationId { get; set; }

        [global::System.ComponentModel.DataAnnotations.MaxLength(128)]
        public string UserId { get; set; } = string.Empty;

        [global::System.ComponentModel.DataAnnotations.MaxLength(64)]
        public string ActionType { get; set; } = string.Empty;

        [global::System.ComponentModel.DataAnnotations.MaxLength(500)]
        public string Summary { get; set; } = string.Empty;

        public string PayloadJson { get; set; } = "{}";

        [global::System.ComponentModel.DataAnnotations.MaxLength(24)]
        public string Status { get; set; } = "Pending";

        public string? ResultJson { get; set; }
        public global::System.DateTime CreatedAt { get; set; } = global::System.DateTime.UtcNow;
        public global::System.DateTime? ExecutedAt { get; set; }
    }
}
