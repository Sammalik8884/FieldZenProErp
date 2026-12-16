using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.DTOs.CRM
{
    public class CreateSiteDto
    {
        /// <summary>Optional: the RowVersion received when the record was loaded. If it is stale the update is rejected with HTTP 409.</summary>
        public string? RowVersion { get; set; }

        [Required]
        public string Name { get; set; }=string.Empty;
        public string Address { get; set; }= string.Empty;
        public string City {  get; set; }=string.Empty;
        public int? CustomerId {  get; set; }
    }
}
