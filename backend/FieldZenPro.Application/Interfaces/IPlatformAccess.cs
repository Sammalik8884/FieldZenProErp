namespace FieldZenPro.Application.Interfaces
{
    /// <summary>Who may operate the platform itself (all companies). Configured, never hard-coded in controllers.</summary>
    public interface IPlatformAccess
    {
        bool IsPlatformOwner(string? email);
        bool IsOwner(string? email);
    }
}
