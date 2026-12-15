using System;

namespace FieldZenPro.Domain.Interfaces
{
    public interface ISyncableEntity : ITenantEntity, ISoftDeletable
    {
        int Id { get; set; }
        DateTime UpdatedAt { get; set; }
    }
}
