using System;

namespace FieldZenPro.Domain.Entities.Platform
{
    public class PlatformInvoice
    {
        public int Id { get; set; }
        public int TenantId { get; set; }
        public string InvoiceNumber { get; set; } = string.Empty;
        public string PeriodLabel { get; set; } = string.Empty;
        public decimal AmountPkr { get; set; }
        [global::System.ComponentModel.DataAnnotations.MaxLength(8)] public string Currency { get; set; } = "PKR";
        public string Status { get; set; } = "Pending";
        public DateTime DueDate { get; set; }
        public DateTime? PaidAt { get; set; }
        public string? PaymentMethod { get; set; }
        public string? PaymentReference { get; set; }
        public string? Notes { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
