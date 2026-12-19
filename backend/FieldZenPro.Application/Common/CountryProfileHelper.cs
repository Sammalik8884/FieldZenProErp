using System;
using System.Collections.Generic;

namespace FieldZenPro.Application.Common
{
    /// <summary>Immutable per-country defaults used for invoices, quotations, tax labels and onboarding.</summary>
    public sealed record CountryProfile(
        string Code,
        string CountryName,
        string DefaultCurrency,
        string DefaultTimeZone,
        string PrimaryTaxIdShort,
        string SecondaryTaxIdShort,
        string PrimaryTaxName,
        string SecondaryTaxName,
        decimal DefaultPrimaryTaxPercent,
        decimal DefaultSecondaryTaxPercent,
        string DeliveryTermsLine,
        string GoverningLawLine,
        string DefaultCity,
        decimal DefaultMonthlyFee);

    public static class CountryProfileHelper
    {
        public const string DefaultCountryCode = "PK";
        public const string DefaultCurrency = "PKR";
        public const string DefaultTimeZone = "Asia/Karachi";

        private static readonly Dictionary<string, CountryProfile> Profiles = new(StringComparer.OrdinalIgnoreCase)
        {
            ["PK"] = new CountryProfile("PK", "Pakistan", "PKR", "Asia/Karachi", "NTN", "STRN", "GST", "Provincial Sales Tax",
                18m, 16m, "Stock Available EX-Pakistan.",
                "Agreement governed by laws of Islamic Republic of Pakistan.", "Lahore", 25000m),
            ["US"] = new CountryProfile("US", "United States", "USD", "America/Chicago", "EIN", "State Tax ID", "Sales Tax", "State Tax",
                8.25m, 0m, "FOB Origin \u2014 Standard Commercial Freight.",
                "Agreement governed by applicable state and federal laws of the United States.", "Dallas, TX", 399m),
            ["AE"] = new CountryProfile("AE", "United Arab Emirates", "AED", "Asia/Dubai", "TRN", "Trade License", "VAT", "Other Tax",
                5m, 0m, "Delivery as per agreed commercial terms (Incoterms).",
                "Agreement governed by the laws of the United Arab Emirates.", "Dubai", 1399m),
            ["SA"] = new CountryProfile("SA", "Saudi Arabia", "SAR", "Asia/Riyadh", "VAT No.", "CR No.", "VAT", "Other Tax",
                15m, 0m, "Delivery as per agreed commercial terms (Incoterms).",
                "Agreement governed by the laws of the Kingdom of Saudi Arabia.", "Riyadh", 1499m),
            ["GB"] = new CountryProfile("GB", "United Kingdom", "GBP", "Europe/London", "VAT No.", "Company Reg.", "VAT", "Other Tax",
                20m, 0m, "Delivery as per agreed commercial terms (Incoterms).",
                "Agreement governed by the laws of England and Wales.", "London", 319m),
            ["GLOBAL"] = new CountryProfile("GLOBAL", "International", "USD", "UTC", "Tax ID", "Reg. No.", "Tax", "Other Tax",
                0m, 0m, "Delivery as per agreed commercial terms.",
                "Agreement governed by the laws agreed between the parties.", "Head Office", 399m),
        };

        /// <summary>Normalizes a free-form country code. Null/blank => PK; common aliases mapped; unknown => GLOBAL.</summary>
        public static string NormalizeCode(string? code)
        {
            if (string.IsNullOrWhiteSpace(code)) return DefaultCountryCode;
            var c = code.Trim().ToUpperInvariant();
            switch (c)
            {
                case "USA": return "US";
                case "UAE": return "AE";
                case "KSA": return "SA";
                case "UK": return "GB";
            }
            return Profiles.ContainsKey(c) ? c : "GLOBAL";
        }

        public static CountryProfile Get(string? code) => Profiles[NormalizeCode(code)];

        private static readonly (string Iana, string Windows)[] ZoneMap =
        {
            ("Asia/Karachi", "Pakistan Standard Time"),
            ("America/New_York", "Eastern Standard Time"),
            ("America/Chicago", "Central Standard Time"),
            ("America/Denver", "Mountain Standard Time"),
            ("America/Los_Angeles", "Pacific Standard Time"),
            ("Europe/London", "GMT Standard Time"),
            ("Asia/Dubai", "Arabian Standard Time"),
            ("Asia/Riyadh", "Arab Standard Time"),
        };

        /// <summary>Resolves an IANA or Windows time zone id. Never throws; falls back to UTC.</summary>
        public static TimeZoneInfo ResolveTimeZone(string? timeZoneId)
        {
            var id = string.IsNullOrWhiteSpace(timeZoneId) ? DefaultTimeZone : timeZoneId.Trim();
            var candidates = new List<string> { id };
            foreach (var (iana, win) in ZoneMap)
            {
                if (string.Equals(id, iana, StringComparison.OrdinalIgnoreCase)) candidates.Add(win);
                else if (string.Equals(id, win, StringComparison.OrdinalIgnoreCase)) candidates.Add(iana);
            }
            foreach (var cand in candidates)
            {
                try { return TimeZoneInfo.FindSystemTimeZoneById(cand); }
                catch { /* try next */ }
            }
            return TimeZoneInfo.Utc;
        }

        /// <summary>Current wall-clock time in the given tenant time zone (never throws).</summary>
        public static DateTime ConvertLocalNow(string? timeZoneId)
        {
            try { return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, ResolveTimeZone(timeZoneId)); }
            catch { return DateTime.UtcNow; }
        }

        /// <summary>Converts a UTC instant to the given tenant time zone (never throws).</summary>
        public static DateTime ConvertFromUtc(DateTime utc, string? timeZoneId)
        {
            try
            {
                var u = utc.Kind == DateTimeKind.Local ? utc.ToUniversalTime() : DateTime.SpecifyKind(utc, DateTimeKind.Utc);
                return TimeZoneInfo.ConvertTimeFromUtc(u, ResolveTimeZone(timeZoneId));
            }
            catch { return utc; }
        }
    }
}
