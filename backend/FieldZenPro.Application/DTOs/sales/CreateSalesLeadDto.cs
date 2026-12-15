using System.ComponentModel.DataAnnotations;

namespace FieldZenPro.Application.DTOs.Sales
{
    public class CreateSalesLeadDto
    {
        [Required]
        public int SiteId { get; set; }
        
        [Required]
        public int CustomerId { get; set; }
        
        public string? SalesmanUserId { get; set; }
        
        public string Notes { get; set; } = string.Empty;
    }
}
