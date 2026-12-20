// Fixed public venue reference areas only. No geocoding, trips or device coordinates.
import { readFileSync, readdirSync } from "node:fs";

export function regions() {
  const { jurisdictions } = JSON.parse(readFileSync("config/data-regions/us-states.json"));
  const dir = "fixtures/routes/";
  return jurisdictions.map(({ code, name, bbox: [w, s, e, n] }) => {
    const prefix = code === "DC" ? "dc" : name.toLowerCase().replaceAll(" ", "-");
    const files = readdirSync(dir).filter(f => f.startsWith(prefix + "-stage-10-") && f.endsWith("-routes.json"));
    if (files.length !== 1) throw Error("Missing reference locations: " + code);
    const routes = JSON.parse(readFileSync(dir + files[0]));
    const areas = routes.flatMap(({ origin, destination }) => [origin, destination]).map(p => {
      if (!(p.longitude >= w && p.longitude <= e && p.latitude >= s && p.latitude <= n)) {
        throw Error("Outside region: " + code);
      }
      const x = Math.round(p.longitude * 1000) / 1000;
      const y = Math.round(p.latitude * 1000) / 1000;
      const box = meters => {
        const dy = meters / 110000, dx = dy / Math.cos(y * Math.PI / 180);
        return [x-dx, y-dy, x+dx, y+dy].map(c => +c.toFixed(6));
      };
      return { bounds: box(270), fetchBounds: box(415) };
    });
    return { code, name, areas, routes };
  });
}
