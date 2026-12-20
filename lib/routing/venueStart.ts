import venues from "@/config/data-regions/venue-starts.json";
import type { PlaceResult } from "@/lib/geocoding/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import type { AccessPoint } from "./pedestrianAccess";

type VenueStart = Extract<AccessPoint, {kind:"meeting point"}>;
const normalize = (s:string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");

// A named alternative start, never a projection from a pin or a door inferred from a footprint.
export function venueStart(place: PlaceResult | null, now = Date.now()): VenueStart | undefined {
  const age = now - Date.parse(venues.reviewed);
  if (!place || !Number.isFinite(age) || age < 0 || age > 90 * 86400000 ||
      !isValidCoordinate(place.coordinate) || place.id.startsWith("selected:") ||
      place.id === "device-location" ||
      /^(map-selection|current-location|address|street|intersection|postcode|neighborhood|place|region|locality)$/i.test(place.category ?? "")) return;
  const name = normalize(place.name);
  const matches = venues.starts.filter(v => v.names.some(n => normalize(n) === name) &&
    isValidCoordinate(v) && v.maxOffset <= 420 &&
    coordinateDistanceMeters(place.coordinate, v) <= v.maxOffset);
  if (matches.length !== 1) return;
  const { label, description, guide, latitude, longitude } = matches[0];
  const target = {latitude, longitude};
  const meters = coordinateDistanceMeters(place.coordinate, target);
  if (meters < 3) return;
  return {kind:"meeting point", label, description, guide, target, meters};
}

export function stillOffered(chosen: AccessPoint | undefined, place: PlaceResult | null) {
  if (chosen?.kind !== "meeting point") return true;
  const current = venueStart(place);
  return current?.target.latitude === chosen.target.latitude &&
    current.target.longitude === chosen.target.longitude && current.label === chosen.label;
}
