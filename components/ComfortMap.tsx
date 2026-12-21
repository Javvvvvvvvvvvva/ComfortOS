"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Layers2 } from "lucide-react";
import { BUILDING_PITCH, type BuildingView } from "@/lib/map/buildingView";
import { showBuildings, type ModelState, type ViewCache } from "@/lib/map/buildingController";
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type Map,
  type MapMouseEvent,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { FeatureCollection, LineString, MultiPolygon, Point, Polygon } from "geojson";
import type { Coordinate, LineStringGeometry } from "@/lib/geo/types";
import { MINNEAPOLIS_CENTER } from "@/lib/geo/types";
import type { ShadeAnalysisResult } from "@/lib/environment/shade/types";
import type { WindAnalysisResult } from "@/lib/environment/wind/types";
import type { RainAnalysisResult } from "@/lib/environment/rain/types";
import type { HeatAnalysisResult } from "@/lib/environment/heat/types";
import type { ComfortAnalysisResult } from "@/lib/comfort/types";
import { createBasemapStyle, normalizeBasemapProvider } from "@/lib/map/basemap";
import { groupStartPin, routeLines, type DisplayRoute, type routeEndpoints } from "@/lib/map/routeDisplay";
import { PUBLIC_PRODUCT_NAME } from "@/lib/brand";
import type { AccessSelection } from "@/lib/routing/pedestrianAccess";
import type { PinReferences } from "@/lib/routing/pinReferences";
import { mapLanding } from "@/lib/map/mapOrigin";
import { MapCredits } from "./MapCredits";

setWorkerUrl(maplibreWorkerUrl);

type SelectionMode = "origin" | "destination";

type ComfortMapProps = {
  references?: PinReferences;
  gapOutline?: [number,number][];
  pinEdit: { target: SelectionMode; origin?: Coordinate; destination?: Coordinate } | null;
  accessPreview: AccessSelection | null;
  missedMeeting?: Coordinate;
  publicTileToken?: string;
  enabled3D: boolean;
  setEnabled3D: (value: boolean) => void;
  buildingView: BuildingView | null;
  comparing: boolean;
  origin: Coordinate | null;
  destination: Coordinate | null;
  routeGeometry: LineStringGeometry | null;
  endpoints: ReturnType<typeof routeEndpoints>;
  comparisonRouteGeometries: DisplayRoute[];
  shadeAnalysis?: ShadeAnalysisResult | null;
  windAnalysis?: WindAnalysisResult | null;
  rainAnalysis?: RainAnalysisResult | null;
  heatAnalysis?: HeatAnalysisResult | null;
  comfortAnalysis?: ComfortAnalysisResult | null;
  showShadeDebug?: boolean;
  showWindDebug?: boolean;
  showRainDebug?: boolean;
  showHeatDebug?: boolean;
  showComfortDebug?: boolean;
  selectionMode: SelectionMode;
  focusCoordinate?: (Coordinate & {inspect?:boolean; meeting?:Coordinate}) | null;
  onMapSelect: (coordinate: Coordinate) => void;
  onViewportCenterChange?: (coordinate: Coordinate) => void;
};

const routeSourceId = "comfortos-route";
const routeLayerId = "comfortos-route-line";
const routeHaloLayerId = "comfortos-route-halo";
const shadeBuildingsSourceId = "comfortos-debug-buildings";
const shadeShadowsSourceId = "comfortos-debug-shadows";
const shadeSegmentsSourceId = "comfortos-debug-shade-segments";
const windSegmentsSourceId = "comfortos-debug-wind-segments";
const windVectorsSourceId = "comfortos-debug-wind-vectors";
const rainSegmentsSourceId = "comfortos-debug-rain-segments";
const heatSegmentsSourceId = "comfortos-debug-heat-segments";
const comfortSegmentsSourceId = "comfortos-debug-comfort-segments";
const emptyPolygonCollection: FeatureCollection<Polygon | MultiPolygon> = {
  type: "FeatureCollection",
  features: [],
};
const emptyLineCollection: FeatureCollection<LineString> = {
  type: "FeatureCollection",
  features: [],
};
const mapOptions = {
  provider: process.env.NEXT_PUBLIC_BASEMAP_PROVIDER,
  tileUrlTemplate: process.env.NEXT_PUBLIC_MAP_TILE_URL_TEMPLATE,
  attribution: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION,
};
const managed = normalizeBasemapProvider(mapOptions.provider, mapOptions.tileUrlTemplate) === "mapbox-managed";

export function ComfortMap({
  references,
  gapOutline,
  pinEdit,
  accessPreview,
  missedMeeting,
  publicTileToken,
  enabled3D,
  setEnabled3D,
  buildingView,
  comparing,
  origin,
  destination,
  routeGeometry,
  endpoints,
  comparisonRouteGeometries,
  shadeAnalysis,
  windAnalysis,
  rainAnalysis,
  heatAnalysis,
  comfortAnalysis,
  showShadeDebug = false,
  showWindDebug = false,
  showRainDebug = false,
  showHeatDebug = false,
  showComfortDebug = false,
  selectionMode,
  focusCoordinate,
  onMapSelect,
  onViewportCenterChange,
}: ComfortMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [streetError, setStreetError] = useState(false);
  const [slowStart, setSlowStart] = useState(false);
  const [modelState, setModelState] = useState<ModelState>("loading");
  const [views] = useState<ViewCache>(() => new globalThis.Map());
  const pitched = enabled3D && !pinEdit && (modelState === "visible" || modelState === "partial");
  const editing = pinEdit?.target;
  const draftRef = useRef<Marker | null>(null);
  const startPreview = useRef<Marker | null>(null);
  const meetingMarker = useRef<Marker | null>(null);
  const endPreview = useRef<Marker | null>(null);
  const originMarkerRef = useRef<Marker | null>(null);
  const destinationMarkerRef = useRef<Marker | null>(null);
  const originPinRef = useRef<Marker | null>(null);
  const destinationPinRef = useRef<Marker | null>(null);
  const onMapSelectRef = useRef(onMapSelect);
  const onViewportCenterChangeRef = useRef(onViewportCenterChange);

  useEffect(() => {
    onMapSelectRef.current = onMapSelect;
  }, [onMapSelect]);

  useEffect(() => {
    onViewportCenterChangeRef.current = onViewportCenterChange;
  }, [onViewportCenterChange]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current || mapLanding(window.location)) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: createBasemapStyle({ ...mapOptions, publicTileToken }),
      center: [MINNEAPOLIS_CENTER.longitude, MINNEAPOLIS_CENTER.latitude],
      zoom: 14.8,
      attributionControl: false,
    });

    map.addControl(new NavigationControl({ visualizePitch: true }), "top-left");
    if (!managed) map.addControl(new AttributionControl({ compact: false }), "bottom-right");
    const pending = window.setTimeout(() => setSlowStart(true), 1800);
    map.once("load", () => {
      window.clearTimeout(pending);
      setSlowStart(false);
      setLoaded(true);
    });
    const repaint = () => {
      if (!document.hidden) map.triggerRepaint();
    };
    document.addEventListener("visibilitychange", repaint);
    window.addEventListener("pageshow", repaint);
    map.on("error", event => {
      if ("sourceId" in event && event.sourceId === "basemap") setStreetError(true);
    });
    map.on("click", (event: MapMouseEvent) => {
      onMapSelectRef.current({
        latitude: event.lngLat.lat,
        longitude: event.lngLat.lng,
      });
    });
    const reportViewportCenter = () => {
      const center = map.getCenter();
      onViewportCenterChangeRef.current?.({
        latitude: center.lat,
        longitude: center.lng,
      });
    };
    map.on("moveend", reportViewportCenter);
    reportViewportCenter();

    mapRef.current = map;

    return () => {
      window.clearTimeout(pending);
      document.removeEventListener("visibilitychange", repaint);
      window.removeEventListener("pageshow", repaint);
      map.off("moveend", reportViewportCenter);
      map.remove();
      mapRef.current = null;
    };
  }, [publicTileToken]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    updateMarker(originMarkerRef, map, endpoints.origin?.point ?? origin, "origin");
    updateMarker(destinationMarkerRef, map, endpoints.destination?.point ?? destination, "destination");
    updateMarker(originPinRef, map, endpoints.origin?.gapMeters ? origin : null, "origin", true);
    updateMarker(destinationPinRef, map, endpoints.destination?.gapMeters ? destination : null, "destination", true);

    const start = originMarkerRef.current;
    const pin = originPinRef.current;
    const gap = endpoints.origin?.gapMeters;
    if (!start || !pin || !gap) return;

    const dot = start.getElement();
    const ring = pin.getElement();
    const layout = () => {
      const point = map.project(start.getLngLat());
      const { clientWidth, clientHeight } = map.getContainer();
      // Keep the original pin visible when panning the walk start off screen.
      const group = point.x >= 0 && point.x <= clientWidth && point.y >= 0 && point.y <= clientHeight
        && groupStartPin(point, map.project(pin.getLngLat()), ring.hidden);
      if (group === ring.hidden) return;
      ring.hidden = group;
      dot.classList.toggle("route-marker-grouped", group);
      dot.setAttribute("aria-label", group ? `Walk start, about ${gap} m from selected origin` : "Origin");
    };
    layout();
    map.on("move", layout);
    map.on("resize", layout);
    return () => {
      map.off("move", layout);
      map.off("resize", layout);
      ring.hidden = false;
      dot.classList.remove("route-marker-grouped");
      dot.setAttribute("aria-label", "Origin");
    };
  }, [origin, destination, endpoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updateMarker(startPreview, map, accessPreview?.origin?.target ?? null, "origin", false, true);
    updateMarker(endPreview, map, accessPreview?.destination?.target ?? null, "destination", false, true);
  }, [accessPreview, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updateMarker(meetingMarker, map, missedMeeting ?? null, "origin", false, true);
    const marker = meetingMarker.current?.getElement();
    if (marker) {
      marker.setAttribute("aria-label", "Selected meeting point");
      marker.classList.add("route-marker-meeting");
    }
  }, [missedMeeting, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updateMarker(draftRef, map, pinEdit?.[pinEdit.target] ?? null, editing ?? "origin", false, true);
  }, [pinEdit, editing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !enabled3D || editing) return;
    return showBuildings(map, routeHaloLayerId, buildingView, comparing, views, state => {
      setModelState(state);
      if (state === "failed") setEnabled3D(false);
    });
  }, [loaded, enabled3D, buildingView, comparing, views, setEnabled3D, editing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const pitch = pitched ? (routeGeometry ? 22 : BUILDING_PITCH) : 0;
    if (map.getPitch() !== pitch) map.jumpTo({ pitch });
  }, [loaded, pitched, routeGeometry]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!loaded) return;
    const drawRoute = () => {
      const existingSource = map.getSource(routeSourceId) as GeoJSONSource | undefined;
      const data = {
        type: "FeatureCollection" as const,
        features: routeLines(routeGeometry, comparisonRouteGeometries),
      };

      if (!existingSource) {
        map.addSource(routeSourceId, {
          type: "geojson",
          tolerance: 0,
          data,
        });
        map.addLayer({
          id: routeHaloLayerId,
          type: "line",
          source: routeSourceId,
          paint: {
            "line-color": [
              "case",
              ["boolean", ["get", "selected"], false],
              "#ffffff",
              "#6f756f",
            ],
            "line-width": [
              "case",
              ["boolean", ["get", "selected"], false],
              10,
              8,
            ],
            "line-opacity": [
              "case",
              ["boolean", ["get", "selected"], false],
              0.95,
              0.16,
            ],
            "line-blur": 0.5,
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
        map.addLayer({
          id: routeLayerId,
          type: "line",
          source: routeSourceId,
          paint: {
            "line-color": [
              "case",
              ["boolean", ["get", "selected"], false],
              "#4F8B85",
              "#6f756f",
            ],
            "line-width": [
              "case",
              ["boolean", ["get", "selected"], false],
              6,
              4,
            ],
            "line-opacity": [
              "case",
              ["boolean", ["get", "selected"], false],
              1,
              0.72,
            ],
          },
          layout: {
            "line-sort-key": ["case", ["boolean", ["get", "selected"], false], 1, 0],
            "line-cap": "round",
            "line-join": "round",
          },
        });
      } else {
        existingSource.setData(data);
      }
    };
    drawRoute();

    const frameRoute = () => {
      const boundsGeometry = routeGeometry;

      if (boundsGeometry) {
        const { clientWidth, clientHeight } = map.getContainer();
        // On compact maps the credit rail is outside the drawable viewport.
        const rail = managed && map.getContainer().parentElement!.clientHeight > clientHeight;
        if (clientHeight < (rail ? 120 : 150) || clientWidth < 190) return;
        const pad = clientWidth < 460 ? 44 : 68;
        if (editing) {
          const selected = editing === "origin" ? origin : destination;
          const point = endpoints[editing]?.point;
          if (selected && point) {
            // Pins are not ordered southwest to northeast. Seed by extension
            // so adding nearby paths cannot drop either previously fitted pin.
            const bounds = new LngLatBounds()
              .extend([selected.longitude, selected.latitude])
              .extend([point.longitude, point.latitude]);
            for(const focus of references?.focus ?? []) bounds.extend(focus);
            if (editing === "origin" && missedMeeting) bounds.extend([missedMeeting.longitude, missedMeeting.latitude]);
            const top = rail ? Math.min(90, clientHeight * 0.55) : Math.min(96, clientHeight * 0.36);
            const bottom = rail ? 28 : Math.min(82, clientHeight * 0.33);
            map.fitBounds(bounds, { padding: { top, bottom, left: 72, right: 72 },
              duration: 0, maxZoom: 19, pitch: 0 });
          }
          return;
        }
        const bounds = boundsGeometry.coordinates.reduce(
          (currentBounds, coordinate) => currentBounds.extend(coordinate),
          new LngLatBounds(
            boundsGeometry.coordinates[0],
            boundsGeometry.coordinates[0],
          ),
        );
        if (origin) bounds.extend([origin.longitude, origin.latitude]);
        if (missedMeeting) bounds.extend([missedMeeting.longitude, missedMeeting.latitude]);
        if (destination) bounds.extend([destination.longitude, destination.latitude]);
        const narrow = clientWidth <= 575;
        // The weather header is still present when route details shrink the map.
        const top = narrow && clientHeight >= (rail ? 241 : 285)
          ? 168 : Math.min(108, clientHeight * (rail ? 0.56 : 0.48));
        const bottom = Math.min(rail ? 32 : narrow ? 83 : 64, clientHeight - top - 24);
        const extra = 0.07 * clientWidth;
        map.fitBounds(bounds as LngLatBoundsLike, {
          padding: { top, right: pad + extra, bottom, left: pad + extra },
          duration: 0,
          maxZoom: 16,
        });
      }
    };

    frameRoute();
    map.on("resize", frameRoute);
    return () => { map.off("resize", frameRoute); };
  }, [comparisonRouteGeometries, routeGeometry, loaded, origin, destination, editing, endpoints, references, missedMeeting]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const source = "pin-references";
    if (!references && !gapOutline && !map.getSource(source)) return;
    const data:FeatureCollection<LineString|Point|Polygon> = {
      type:"FeatureCollection",
      features:(references?.lines ?? []).map(({kind,line})=>({
        type:"Feature", properties:{kind}, geometry:{type:"LineString",coordinates:line},
      })),
    };
    if (gapOutline) data.features.push({type:"Feature",properties:{kind:"gap-building"},
      geometry:{type:"Polygon",coordinates:[gapOutline]}});
    for (const door of references?.doors ?? []) {
      data.features.push({type:"Feature",properties:{kind:"door"},geometry:{type:"Point",coordinates:door.point}});
      if (door.trace) data.features.push({type:"Feature",properties:{kind:"footpath"},
        geometry:{type:"LineString",coordinates:door.trace}});
    }
    for (const rings of references?.surfaces ?? []) {
      data.features.push({type:"Feature",properties:{kind:"surface"},geometry:{type:"Polygon",coordinates:rings}});
    }
    const exists=!!map.getSource(source);
    upsertGeoJsonSource(map,source,data);
    if(exists) return;
    map.addLayer({
      id:source+"-gap-building",type:"fill",source,filter:["==","kind","gap-building"],
      paint:{"fill-color":"#ef730d","fill-opacity":0.62,"fill-outline-color":"#994000"},
    },routeHaloLayerId);
    map.addLayer({
      id:source+"-surface",type:"fill",source,minzoom:13,filter:["==","kind","surface"],
      paint:{"fill-color":"#164a9a","fill-opacity":0.48},
    },routeHaloLayerId);
    for(const kind of ["sidewalk","footpath","federal","path","stairs"]) {
      map.addLayer({
        id:source+"-"+kind, type:"line", source, minzoom:13,
        filter:kind==="federal" ? ["in","kind","census","nps"] :
          kind==="footpath" ? ["in","kind","footpath","fragment"] :
          kind==="sidewalk" ? ["in","kind","sidewalk","survey"] : ["==","kind",kind],
        paint:{
          "line-color":kind==="sidewalk"?"#164a9a":kind==="footpath"?"#90487c":kind==="stairs"?"#ad390d":"#945411",
          "line-width":kind==="stairs"?6:3.5,
          "line-dasharray":kind==="sidewalk"?[3,1]:kind==="footpath"?[1,1]:kind==="stairs"?[0.4,0.5]:[3,1,1,1],
        },
      },routeHaloLayerId);
    }
    map.addLayer({
      id:source+"-door",source,type:"circle",minzoom:13,filter:["==","kind","door"],
      paint:{"circle-radius":5,"circle-color":"#992755","circle-stroke-color":"#fff","circle-stroke-width":2},
    },routeHaloLayerId);
  },[loaded,references,gapOutline]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const drawShadeDebug = () => {
      const buildingData =
        showShadeDebug && shadeAnalysis?.debug?.buildings
          ? shadeAnalysis.debug.buildings
          : emptyPolygonCollection;
      const shadowData =
        showShadeDebug && shadeAnalysis?.debug?.shadows
          ? shadeAnalysis.debug.shadows
          : emptyPolygonCollection;
      const segmentData =
        showShadeDebug && shadeAnalysis?.debug?.segments
          ? shadeAnalysis.debug.segments
          : emptyLineCollection;

      upsertGeoJsonSource(map, shadeBuildingsSourceId, buildingData);
      upsertGeoJsonSource(map, shadeShadowsSourceId, shadowData);
      upsertGeoJsonSource(map, shadeSegmentsSourceId, segmentData);

      if (!map.getLayer("comfortos-debug-building-fill")) {
        map.addLayer({
          id: "comfortos-debug-building-fill",
          type: "fill",
          source: shadeBuildingsSourceId,
          paint: {
            "fill-color": "#14181c",
            "fill-opacity": 0.18,
          },
        });
      }

      if (!map.getLayer("comfortos-debug-building-outline")) {
        map.addLayer({
          id: "comfortos-debug-building-outline",
          type: "line",
          source: shadeBuildingsSourceId,
          paint: {
            "line-color": "#14181c",
            "line-width": 1,
            "line-opacity": 0.45,
          },
        });
      }

      if (!map.getLayer("comfortos-debug-shadow-fill")) {
        map.addLayer({
          id: "comfortos-debug-shadow-fill",
          type: "fill",
          source: shadeShadowsSourceId,
          paint: {
            "fill-color": "#2f5f8f",
            "fill-opacity": 0.24,
          },
        });
      }

      if (!map.getLayer("comfortos-debug-segment-line")) {
        map.addLayer({
          id: "comfortos-debug-segment-line",
          type: "line",
          source: shadeSegmentsSourceId,
          paint: {
            "line-color": [
              "interpolate",
              ["linear"],
              ["get", "shadeRatio"],
              0,
              "#d97757",
              1,
              "#4f8b85",
            ],
            "line-width": 8,
            "line-opacity": 0.86,
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      drawShadeDebug();
    } else {
      map.once("load", drawShadeDebug);
    }
  }, [shadeAnalysis, showShadeDebug]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const drawWindDebug = () => {
      const segmentData =
        showWindDebug && windAnalysis?.debug?.segments
          ? windAnalysis.debug.segments
          : emptyLineCollection;
      const vectorData =
        showWindDebug && windAnalysis?.debug?.windVectors
          ? windAnalysis.debug.windVectors
          : emptyLineCollection;

      upsertGeoJsonSource(map, windSegmentsSourceId, segmentData);
      upsertGeoJsonSource(map, windVectorsSourceId, vectorData);

      if (!map.getLayer("comfortos-debug-wind-segment-line")) {
        map.addLayer({
          id: "comfortos-debug-wind-segment-line",
          type: "line",
          source: windSegmentsSourceId,
          paint: {
            "line-color": [
              "interpolate",
              ["linear"],
              ["get", "estimatedExposureMps"],
              0,
              "#4f8b85",
              5,
              "#c1523a",
            ],
            "line-width": [
              "interpolate",
              ["linear"],
              ["get", "shelterFactor"],
              0,
              5,
              1,
              10,
            ],
            "line-opacity": 0.82,
            "line-dasharray": [2, 1.2],
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }

      if (!map.getLayer("comfortos-debug-wind-vector-line")) {
        map.addLayer({
          id: "comfortos-debug-wind-vector-line",
          type: "line",
          source: windVectorsSourceId,
          paint: {
            "line-color": "#14181c",
            "line-width": 2,
            "line-opacity": 0.62,
            "line-dasharray": [1, 0.8],
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }

      if (!map.getLayer("comfortos-debug-wind-vector-arrow")) {
        map.addLayer({
          id: "comfortos-debug-wind-vector-arrow",
          type: "symbol",
          source: windVectorsSourceId,
          layout: {
            "symbol-placement": "line",
            "symbol-spacing": 28,
            "text-field": ">",
            "text-size": 16,
            "text-allow-overlap": true,
            "text-rotation-alignment": "map",
            "text-keep-upright": false,
          },
          paint: {
            "text-color": "#14181c",
            "text-halo-color": "#f7f3ea",
            "text-halo-width": 1,
            "text-opacity": 0.72,
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      drawWindDebug();
    } else {
      map.once("load", drawWindDebug);
    }
  }, [windAnalysis, showWindDebug]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const drawRainDebug = () => {
      const segmentData =
        showRainDebug && rainAnalysis?.debug?.segments
          ? rainAnalysis.debug.segments
          : emptyLineCollection;

      upsertGeoJsonSource(map, rainSegmentsSourceId, segmentData);

      if (!map.getLayer("comfortos-debug-rain-segment-line")) {
        map.addLayer({
          id: "comfortos-debug-rain-segment-line",
          type: "line",
          source: rainSegmentsSourceId,
          paint: {
            "line-color": [
              "interpolate",
              ["linear"],
              ["get", "estimatedRainExposure"],
              0,
              "#4f8b85",
              0.45,
              "#4f73a7",
              1,
              "#304766",
            ],
            "line-width": [
              "interpolate",
              ["linear"],
              ["get", "coveredRatio"],
              0,
              8,
              1,
              5,
            ],
            "line-opacity": 0.82,
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      drawRainDebug();
    } else {
      map.once("load", drawRainDebug);
    }
  }, [rainAnalysis, showRainDebug]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const drawHeatDebug = () => {
      const segmentData =
        showHeatDebug && heatAnalysis?.debug?.segments
          ? heatAnalysis.debug.segments
          : emptyLineCollection;

      upsertGeoJsonSource(map, heatSegmentsSourceId, segmentData);

      if (!map.getLayer("comfortos-debug-heat-segment-line")) {
        map.addLayer({
          id: "comfortos-debug-heat-segment-line",
          type: "line",
          source: heatSegmentsSourceId,
          paint: {
            "line-color": [
              "interpolate",
              ["linear"],
              ["get", "totalHeatExposureCost"],
              0,
              "#4f8b85",
              1.6,
              "#d2a43b",
              3.8,
              "#b84d3d",
            ],
            "line-width": [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "directSunRatio"], 0],
              0,
              5,
              1,
              9,
            ],
            "line-opacity": 0.82,
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      drawHeatDebug();
    } else {
      map.once("load", drawHeatDebug);
    }
  }, [heatAnalysis, showHeatDebug]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const drawComfortDebug = () => {
      const segmentData =
        showComfortDebug && comfortAnalysis?.debug?.segments
          ? comfortAnalysis.debug.segments
          : emptyLineCollection;

      upsertGeoJsonSource(map, comfortSegmentsSourceId, segmentData);

      if (!map.getLayer("comfortos-debug-comfort-segment-line")) {
        map.addLayer({
          id: "comfortos-debug-comfort-segment-line",
          type: "line",
          source: comfortSegmentsSourceId,
          paint: {
            "line-color": [
              "interpolate",
              ["linear"],
              ["get", "comfortCostRate"],
              0,
              "#4f8b85",
              2.5,
              "#c9a227",
              5,
              "#c1523a",
            ],
            "line-width": 8,
            "line-opacity": 0.78,
          },
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      drawComfortDebug();
    } else {
      map.once("load", drawComfortDebug);
    }
  }, [comfortAnalysis, showComfortDebug]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCoordinate || !loaded) return;
    if (focusCoordinate.meeting && accessPreview?.origin?.kind==="meeting point" && !editing) {
      const bounds=new LngLatBounds()
        .extend([focusCoordinate.longitude,focusCoordinate.latitude])
        .extend([focusCoordinate.meeting.longitude,focusCoordinate.meeting.latitude]);
      const frameMeeting=()=>{
        const {clientWidth:w,clientHeight:h}=map.getContainer();
        if (w<190 || h<120) return;
        map.fitBounds(bounds,{padding:{top:Math.min(116,h*.36),bottom:Math.min(84,h*.30),
          left:Math.min(76,w*.2),right:Math.min(120,w*.3)},maxZoom:18,duration:0});
      };
      frameMeeting();
      map.on("resize",frameMeeting);
      return ()=>{map.off("resize",frameMeeting);};
    }
    if (routeGeometry && !focusCoordinate.inspect) return;

    if (focusCoordinate.inspect && references && !editing) {
      const p:[number,number]=[focusCoordinate.longitude,focusCoordinate.latitude];
      const bounds=new LngLatBounds(p,p);
      for(const focus of references.focus) bounds.extend(focus);
      // The sheet can resize after the map first fits the selected pin.
      const frameInspection=()=>{
        const {clientWidth:w,clientHeight:h}=map.getContainer();
        if (w<190 || h<120)return;
        const compact=w<490;
        map.fitBounds(bounds,{padding:{top:Math.min(112,h*.34),bottom:Math.min(85,h*.31),
          left:Math.min(64,w*.2),right:Math.min(compact?130:88,w*.34)},
          maxZoom:compact && references.inventory ? 16.5 : 17.5,duration:0, pitch:map.getPitch()});
      };
      frameInspection();
      map.on("resize",frameInspection);
      return ()=>{map.off("resize",frameInspection);};
    }
    if (editing)return;
    map.easeTo({
      center: [focusCoordinate.longitude, focusCoordinate.latitude],
      zoom: Math.max(map.getZoom(), focusCoordinate.inspect ? 18 : 15),
      duration: Math.abs(map.getCenter().lng - focusCoordinate.longitude) > 1 ? 0 : 650,
    });
  }, [focusCoordinate, routeGeometry, loaded, references, editing, accessPreview?.origin]);

  return (
    <div className="map-shell" data-selection-mode={selectionMode}>
      <div
        ref={containerRef}
        className={managed ? "map-canvas managed-map" : "map-canvas"}
        aria-label={`Interactive ${PUBLIC_PRODUCT_NAME} walking map`}
      />
      {managed && <MapCredits loaded={loaded} extra={mapOptions.attribution} />}
      {!editing && <div className="map-dimension" role="group" aria-label="Map view">
        <button type="button" title="Flat street map" aria-label="2D street map"
          aria-pressed={!enabled3D} onClick={() => { setEnabled3D(false); setModelState("loading"); }}>
          <Layers2 size={16} aria-hidden="true" />2D
        </button>
        <button type="button" title="3D buildings" aria-label="3D buildings"
          aria-pressed={enabled3D} onClick={() => {
            if (!enabled3D) { setModelState("loading"); setEnabled3D(true); }
          }}>
          <Box size={16} aria-hidden="true" />3D
        </button>
      </div>}
      {!editing && (enabled3D || modelState === "failed") && (
        <div className="building-status" role="status">
          {modelState === "failed" ? "3D unavailable" :
            modelState === "empty" ? "No height data" :
            modelState === "zoom" ? "Zoom in for 3D" :
            modelState === "loading" ? "Loading 3D..." :
            modelState === "partial" ? "Partial 3D" : null}
        </div>
      )}
      {streetError || (managed && !publicTileToken) ? (
        <div className="map-warning" role="status">Street map incomplete. Check your route before walking.</div>
      ) : slowStart ? (
        <div className="map-warning" role="status">Loading street map...</div>
      ) : null}
      <div className="sr-only" aria-live="polite">
        Map selection target: {selectionMode === "origin" ? "origin" : "destination"}.
      </div>
    </div>
  );
}

function upsertGeoJsonSource(
  map: Map,
  sourceId: string,
  data: FeatureCollection<Polygon | MultiPolygon | LineString | Point>,
) {
  const existingSource = map.getSource(sourceId) as GeoJSONSource | undefined;
  if (existingSource) {
    existingSource.setData(data);
    return;
  }

  map.addSource(sourceId, {
    type: "geojson",
    data,
  });
}

function updateMarker(
  markerRef: React.MutableRefObject<Marker | null>,
  map: Map,
  coordinate: Coordinate | null,
  kind: "origin" | "destination",
  pin = false,
  draft = false,
) {
  if (!coordinate) {
    markerRef.current?.remove();
    markerRef.current = null;
    return;
  }

  if (draft && markerRef.current && !markerRef.current.getElement().classList.contains(`route-marker-${kind}`)) {
    markerRef.current.remove();
    markerRef.current = null;
  }
  if (!markerRef.current) {
    const markerElement = document.createElement("div");
    markerElement.setAttribute("role", "img");
    markerElement.className = `route-marker route-marker-${kind}${pin ? " route-marker-pin" : ""}`;
    const label = kind === "origin" ? "Origin" : "Destination";
    if (draft) markerElement.classList.add("route-marker-draft");
    markerElement.setAttribute("aria-label", draft ? `New ${kind}` : pin ? `${label} selected point` : label);
    markerRef.current = new Marker({ element: markerElement, anchor: "center" })
      .setLngLat([coordinate.longitude, coordinate.latitude])
      .addTo(map);
    return;
  }

  markerRef.current.setLngLat([coordinate.longitude, coordinate.latitude]);
}
