using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Domain.Entities
{
    public class ChecklistQuestion : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        [global::System.Text.Json.Serialization.JsonIgnore]
        public int TenantId { get; set; }

        public int Id { get; set; }
        public string Text { get; set; } = string.Empty;
        public int CategoryId { get; set; }
        public Category? Category { get; set; }
        public string ConfigJson { get; set; } = string.Empty;
        public string Version { get; set; } = "1.0";
        public bool IsActive { get; set; } = true;
    }
}
