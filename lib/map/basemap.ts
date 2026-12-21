import type { StyleSpecification } from "maplibre-gl";

export type BasemapProviderMode = "osm-community" | "mapbox-managed" | "custom";

export type BasemapStyleOptions = {
  provider?: string;
  tileUrlTemplate?: string;
  attribution?: string;
  publicTileToken?: string;
};

export function isPublicTileToken(token: string | undefined): token is string {
  return typeof token === "string" && /^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

// Keep the raster source metadata and the responsive map control in sync.
export const mapCredits = {
  home: "https://www.mapbox.com/",
  logo: "/brand/mapbox-logo-black.png",
  mapbox: ["© Mapbox", "https://www.mapbox.com/about/maps/"],
  osm: ["© OpenStreetMap", "https://www.openstreetmap.org/about"],
  feedback: ["Improve this map", "https://www.mapbox.com/map-feedback/"],
  buildings: ["© Overture Maps Foundation", "/data-sources"],
} as const;

const MAPBOX_CREDIT =
  `<a href="${mapCredits.home}" target="_blank" rel="noopener noreferrer"><img src="${mapCredits.logo}" alt="Mapbox"></a> ` +
  [mapCredits.mapbox, mapCredits.osm, mapCredits.feedback, mapCredits.buildings]
    .map(([label, href]) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .join(" ");

export function createBasemapStyle(options: BasemapStyleOptions): StyleSpecification {
  const mode = normalizeBasemapProvider(options.provider, options.tileUrlTemplate);
  const tileUrl = mode !== "mapbox-managed" ? options.tileUrlTemplate?.trim() || OSM_TILE_URL
    : isPublicTileToken(options.publicTileToken)
      ? "https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}?access_token=" + options.publicTileToken
      : undefined;
  const extra = options.attribution?.trim();
  const attribution = mode === "mapbox-managed"
    ? [MAPBOX_CREDIT, extra].filter(Boolean).join(" ")
    : extra || '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';

  return {
    version: 8,
    sources: {
      basemap: {
        type: "raster",
        tiles: tileUrl ? [tileUrl] : [],
        tileSize: mode === "mapbox-managed" ? 512 : 256,
        attribution,
      },
    },
    layers: [
      {
        id: "basemap",
        type: "raster",
        source: "basemap",
      },
    ],
  };
}

export function normalizeBasemapProvider(value?: string, template?: string): BasemapProviderMode {
  if (!value) return template?.trim() ? "custom" : "osm-community";
  if (value === "mapbox-managed") return value;
  if (value === "custom") return value;
  return "osm-community";
}
