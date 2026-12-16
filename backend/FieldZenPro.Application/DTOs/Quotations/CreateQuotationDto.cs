using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.ComponentModel.DataAnnotations;

namespace FieldZenPro.Application.DTOs.Quotations
{
    public class CreateQuotationDto
    {
        /// <summary>Optional: the RowVersion received when the record was loaded. If it is stale the update is rejected with HTTP 409.</summary>
        public string? RowVersion { get; set; }

        [Required]
        public int CustomerId { get; set; }
        public int? OpportunityId { get; set; }
        public int? SiteId { get; set; }

        public int? AssetId { get; set; }
        public int? ReviseQuoteId { get; set; }

        public string Currency { get; set; } = "PKR";
        public decimal ExchangeRate { get; set; } = 1.0m;

      
        public decimal GlobalCommissionPct { get; set; } = 0;

        public decimal GSTPercentage { get; set; } = 0;
        public decimal IncomeTaxPercentage { get; set; } = 0;
        
        public string? ProvincialTaxType { get; set; }
        public decimal ProvincialTaxPercentage { get; set; } = 0;

        public decimal Adjustment { get; set; } = 0; 

        public string QuoteMode { get; set; } = "Local";
        public string SupplyColumnMode { get; set; } = "Both";
        public decimal CostFactorPct { get; set; } = 60m;
        public decimal ImportationPct { get; set; } = 13.75m;
        public decimal TransportationPct { get; set; } = 2m;
        public decimal ProfitPct { get; set; } = 15m;
        
        public decimal LocalTransportationPct { get; set; } = 2m;
        public decimal LocalProfitPct { get; set; } = 15m;
        
        public string ProjectCode { get; set; } = "FPS";
        public string? QuoteHeadline { get; set; }
        public string? BoqReferenceNumber { get; set; }

        [Required]
        public List<CreateQuotationItemDto> Items { get; set; } = new List<CreateQuotationItemDto>();

        public string? TermsAndConditionsJson { get; set; }
        public bool ShowStamp { get; set; }
    }
}