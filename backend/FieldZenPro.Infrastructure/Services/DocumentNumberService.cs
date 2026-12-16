using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Data;
using System.Data.Common;
using System.Threading;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class DocumentNumberService : IDocumentNumberService
    {
        private readonly ApplicationDbContext _db;

        public DocumentNumberService(ApplicationDbContext db) => _db = db;

        public async Task<long> NextAsync(int tenantId, string docType, string period = "", Func<Task<long>>? seedCurrentMaxAsync = null, CancellationToken ct = default)
        {
            if (tenantId <= 0) throw new InvalidOperationException("A company is required to allocate a document number.");
            period ??= string.Empty;

            // 1) Fast path: the counter exists - one atomic statement, no read-then-write gap.
            var next = await ExecuteScalarAsync(
                "UPDATE [DocumentSequences] SET [NextValue] = [NextValue] + 1 OUTPUT inserted.[NextValue] " +
                "WHERE [TenantId] = @tid AND [DocType] = @doc AND [Period] = @per;", tenantId, docType, period, null, ct);
            if (next.HasValue) return next.Value;

            // 2) First use: start after whatever already exists, then upsert under a key-range lock.
            long seed = seedCurrentMaxAsync != null ? await seedCurrentMaxAsync() : 0;
            var created = await ExecuteScalarAsync(
                "MERGE [DocumentSequences] WITH (HOLDLOCK) AS target " +
                "USING (SELECT @tid AS TenantId, @doc AS DocType, @per AS Period) AS src " +
                "ON target.[TenantId] = src.TenantId AND target.[DocType] = src.DocType AND target.[Period] = src.Period " +
                "WHEN MATCHED THEN UPDATE SET [NextValue] = target.[NextValue] + 1 " +
                "WHEN NOT MATCHED THEN INSERT ([TenantId], [DocType], [Period], [NextValue]) VALUES (@tid, @doc, @per, @seed + 1) " +
                "OUTPUT inserted.[NextValue];", tenantId, docType, period, seed, ct);
            return created ?? throw new InvalidOperationException("Could not allocate a document number.");
        }

        private async Task<long?> ExecuteScalarAsync(string sql, int tenantId, string docType, string period, long? seed, CancellationToken ct)
        {
            var connection = _db.Database.GetDbConnection();
            var openedHere = false;
            if (connection.State != ConnectionState.Open)
            {
                await connection.OpenAsync(ct);
                openedHere = true;
            }

            try
            {
                using var cmd = connection.CreateCommand();
                cmd.CommandText = sql;
                cmd.Transaction = _db.Database.CurrentTransaction?.GetDbTransaction();
                AddParam(cmd, "@tid", tenantId);
                AddParam(cmd, "@doc", docType);
                AddParam(cmd, "@per", period);
                if (seed.HasValue) AddParam(cmd, "@seed", seed.Value);

                var result = await cmd.ExecuteScalarAsync(ct);
                return result == null || result is DBNull ? null : Convert.ToInt64(result);
            }
            finally
            {
                if (openedHere) await connection.CloseAsync();
            }
        }

        private static void AddParam(DbCommand cmd, string name, object value)
        {
            var p = cmd.CreateParameter();
            p.ParameterName = name;
            p.Value = value;
            cmd.Parameters.Add(p);
        }
    }
}
