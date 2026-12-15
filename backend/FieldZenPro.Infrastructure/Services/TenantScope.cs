using FieldZenPro.Application.Interfaces;
using System;
using System.Threading;

namespace FieldZenPro.Infrastructure.Services
{
    public class TenantScope : ITenantScope
    {
        private static readonly AsyncLocal<int?> Ambient = new();

        public int? CurrentTenantId => Ambient.Value;

        public IDisposable Begin(int tenantId)
        {
            var previous = Ambient.Value;
            Ambient.Value = tenantId;
            return new Restorer(previous);
        }

        private sealed class Restorer : IDisposable
        {
            private readonly int? _previous;
            private bool _disposed;
            public Restorer(int? previous) => _previous = previous;

            public void Dispose()
            {
                if (_disposed) return;
                _disposed = true;
                Ambient.Value = _previous;
            }
        }
    }
}
