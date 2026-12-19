import type { CountryProfileConfig } from "./countryProfile";

/** Extra Pakistani city/region suggestions kept for PK tenants only (legacy hub list). */
const PK_EXTRA_CITIES = ["Peshawar", "Balochistan"];

/**
 * Build a de-duplicated (case-insensitive) city suggestion list:
 * country sample cities, PK legacy extras (PK only), then cities already used by the company's sites.
 */
export function buildCityOptions(
    countryProfile: Pick<CountryProfileConfig, "code" | "sampleCities">,
    siteCities: Array<string | null | undefined> = []
): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    const push = (value?: string | null) => {
        const city = (value ?? "").trim();
        if (!city) return;
        const key = city.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        result.push(city);
    };
    countryProfile.sampleCities.forEach(push);
    if (countryProfile.code === "PK") PK_EXTRA_CITIES.forEach(push);
    siteCities.forEach(push);
    return result;
}
