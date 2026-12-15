namespace FieldZenPro.Domain.Entities.CRM
{
    public class ProjectTechnicalHandoverAttachment : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        public int ProjectTechnicalHandoverId { get; set; }
        public ProjectTechnicalHandover ProjectTechnicalHandover { get; set; }
        
        public string FileName { get; set; }
        public string FileUrl { get; set; }
    }
}
