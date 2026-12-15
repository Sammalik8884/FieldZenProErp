using FieldZenPro.Domain.Entities;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json.Serialization;
using System.Threading.Tasks;

namespace FieldZenPro.Domain.Common
{
    public abstract class BaseEntity : FieldZenPro.Domain.Interfaces.ITenantEntity
    {
        public int Id {  get; set; }
        [JsonIgnore]
        public int  TenantId { get; set; }
    }
}
