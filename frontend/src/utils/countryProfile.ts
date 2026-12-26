/**
 * Country / region profile registry.
 *
 * Single source of truth for everything that varies by tenant country:
 * currency, tax terminology, default tax rates, ID labels, sample data and plan pricing.
 * Everything defaults to Pakistan (PK / PKR) when the country is missing or unknown.
 */

export type CountryCode = "PK" | "US" | "AE" | "SA" | "GB" | "GLOBAL";

export interface TaxJurisdiction {
    /** Stable value stored on the record (e.g. "PRA", "TX"). */
    value: string;
    /** Human label shown in dropdowns. */
    label: string;
    /** Default percent for the jurisdiction. */
    rate: number;
}

export interface PlanPricing {
    starter: number;
    growth: number;
    enterprise: number;
    currency: string;
}

export interface CountryProfileConfig {
    code: CountryCode;
    name: string;
    defaultCurrency: string;
    currencySymbol: string;
    defaultTimeZone: string;
    primaryTaxIdLabel: string;
    primaryTaxIdShort: string;
    secondaryTaxIdLabel: string;
    secondaryTaxIdShort: string;
    primaryTaxName: string;
    secondaryTaxName: string;
    defaultPrimaryTaxPercent: number;
    defaultSecondaryTaxPercent: number;
    secondaryTaxJurisdictions: TaxJurisdiction[];
    nationalIdLabel: string;
    nationalIdPlaceholder: string;
    phonePlaceholder: string;
    sampleCities: string[];
    sampleClientPlaceholder: string;
    planPricing: PlanPricing;
}

const PROFILES: Record<CountryCode, CountryProfileConfig> = {
    PK: {
        code: "PK",
        name: "Pakistan",
        defaultCurrency: "PKR",
        currencySymbol: "PKR",
        defaultTimeZone: "Asia/Karachi",
        primaryTaxIdLabel: "NTN Number",
        primaryTaxIdShort: "NTN",
        secondaryTaxIdLabel: "STRN Number",
        secondaryTaxIdShort: "STRN",
        primaryTaxName: "GST",
        secondaryTaxName: "Provincial Sales Tax",
        defaultPrimaryTaxPercent: 18,
        defaultSecondaryTaxPercent: 16,
        secondaryTaxJurisdictions: [
            { value: "PRA", label: "PRA (Punjab) - 16%", rate: 16 },
            { value: "SRB", label: "SRB (Sindh) - 15%", rate: 15 },
            { value: "KPRA", label: "KPRA (KPK) - 15%", rate: 15 },
            { value: "BRA", label: "BRA (Balochistan) - 15%", rate: 15 },
        ],
        nationalIdLabel: "CNIC",
        nationalIdPlaceholder: "35202-1234567-1",
        phonePlaceholder: "+92 300 1234567",
        sampleCities: ["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad"],
        sampleClientPlaceholder: "Nishat Emporium Lahore",
        planPricing: { starter: 45000, growth: 85000, enterprise: 165000, currency: "PKR" },
    },
    US: {
        code: "US",
        name: "United States",
        defaultCurrency: "USD",
        currencySymbol: "$",
        defaultTimeZone: "America/Chicago",
        primaryTaxIdLabel: "EIN (Employer ID)",
        primaryTaxIdShort: "EIN",
        secondaryTaxIdLabel: "State Sales Tax Permit",
        secondaryTaxIdShort: "State Tax ID",
        primaryTaxName: "Sales Tax",
        secondaryTaxName: "State Sales Tax",
        defaultPrimaryTaxPercent: 8.25,
        defaultSecondaryTaxPercent: 0,
        secondaryTaxJurisdictions: [
            { value: "TX", label: "Texas (TX) - 8.25%", rate: 8.25 },
            { value: "CA", label: "California (CA) - 8.5%", rate: 8.5 },
            { value: "NY", label: "New York (NY) - 8.875%", rate: 8.875 },
            { value: "FL", label: "Florida (FL) - 7%", rate: 7 },
            { value: "IL", label: "Illinois (IL) - 8.25%", rate: 8.25 },
            { value: "OTHER", label: "Other / Custom", rate: 0 },
        ],
        nationalIdLabel: "Gov ID / SSN",
        nationalIdPlaceholder: "XXX-XX-1234",
        phonePlaceholder: "+1 (214) 555-0123",
        sampleCities: ["Dallas TX", "Houston TX", "Chicago IL", "Atlanta GA", "Phoenix AZ"],
        sampleClientPlaceholder: "Apex Logistics Center Dallas",
        planPricing: { starter: 299, growth: 599, enterprise: 1199, currency: "USD" },
    },
    AE: {
        code: "AE",
        name: "United Arab Emirates",
        defaultCurrency: "AED",
        currencySymbol: "AED",
        defaultTimeZone: "Asia/Dubai",
        primaryTaxIdLabel: "TRN (Tax Reg. No.)",
        primaryTaxIdShort: "TRN",
        secondaryTaxIdLabel: "Trade License No.",
        secondaryTaxIdShort: "License",
        primaryTaxName: "VAT",
        secondaryTaxName: "Excise / Other Tax",
        defaultPrimaryTaxPercent: 5,
        defaultSecondaryTaxPercent: 0,
        secondaryTaxJurisdictions: [
            { value: "STANDARD", label: "Standard VAT - 5%", rate: 5 },
            { value: "ZERO", label: "Zero-rated - 0%", rate: 0 },
            { value: "CUSTOM", label: "Custom", rate: 0 },
        ],
        nationalIdLabel: "Emirates ID",
        nationalIdPlaceholder: "784-1990-1234567-1",
        phonePlaceholder: "+971 50 123 4567",
        sampleCities: ["Dubai", "Abu Dhabi", "Sharjah"],
        sampleClientPlaceholder: "Al Noor Trading Dubai",
        planPricing: { starter: 1099, growth: 2199, enterprise: 4399, currency: "AED" },
    },
    SA: {
        code: "SA",
        name: "Saudi Arabia",
        defaultCurrency: "SAR",
        currencySymbol: "SAR",
        defaultTimeZone: "Asia/Riyadh",
        primaryTaxIdLabel: "VAT Registration No.",
        primaryTaxIdShort: "VAT No.",
        secondaryTaxIdLabel: "Commercial Reg. (CR)",
        secondaryTaxIdShort: "CR",
        primaryTaxName: "VAT",
        secondaryTaxName: "Withholding / Other Tax",
        defaultPrimaryTaxPercent: 15,
        defaultSecondaryTaxPercent: 0,
        secondaryTaxJurisdictions: [
            { value: "STANDARD", label: "Standard VAT - 15%", rate: 15 },
            { value: "ZERO", label: "Zero-rated - 0%", rate: 0 },
            { value: "CUSTOM", label: "Custom", rate: 0 },
        ],
        nationalIdLabel: "National ID / Iqama",
        nationalIdPlaceholder: "1012345678",
        phonePlaceholder: "+966 50 123 4567",
        sampleCities: ["Riyadh", "Jeddah", "Dammam"],
        sampleClientPlaceholder: "Al Rajhi Facilities Riyadh",
        planPricing: { starter: 1129, growth: 2249, enterprise: 4499, currency: "SAR" },
    },
    GB: {
        code: "GB",
        name: "United Kingdom",
        defaultCurrency: "GBP",
        currencySymbol: "£",
        defaultTimeZone: "Europe/London",
        primaryTaxIdLabel: "VAT Number",
        primaryTaxIdShort: "VAT No.",
        secondaryTaxIdLabel: "Company Reg. No. (CRN)",
        secondaryTaxIdShort: "CRN",
        primaryTaxName: "VAT",
        secondaryTaxName: "Other Tax",
        defaultPrimaryTaxPercent: 20,
        defaultSecondaryTaxPercent: 0,
        secondaryTaxJurisdictions: [
            { value: "STANDARD", label: "Standard VAT - 20%", rate: 20 },
            { value: "REDUCED", label: "Reduced VAT - 5%", rate: 5 },
            { value: "ZERO", label: "Zero-rated - 0%", rate: 0 },
            { value: "CUSTOM", label: "Custom", rate: 0 },
        ],
        nationalIdLabel: "NI Number",
        nationalIdPlaceholder: "QQ 12 34 56 C",
        phonePlaceholder: "+44 20 7946 0958",
        sampleCities: ["London", "Manchester", "Birmingham"],
        sampleClientPlaceholder: "Thames Retail Park London",
        planPricing: { starter: 239, growth: 479, enterprise: 949, currency: "GBP" },
    },
    GLOBAL: {
        code: "GLOBAL",
        name: "International / Other",
        defaultCurrency: "USD",
        currencySymbol: "$",
        defaultTimeZone: "UTC",
        primaryTaxIdLabel: "Tax ID",
        primaryTaxIdShort: "Tax ID",
        secondaryTaxIdLabel: "Registration No.",
        secondaryTaxIdShort: "Reg No.",
        primaryTaxName: "Tax",
        secondaryTaxName: "Other Tax",
        defaultPrimaryTaxPercent: 0,
        defaultSecondaryTaxPercent: 0,
        secondaryTaxJurisdictions: [
            { value: "NONE", label: "None - 0%", rate: 0 },
            { value: "CUSTOM", label: "Custom", rate: 0 },
        ],
        nationalIdLabel: "National / Gov ID",
        nationalIdPlaceholder: "Government ID number",
        phonePlaceholder: "+1 555 000 0000",
        sampleCities: ["Head Office", "North Region", "South Region"],
        sampleClientPlaceholder: "Global Logistics Hub Head Office",
        planPricing: { starter: 299, growth: 599, enterprise: 1199, currency: "USD" },
    },
};

export const DEFAULT_COUNTRY_CODE: CountryCode = "PK";

export function normalizeCountryCode(code?: string | null): CountryCode {
    const upper = (code ?? "").trim().toUpperCase();
    if (upper === "UK") return "GB";
    return (upper in PROFILES ? upper : DEFAULT_COUNTRY_CODE) as CountryCode;
}

export function getCountryProfile(code?: string | null): CountryProfileConfig {
    return PROFILES[normalizeCountryCode(code)];
}

export const COUNTRY_OPTIONS: { value: CountryCode; label: string; currency: string }[] = [
    { value: "PK", label: "Pakistan - PKR", currency: "PKR" },
    { value: "US", label: "United States - USD", currency: "USD" },
    { value: "AE", label: "United Arab Emirates - AED", currency: "AED" },
    { value: "SA", label: "Saudi Arabia - SAR", currency: "SAR" },
    { value: "GB", label: "United Kingdom - GBP", currency: "GBP" },
    { value: "GLOBAL", label: "International / Other - USD", currency: "USD" },
];

export const CURRENCY_OPTIONS: { value: string; label: string }[] = [
    { value: "PKR", label: "PKR - Pakistani Rupee" },
    { value: "USD", label: "USD - US Dollar" },
    { value: "AED", label: "AED - UAE Dirham" },
    { value: "SAR", label: "SAR - Saudi Riyal" },
    { value: "GBP", label: "GBP - British Pound" },
    { value: "EUR", label: "EUR - Euro" },
    { value: "CAD", label: "CAD - Canadian Dollar" },
    { value: "AUD", label: "AUD - Australian Dollar" },
];

export const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
    { value: "Asia/Karachi", label: "Pakistan (Asia/Karachi)" },
    { value: "America/New_York", label: "US Eastern (America/New_York)" },
    { value: "America/Chicago", label: "US Central (America/Chicago)" },
    { value: "America/Denver", label: "US Mountain (America/Denver)" },
    { value: "America/Los_Angeles", label: "US Pacific (America/Los_Angeles)" },
    { value: "Asia/Dubai", label: "UAE (Asia/Dubai)" },
    { value: "Asia/Riyadh", label: "Saudi Arabia (Asia/Riyadh)" },
    { value: "Europe/London", label: "United Kingdom (Europe/London)" },
    { value: "Europe/Berlin", label: "Central Europe (Europe/Berlin)" },
    { value: "Asia/Kolkata", label: "India (Asia/Kolkata)" },
    { value: "Australia/Sydney", label: "Australia (Australia/Sydney)" },
    { value: "UTC", label: "UTC" },
];

/** Suggest a country from the browser timezone (used as signup default). */
export function detectCountryFromTimeZone(tz?: string | null): CountryCode {
    const zone = tz ?? "";
    if (zone.startsWith("America/")) return "US";
    if (zone === "Europe/London") return "GB";
    if (zone === "Asia/Dubai") return "AE";
    if (zone === "Asia/Riyadh") return "SA";
    return "PK";
}

const CURRENCY_SYMBOLS: Record<string, string> = {
    USD: "$",
    GBP: "£",
    EUR: "€",
    CAD: "CA$",
    AUD: "A$",
};

export interface FormatMoneyOptions {
    decimals?: number;
    compact?: boolean;
}

/**
 * Format an amount for display in a company currency.
 * $1,250.50 | £1,250.50 | €1,250.50 | PKR 25,000 (0 decimals) | AED 1,250.00 | -$1,250.00 | -PKR 1,250
 */
export function formatCompanyMoney(
    amount: number | string | null | undefined,
    currencyCode?: string | null,
    options: FormatMoneyOptions = {}
): string {
    const currency = (currencyCode || "PKR").trim().toUpperCase() || "PKR";
    let value = typeof amount === "string" ? Number(amount) : amount ?? 0;
    if (typeof value !== "number" || !Number.isFinite(value)) value = 0;

    const decimals = options.decimals ?? (currency === "PKR" ? 0 : 2);
    const symbol = CURRENCY_SYMBOLS[currency];
    const prefix = symbol ?? `${currency} `;
    const negative = value < 0 && Math.abs(value) >= 0.5 * Math.pow(10, -decimals);
    const abs = Math.abs(value);

    let body: string;
    if (options.compact && abs >= 1000) {
        const units: [number, string][] = [
            [1e9, "B"],
            [1e6, "M"],
            [1e3, "K"],
        ];
        const [div, suffix] = units.find(([d]) => abs >= d) ?? [1, ""];
        const scaled = abs / div;
        body =
            scaled.toLocaleString("en-US", {
                minimumFractionDigits: 0,
                maximumFractionDigits: scaled >= 100 ? 0 : 1,
            }) + suffix;
    } else {
        body = abs.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        });
    }

    return `${negative ? "-" : ""}${prefix}${body}`;
}
