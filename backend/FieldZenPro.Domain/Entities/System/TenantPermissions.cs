using FieldZenPro.Domain.Common;

namespace FieldZenPro.Domain.Entities.System
{
    public class TenantRolePermission : BaseEntity
    {
        public string RoleName { get; set; } = string.Empty;
        public string Capability { get; set; } = string.Empty;
        public bool IsGranted { get; set; } = true;
    }

    public class UserPermission : BaseEntity
    {
        public string UserId { get; set; } = string.Empty;
        public string Capability { get; set; } = string.Empty;
        public bool IsGranted { get; set; } = true;
    }
}
