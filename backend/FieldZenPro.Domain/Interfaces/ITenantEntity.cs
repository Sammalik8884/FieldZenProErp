namespace FieldZenPro.Domain.Interfaces
{
    /// <summary>Entity that belongs to exactly one company (tenant). Every such entity gets an automatic query filter.</summary>
    public interface ITenantEntity
    {
        int TenantId { get; set; }
    }

    /// <summary>Entity that is soft-deleted (IsDeleted) instead of physically removed.</summary>
    public interface ISoftDeletable
    {
        bool IsDeleted { get; set; }
    }
}
