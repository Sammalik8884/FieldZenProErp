using System;

namespace FieldZenPro.Domain.Entities.CRM
{
    public class IncidentRecordItem : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        
        public int IncidentRecordId { get; set; }
        public IncidentRecord? IncidentRecord { get; set; }
        
        public DateTime? Date { get; set; }
        public string DescriptionOfIncident { get; set; } = string.Empty;
        public string ToWhom { get; set; } = string.Empty;
        public string Department { get; set; } = string.Empty;
        public string CorrectiveAction { get; set; } = string.Empty;
        public string Remarks { get; set; } = string.Empty;
    }
}
