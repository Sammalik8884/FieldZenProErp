using System;

namespace FieldZenPro.Domain.Entities.CRM
{
    public class MomAttachment : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        
        public int MomMeetingId { get; set; }
        public MomMeeting? Meeting { get; set; }
        
        public string FileName { get; set; } = string.Empty;
        public string FileUrl { get; set; } = string.Empty;
    }
}
