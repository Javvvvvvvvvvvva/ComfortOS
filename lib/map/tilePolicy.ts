import { isPublicTileToken, normalizeBasemapProvider } from "./basemap";

// Server only. A public-scope prefix alone does not prove URL restrictions or approval.
export function publicMapToken(env: NodeJS.ProcessEnv = process.env) {
  const token = env.MAPBOX_BROWSER_TILE_TOKEN?.trim();
  if (normalizeBasemapProvider(env.NEXT_PUBLIC_BASEMAP_PROVIDER, env.NEXT_PUBLIC_MAP_TILE_URL_TEMPLATE) !== "mapbox-managed" ||
      env.MAPBOX_BROWSER_TILES_VERIFIED !== "true" || !isPublicTileToken(token) ||
      token === env.MAPBOX_ACCESS_TOKEN?.trim() || token === env.MAPBOX_SEARCH_ACCESS_TOKEN?.trim()) return;
  return token;
}
