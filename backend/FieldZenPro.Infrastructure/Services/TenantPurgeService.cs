using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace FieldZenPro.Infrastructure.Services
{
    public class TenantPurgeService : ITenantPurgeService
    {
        private readonly ApplicationDbContext _db;

        public TenantPurgeService(ApplicationDbContext db)
        {
            _db = db;
        }

        public async Task PurgeTenantAsync(int tenantId, CancellationToken cancellationToken = default)
        {
            if (tenantId <= 0)
                throw new ArgumentOutOfRangeException(nameof(tenantId), "TenantId must be positive.");
            if (tenantId == 3)
                throw new InvalidOperationException("Protected flagship tenant cannot be purged.");

            await using var tx = await _db.Database.BeginTransactionAsync(cancellationToken);

            Task ExecAsync(string sql)
                => _db.Database.ExecuteSqlRawAsync(sql, new[] { new SqlParameter("@tid", tenantId) }, cancellationToken);

            // 1. Break nullable self-referential and cross-table FK cycles for @tid
            await ExecAsync("UPDATE [Quotations] SET [ParentQuoteId] = NULL WHERE [TenantId] = @tid;");
            await ExecAsync("UPDATE [AspNetUsers] SET [SiteId] = NULL, [CustomerId] = NULL WHERE [TenantId] = @tid;");
            await ExecAsync("UPDATE [AmountRequestPayments] SET [ChequeId] = NULL WHERE [TenantId] = @tid;");
            await ExecAsync("UPDATE [Invoices] SET [QuotationId] = NULL, [WorkOrderId] = NULL WHERE [TenantId] = @tid;");

            // 2. Discover all ITenantEntity tables and topologically sort them (children BEFORE parents)
            var tenantColumns = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var tenantEntityTypes = new List<IEntityType>();

            foreach (var et in _db.Model.GetEntityTypes())
            {
                if (et.IsOwned() || !typeof(ITenantEntity).IsAssignableFrom(et.ClrType))
                    continue;

                var tableName = et.GetTableName();
                if (string.IsNullOrEmpty(tableName))
                    continue;

                var schema = et.GetSchema();
                var formatted = FormatTable(schema, tableName);
                var storeObj = StoreObjectIdentifier.Table(tableName, schema);
                var tenantCol = et.FindProperty(nameof(ITenantEntity.TenantId))?.GetColumnName(storeObj) ?? "TenantId";

                tenantColumns[formatted] = tenantCol;
                tenantEntityTypes.Add(et);
            }

            // Directed edge: childTable -> parentTable (childTable must be deleted before parentTable)
            var adj = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
            var inDegree = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            foreach (var table in tenantColumns.Keys)
            {
                adj[table] = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                inDegree[table] = 0;
            }

            foreach (var et in tenantEntityTypes)
            {
                var childTableName = et.GetTableName();
                if (string.IsNullOrEmpty(childTableName)) continue;
                var childTable = FormatTable(et.GetSchema(), childTableName);

                foreach (var fk in et.GetForeignKeys())
                {
                    if (fk.PrincipalEntityType.IsOwned()) continue;
                    var parentTableName = fk.PrincipalEntityType.GetTableName();
                    if (string.IsNullOrEmpty(parentTableName)) continue;

                    var parentTable = FormatTable(fk.PrincipalEntityType.GetSchema(), parentTableName);
                    if (string.Equals(childTable, parentTable, StringComparison.OrdinalIgnoreCase))
                        continue; // self-reference already nullified

                    if (!tenantColumns.ContainsKey(parentTable))
                        continue; // principal is non-ITenantEntity (e.g. AspNetUsers, deleted AFTER all ITenantEntity tables)

                    if (adj[childTable].Add(parentTable))
                    {
                        inDegree[parentTable]++;
                    }
                }
            }

            // Kahn's topological sort
            var queue = new Queue<string>(
                inDegree.Where(kv => kv.Value == 0)
                        .Select(kv => kv.Key)
                        .OrderBy(k => k, StringComparer.OrdinalIgnoreCase));

            var deleteOrder = new List<string>(tenantColumns.Count);
            while (queue.Count > 0)
            {
                var current = queue.Dequeue();
                deleteOrder.Add(current);

                foreach (var parent in adj[current].OrderBy(k => k, StringComparer.OrdinalIgnoreCase))
                {
                    inDegree[parent]--;
                    if (inDegree[parent] == 0)
                    {
                        queue.Enqueue(parent);
                    }
                }
            }

            // Safety fallback: if any cyclic ITenantEntity tables ever remain, nullify their nullable FKs first
            if (deleteOrder.Count < tenantColumns.Count)
            {
                var remaining = new HashSet<string>(
                    tenantColumns.Keys.Except(deleteOrder, StringComparer.OrdinalIgnoreCase),
                    StringComparer.OrdinalIgnoreCase);

                foreach (var et in tenantEntityTypes)
                {
                    var childTableName = et.GetTableName();
                    if (string.IsNullOrEmpty(childTableName)) continue;
                    var childSchema = et.GetSchema();
                    var childTable = FormatTable(childSchema, childTableName);
                    if (!remaining.Contains(childTable)) continue;

                    var storeObj = StoreObjectIdentifier.Table(childTableName, childSchema);
                    foreach (var fk in et.GetForeignKeys())
                    {
                        var parentName = fk.PrincipalEntityType.GetTableName();
                        if (string.IsNullOrEmpty(parentName)) continue;
                        var parentTable = FormatTable(fk.PrincipalEntityType.GetSchema(), parentName);
                        if (!remaining.Contains(parentTable)) continue;

                        if (fk.Properties.All(p => p.IsNullable))
                        {
                            var setClauses = fk.Properties
                                .Select(p => $"[{EscapeIdentifier(p.GetColumnName(storeObj) ?? p.Name)}] = NULL");
                            var tenantCol = EscapeIdentifier(tenantColumns[childTable]);
                            await ExecAsync($"UPDATE {childTable} SET {string.Join(", ", setClauses)} WHERE [{tenantCol}] = @tid;");
                        }
                    }
                }

                deleteOrder.AddRange(remaining.OrderBy(k => k, StringComparer.OrdinalIgnoreCase));
            }

            foreach (var table in deleteOrder)
            {
                var tenantCol = EscapeIdentifier(tenantColumns[table]);
                await ExecAsync($"DELETE FROM {table} WHERE [{tenantCol}] = @tid;");
            }

            // 3. Delete global/identity rows scoped to @tid and finally the Tenant row itself
            await ExecAsync("DELETE FROM [UserSessions] WHERE [TenantId] = @tid;");
            await ExecAsync("DELETE FROM [TenantSubscriptions] WHERE [TenantId] = @tid;");
            await ExecAsync("DELETE FROM [PlatformInvoices] WHERE [TenantId] = @tid;");
            await ExecAsync("DELETE ur FROM [AspNetUserRoles] ur INNER JOIN [AspNetUsers] u ON ur.[UserId] = u.[Id] WHERE u.[TenantId] = @tid;");
            await ExecAsync("DELETE uc FROM [AspNetUserClaims] uc INNER JOIN [AspNetUsers] u ON uc.[UserId] = u.[Id] WHERE u.[TenantId] = @tid;");
            await ExecAsync("DELETE ul FROM [AspNetUserLogins] ul INNER JOIN [AspNetUsers] u ON ul.[UserId] = u.[Id] WHERE u.[TenantId] = @tid;");
            await ExecAsync("DELETE ut FROM [AspNetUserTokens] ut INNER JOIN [AspNetUsers] u ON ut.[UserId] = u.[Id] WHERE u.[TenantId] = @tid;");
            await ExecAsync("DELETE FROM [AspNetUsers] WHERE [TenantId] = @tid;");
            await ExecAsync("DELETE FROM [Tenants] WHERE [Id] = @tid;");

            await tx.CommitAsync(cancellationToken);
            _db.ChangeTracker.Clear();
        }

        private static string FormatTable(string? schema, string table)
            => string.IsNullOrWhiteSpace(schema)
                ? $"[{EscapeIdentifier(table)}]"
                : $"[{EscapeIdentifier(schema)}].[{EscapeIdentifier(table)}]";

        private static string EscapeIdentifier(string identifier)
            => identifier.Replace("]", "]]");
    }
}
