using FieldZenPro.Domain.Common;

namespace FieldZenPro.Domain.Entities.AI
{
    public class TenantAiUsage : BaseEntity
    {
        [global::System.ComponentModel.DataAnnotations.MaxLength(7)]
        public string YearMonth { get; set; } = string.Empty;

        public int RequestCount { get; set; }
        public long PromptTokens { get; set; }
        public long CompletionTokens { get; set; }
        public global::System.DateTime UpdatedAt { get; set; } = global::System.DateTime.UtcNow;
    }
}
