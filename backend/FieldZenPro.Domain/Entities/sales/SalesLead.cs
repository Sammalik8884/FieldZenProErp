using FieldZenPro.Domain.Common;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Domain.Quotations;
using System;
using System.Collections.Generic;

namespace FieldZenPro.Domain.Entities.sales
{
    public class SalesLead : BaseEntity, ISyncableEntity
    {
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
        public bool IsDeleted { get; set; } = false;
        
        public string LeadNumber { get; set; } = string.Empty;
        
        public int SiteId { get; set; }
        public Site? Site { get; set; }
        
        public int CustomerId { get; set; }
        public Customer? Customer { get; set; }
        
        public string SalesmanUserId { get; set; } = string.Empty;
        public AppUser? SalesmanUser { get; set; }
        
        public string? SalespersonSignatureName { get; set; }
        
        public LeadStatus Status { get; set; } = LeadStatus.New;
        public string Notes { get; set; } = string.Empty;
        
        public string? BOQFileUrl { get; set; }
        public string? DrawingsFileUrl { get; set; }
        public string? DrawingsFileUrlsJson { get; set; }
        public string? ExtraFileUrlsJson { get; set; }  // JSON array of extra attachment blob URLs

        
        public int? QuotationId { get; set; }
        public Quotation? Quotation { get; set; }
        
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public string? AssignedEstimatorId { get; set; }
        public AppUser? AssignedEstimator { get; set; }

        public ICollection<SiteVisit> SiteVisits { get; set; } = new List<SiteVisit>();
    }
}
