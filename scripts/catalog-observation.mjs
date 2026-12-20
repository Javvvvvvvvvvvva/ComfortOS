import { readFileSync } from "node:fs";

// Keep the public check independent of application secrets, providers and npm installs.
const catalog = JSON.parse(readFileSync(new URL("../config/data-regions/us-states.json", import.meta.url), "utf8"));
const regions = new Map(catalog.jurisdictions.map(row => [row.code, row.fips]));

/** @returns {"ok" | "unavailable" | "failed"} */
export function catalogObservation(status, body) {
  if (status !== 200) return status >= 500 && status <= 599 ? "failed" : "unavailable";
  const rows = body?.jurisdictions;
  if (regions.size !== 51 || !regions.has("DC") || body?.summary?.jurisdictionCount !== regions.size ||
      body.summary.environmentalDataDeployedJurisdictionCount !== regions.size ||
      !Array.isArray(rows) || rows.length !== regions.size) return "failed";
  const missing = new Map(regions);
  for (const row of rows) {
    if (!row || !missing.has(row.code) || missing.get(row.code) !== row.fips ||
        row.environmentalData !== "nationwide-production") return "failed";
    missing.delete(row.code);
  }
  return missing.size ? "failed" : "ok";
}
