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

        /// <summary>Optimistic-concurrency token: SQL Server changes it on every update, so a stale edit is rejected (HTTP 409) instead of silently overwriting.</summary>
        [JsonIgnore]
        [global::System.ComponentModel.DataAnnotations.Timestamp]
        public byte[] RowVersion { get; set; } = Array.Empty<byte>();
    }
}
