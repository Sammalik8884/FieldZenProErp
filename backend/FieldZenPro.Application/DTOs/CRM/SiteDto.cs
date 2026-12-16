using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.DTOs.CRM
{
    public  class SiteDto
    {
        /// <summary>Concurrency token: send it back on update so a stale edit is rejected (HTTP 409).</summary>
        [System.Text.Json.Serialization.JsonIgnore]
        public byte[]? RowVersionBytes { get; set; }
        public string? RowVersion { get => RowVersionBytes == null ? null : Convert.ToBase64String(RowVersionBytes); set { } }

        public int Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public string Address { get; set; } = string.Empty;
        public string City { get; set; } = string.Empty;
        public int CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
    }
}
