using Microsoft.Extensions.Configuration;
using FieldZenPro.Application.Interfaces;

namespace FieldZenPro.Infrastructure.Services
{
    public class PlatformAccess : IPlatformAccess
    {
        // Default owners until Platform:OwnerEmails is configured in the environment.
        private static readonly string[] DefaultOwners =
        {
            "usamamalikwork1@gmail.com", "usamamalikwork2@gmail.com", "usamamalikwork3@gmail.com",
            "usamamalikwork4@gmail.com", "usamamalikwork5@gmail.com", "usamamalikwork6@gmail.com",
            "usamamalikwork7@gmail.com"
        };

        private readonly HashSet<string> _owners;

        public PlatformAccess(IConfiguration configuration)
        {
            var configured = configuration.GetSection("Platform:OwnerEmails").Get<string[]>();
            var source = configured is { Length: > 0 } ? configured : DefaultOwners;
            _owners = new HashSet<string>(source.Select(e => e.Trim().ToLowerInvariant()));
        }

        public bool IsPlatformOwner(string? email)
            => !string.IsNullOrWhiteSpace(email) && _owners.Contains(email.Trim().ToLowerInvariant());

        public bool IsOwner(string? email) => IsPlatformOwner(email);
    }
}
