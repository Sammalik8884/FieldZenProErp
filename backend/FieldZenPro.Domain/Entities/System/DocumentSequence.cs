using FieldZenPro.Domain.Interfaces;

namespace FieldZenPro.Domain.Entities.System
{
    /// <summary>
    /// Per-company, per-document-type counter (optionally per period, e.g. a month). Incremented atomically in SQL so
    /// two people saving at the same moment can never receive the same number.
    /// </summary>
    public class DocumentSequence : ITenantEntity
    {
        public int TenantId { get; set; }
        public string DocType { get; set; } = string.Empty;
        public string Period { get; set; } = string.Empty;
        public long NextValue { get; set; }
    }
}
