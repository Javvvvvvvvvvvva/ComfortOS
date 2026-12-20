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

const MAPBOX_CREDIT =
  '<span class="map-credits">' +
  '<a href="https://www.mapbox.com/" target="_blank" rel="noopener noreferrer"><img src="/brand/mapbox-logo-black.png" alt="Mapbox"></a>' +
  '<span><a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener noreferrer">© Mapbox</a> ' +
  '<a href="https://www.openstreetmap.org/about" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> ' +
  '<a href="https://www.mapbox.com/map-feedback/" target="_blank" rel="noopener noreferrer">Improve this map</a> ' +
  '<a href="/data-sources" target="_blank" rel="noopener noreferrer">© Overture Maps Foundation</a></span></span>';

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
