import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MapCredits } from "@/components/MapCredits";
import {
  createBasemapStyle,
  mapCredits,
} from "@/lib/map/basemap";
import { publicMapToken } from "@/lib/map/tilePolicy";
import { GET as retiredTiles } from "@/app/api/map/tiles/[z]/[x]/[y]/route";

test("managed maps require a verified dedicated browser key and never proxy tiles", () => {
  const env = { NODE_ENV: "production" as const, NEXT_PUBLIC_BASEMAP_PROVIDER: "mapbox-managed",
    MAPBOX_ACCESS_TOKEN: "pk.test.server", MAPBOX_BROWSER_TILE_TOKEN: "pk.test.browser" };
  assert.equal(publicMapToken(env), undefined);
  const verified = { ...env, MAPBOX_BROWSER_TILES_VERIFIED: "true" };
  for (const invalid of ["", env.MAPBOX_ACCESS_TOKEN, "sk.test.secret", "pk.test.path?extra"]) {
    assert.equal(publicMapToken({ ...verified, MAPBOX_BROWSER_TILE_TOKEN: invalid }), undefined);
  }
  assert.equal(publicMapToken({ ...verified, MAPBOX_SEARCH_ACCESS_TOKEN: env.MAPBOX_BROWSER_TILE_TOKEN }), undefined);
  const style = createBasemapStyle({provider: "mapbox-managed", publicTileToken: publicMapToken(verified)});
  const source = style.sources.basemap;
  assert.ok(source.type === "raster" && source.tiles?.[0].startsWith("https://api.mapbox.com/"));
  assert.ok(source.tiles?.[0].endsWith(env.MAPBOX_BROWSER_TILE_TOKEN));
  assert.equal(source.tiles?.length, 1);
  assert.ok(source.tiles?.[0].startsWith("https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/"));
  assert.equal(source.tileSize, 512);
  for (const link of ["https://www.mapbox.com/", "https://www.mapbox.com/about/maps/",
    "https://www.openstreetmap.org/about", "https://www.mapbox.com/map-feedback/"]) {
    assert.ok(source.attribution?.includes(`href="${link}"`));
  }
  assert.ok(!JSON.stringify(style).includes(env.MAPBOX_ACCESS_TOKEN));
  assert.match(source.attribution ?? "", /mapbox-logo-black.*openstreetmap.org\/about.*map-feedback/);
  const missing = createBasemapStyle({provider:"mapbox-managed"});
  assert.doesNotMatch(JSON.stringify(missing), /api\/map\/tiles|api\.mapbox\.com|tile\.openstreetmap/);
  assert.equal(retiredTiles().status, 410);
});

test("managed maps never use a custom proxy or replace mandatory credits with custom text", () => {
  const style = createBasemapStyle({
    provider: "mapbox-managed",
    publicTileToken: "pk.test.fake",
    tileUrlTemplate: "https://tiles.invalid/{z}/{x}/{y}",
    attribution: "Additional credit",
  });
  const source = style.sources.basemap;
  assert.ok(source.type === "raster");
  assert.doesNotMatch(JSON.stringify(source.tiles), /tiles\.invalid|api\/map\/tiles/);
  assert.match(source.attribution ?? "", /Mapbox.*OpenStreetMap.*Improve this map.*Additional credit/);
});

test("map credits reserve the original logo ratio and expose a named, dismissible dialog", () => {
  const html = renderToStaticMarkup(createElement(MapCredits, { loaded: true }));
  assert.ok(html.includes(`<picture><img src="${mapCredits.logo}" alt="Mapbox" width="800" height="180"`));
  const label = html.match(/<dialog[^>]*aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(label && html.includes(`<h2 id="${label}">Map credits</h2>`));
  assert.doesNotMatch(html, /<dialog[^>]*\b(?:role|tabindex)=/i);
  assert.match(html, /<button type="button" aria-label="Close map credits"/);
});

test("managed map credits keep the logo and feedback outside the disclosure, with all links inside", () => {
  const html = renderToStaticMarkup(createElement(MapCredits, { extra: "Extra <credit>", loaded: false }));
  const [rail, sheet] = html.split("<dialog");
  assert.match(rail, /data-intro="true"/);
  assert.match(rail, /href="https:\/\/www\.mapbox\.com\/".*mapbox-logo-black\.png" alt="Mapbox"/);
  assert.match(rail, /aria-label="Map credits" aria-haspopup="dialog"/);
  assert.match(sheet, /aria-label="Close map credits"/);
  for (const section of [rail, sheet]) {
    for (const url of ["https://www.mapbox.com/about/maps/", "https://www.openstreetmap.org/about",
      "https://www.mapbox.com/map-feedback/", "/data-sources"]) {
      assert.ok(section.includes(`href="${url}" target="_blank" rel="noopener noreferrer"`));
    }
    assert.match(section, /Extra &lt;credit&gt;/);
  }
});
