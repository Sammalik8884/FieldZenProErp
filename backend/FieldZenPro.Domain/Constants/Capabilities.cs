using System;
using System.Collections.Generic;
using FieldZenPro.Domain.Roles;

namespace FieldZenPro.Domain.Constants
{
    public static class Capabilities
    {
        public const string CeoOverride = "ceo.override";
        public const string DirectorApprove = "director.approve";
        public const string AccountsAccess = "accounts.access";
        public const string AccountsReleasePayment = "accounts.release_payment";
        public const string QuotationsApprove = "quotations.approve";
        public const string SupplyQuotationsAccess = "supply_quotations.access";
        public const string ProductsManage = "products.manage";
        public const string SalesTeamView = "sales.team_view";
        public const string SettingsManage = "settings.manage";

        public static readonly string[] All = new[]
        {
            CeoOverride,
            DirectorApprove,
            AccountsAccess,
            AccountsReleasePayment,
            QuotationsApprove,
            SupplyQuotationsAccess,
            ProductsManage,
            SalesTeamView,
            SettingsManage
        };

        public static IReadOnlySet<string> GetDefaultCapabilitiesForRoles(IEnumerable<string> roles)
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var raw in roles)
            {
                var r = (raw ?? string.Empty).Trim();
                if (string.Equals(r, Roles.Roles.Admin, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(r, "Admin", StringComparison.OrdinalIgnoreCase))
                {
                    foreach (var c in All) set.Add(c);
                }
                else if (string.Equals(r, Roles.Roles.Manager, StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(r, "Manager", StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(DirectorApprove);
                    set.Add(AccountsAccess);
                    set.Add(QuotationsApprove);
                    set.Add(SupplyQuotationsAccess);
                    set.Add(ProductsManage);
                    set.Add(SalesTeamView);
                    set.Add(SettingsManage);
                }
                else if (string.Equals(r, Roles.Roles.AccountsHead, StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(AccountsAccess);
                    set.Add(AccountsReleasePayment);
                }
                else if (string.Equals(r, Roles.Roles.AccountsAssistant, StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(AccountsAccess);
                }
                else if (string.Equals(r, Roles.Roles.Estimation, StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(SupplyQuotationsAccess);
                    set.Add(ProductsManage);
                }
                else if (string.Equals(r, Roles.Roles.ProcurementHead, StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(SupplyQuotationsAccess);
                    set.Add(ProductsManage);
                }
                else if (string.Equals(r, Roles.Roles.RegionalHead, StringComparison.OrdinalIgnoreCase))
                {
                    set.Add(SalesTeamView);
                }
            }
            return set;
        }
    }
}
