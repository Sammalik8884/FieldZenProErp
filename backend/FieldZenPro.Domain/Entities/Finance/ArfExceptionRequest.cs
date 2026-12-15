using System;
using System.ComponentModel.DataAnnotations;

namespace FieldZenPro.Domain.Entities.Finance
{
    public class ArfExceptionRequest : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        [Key]
        public int Id { get; set; }
        public string EmployeeEmail { get; set; } = string.Empty;
        public decimal RequestedAmount { get; set; }
        public string Reason { get; set; } = string.Empty;
        public string Status { get; set; } = "Pending"; // Pending, Approved, Rejected
        public string? ApproverComment { get; set; }
        public bool IsUsed { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime? UpdatedAt { get; set; }
    }
}
