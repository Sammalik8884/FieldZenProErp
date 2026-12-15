namespace FieldZenPro.Domain.Entities.CRM
{
    public class MaterialReceivingItem : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        
        public int MaterialReceivingFormId { get; set; }
        public MaterialReceivingForm? Form { get; set; }
        
        public string ItemName { get; set; } = string.Empty;
        public string LocationValue { get; set; } = string.Empty; // Value for "At Location- XYZ"
        public string Received { get; set; } = string.Empty;
        public string Remarks { get; set; } = string.Empty;
    }
}
