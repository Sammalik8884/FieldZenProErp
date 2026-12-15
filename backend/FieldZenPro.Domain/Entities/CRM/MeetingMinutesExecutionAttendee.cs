using System;

namespace FieldZenPro.Domain.Entities.CRM
{
    public class MeetingMinutesExecutionAttendee : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        
        public int MeetingMinutesExecutionId { get; set; }
        public MeetingMinutesExecution? Meeting { get; set; }
        
        public string EmployeeIdStr { get; set; } = string.Empty;
        public string EmployeeName { get; set; } = string.Empty;
        
        public string EmployeeStatus { get; set; } = string.Empty; // present, absent, excused
    }
}
