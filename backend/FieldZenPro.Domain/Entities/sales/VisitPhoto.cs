using FieldZenPro.Domain.Common;
using FieldZenPro.Domain.Interfaces;
using System;

namespace FieldZenPro.Domain.Entities.sales
{
    public class VisitPhoto : BaseEntity, ISyncableEntity
    {
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
        public bool IsDeleted { get; set; } = false;
        
        public int SiteVisitId { get; set; }
        public SiteVisit? SiteVisit { get; set; }
        
        public string PhotoUrl { get; set; } = string.Empty;
        public string? Caption { get; set; }
        
        public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
    }
}
