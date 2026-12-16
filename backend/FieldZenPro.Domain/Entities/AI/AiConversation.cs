using FieldZenPro.Domain.Common;
using FieldZenPro.Domain.Interfaces;

namespace FieldZenPro.Domain.Entities.AI
{
    public class AiConversation : BaseEntity, ISoftDeletable
    {
        [global::System.ComponentModel.DataAnnotations.MaxLength(128)]
        public string UserId { get; set; } = string.Empty;

        [global::System.ComponentModel.DataAnnotations.MaxLength(200)]
        public string Title { get; set; } = "New Conversation";

        public global::System.DateTime CreatedAt { get; set; } = global::System.DateTime.UtcNow;
        public global::System.DateTime UpdatedAt { get; set; } = global::System.DateTime.UtcNow;
        public bool IsDeleted { get; set; }

        public global::System.Collections.Generic.ICollection<AiMessage> Messages { get; set; }
            = new global::System.Collections.Generic.List<AiMessage>();
    }
}
