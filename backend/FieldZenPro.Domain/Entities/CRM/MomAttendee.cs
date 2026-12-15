using System;

namespace FieldZenPro.Domain.Entities.CRM
{
    public class MomAttendee : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        
        public int MomMeetingId { get; set; }
        public MomMeeting? Meeting { get; set; }
        
        public string EmployeeIdStr { get; set; } = string.Empty;
        public string EmployeeName { get; set; } = string.Empty;
        
        public string EmployeeStatus { get; set; } = string.Empty; // Present, Absent, Excused
    }
}
