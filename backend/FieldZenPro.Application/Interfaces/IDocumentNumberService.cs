using System;
using System.Threading;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface IDocumentNumberService
    {
        /// <summary>
        /// Returns the next number (1, 2, 3 ...) for this company and document type. Safe under any amount of concurrency.
        /// <paramref name="seedCurrentMaxAsync"/> is only called the very first time a counter is created, so numbering
        /// continues seamlessly from documents that already exist.
        /// </summary>
        Task<long> NextAsync(int tenantId, string docType, string period = "", Func<Task<long>>? seedCurrentMaxAsync = null, CancellationToken ct = default);
    }
}
