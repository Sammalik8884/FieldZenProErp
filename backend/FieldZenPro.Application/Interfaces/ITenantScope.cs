using System;

namespace FieldZenPro.Application.Interfaces
{
    /// <summary>
    /// Ambient company for code that runs OUTSIDE an HTTP request (background jobs, hosted services).
    /// HTTP requests always use the tenant claim of the authenticated user instead.
    /// </summary>
    public interface ITenantScope
    {
        int? CurrentTenantId { get; }

        /// <summary>Runs everything inside the returned scope as the given company. Dispose to leave.</summary>
        IDisposable Begin(int tenantId);
    }
}
