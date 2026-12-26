import { describe, it, expect } from "vitest";
import {
    getCountryProfile,
    formatCompanyMoney,
    detectCountryFromTimeZone,
    COUNTRY_OPTIONS,
    TIMEZONE_OPTIONS,
} from "../countryProfile";

describe("getCountryProfile", () => {
    it("defaults to Pakistan", () => {
        expect(getCountryProfile().code).toBe("PK");
        expect(getCountryProfile(null).code).toBe("PK");
        expect(getCountryProfile("ZZ").code).toBe("PK");
    });

    it("returns PK terminology", () => {
        const p = getCountryProfile("PK");
        expect(p.primaryTaxIdShort).toBe("NTN");
        expect(p.secondaryTaxIdShort).toBe("STRN");
        expect(p.nationalIdLabel).toBe("CNIC");
        expect(p.sampleCities[0]).toBe("Lahore");
        expect(p.defaultCurrency).toBe("PKR");
        expect(p.secondaryTaxJurisdictions.map((j) => j.value)).toEqual(["PRA", "SRB", "KPRA", "BRA"]);
    });

    it("returns US profile", () => {
        const p = getCountryProfile("us");
        expect(p.code).toBe("US");
        expect(p.primaryTaxIdShort).toBe("EIN");
        expect(p.primaryTaxName).toBe("Sales Tax");
        expect(p.defaultPrimaryTaxPercent).toBe(8.25);
        expect(p.planPricing).toEqual({ starter: 299, growth: 599, enterprise: 1199, currency: "USD" });
        expect(p.secondaryTaxJurisdictions.find((j) => j.value === "NY")?.rate).toBe(8.875);
    });

    it("has pricing and cities for every country option", () => {
        for (const o of COUNTRY_OPTIONS) {
            const p = getCountryProfile(o.value);
            expect(p.planPricing.growth).toBeGreaterThan(p.planPricing.starter);
            expect(p.sampleCities.length).toBeGreaterThan(0);
            expect(p.defaultCurrency).toBe(o.currency);
        }
        expect(TIMEZONE_OPTIONS.some((t) => t.value === "Asia/Karachi")).toBe(true);
    });
});

describe("formatCompanyMoney", () => {
    it("formats USD, GBP and EUR with symbols", () => {
        expect(formatCompanyMoney(1250.5, "USD")).toBe("$1,250.50");
        expect(formatCompanyMoney(1250.5, "GBP")).toBe("£1,250.50");
        expect(formatCompanyMoney(1250.5, "EUR")).toBe("€1,250.50");
    });

    it("formats PKR with 0 decimals and code prefix", () => {
        expect(formatCompanyMoney(25000, "PKR")).toBe("PKR 25,000");
        expect(formatCompanyMoney(25000)).toBe("PKR 25,000");
    });

    it("formats AED with code prefix and 2 decimals", () => {
        expect(formatCompanyMoney(1250, "AED")).toBe("AED 1,250.00");
    });

    it("handles negatives", () => {
        expect(formatCompanyMoney(-1250, "USD")).toBe("-$1,250.00");
        expect(formatCompanyMoney(-1250, "PKR")).toBe("-PKR 1,250");
    });

    it("treats null / undefined / NaN as zero", () => {
        expect(formatCompanyMoney(null, "USD")).toBe("$0.00");
        expect(formatCompanyMoney(undefined, "PKR")).toBe("PKR 0");
        expect(formatCompanyMoney(NaN, "USD")).toBe("$0.00");
    });

    it("honours decimals and compact options", () => {
        expect(formatCompanyMoney(1250.5, "USD", { decimals: 0 })).toBe("$1,251");
        expect(formatCompanyMoney(1250000, "USD", { compact: true })).toBe("$1.3M");
        expect(formatCompanyMoney(2500, "PKR", { compact: true })).toBe("PKR 2.5K");
    });
});

describe("detectCountryFromTimeZone", () => {
    it("maps browser time zones to a signup default", () => {
        expect(detectCountryFromTimeZone("America/Chicago")).toBe("US");
        expect(detectCountryFromTimeZone("Europe/London")).toBe("GB");
        expect(detectCountryFromTimeZone("Asia/Dubai")).toBe("AE");
        expect(detectCountryFromTimeZone("Asia/Riyadh")).toBe("SA");
        expect(detectCountryFromTimeZone("Asia/Karachi")).toBe("PK");
        expect(detectCountryFromTimeZone(undefined)).toBe("PK");
    });
});
