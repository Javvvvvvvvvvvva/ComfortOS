"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  ExternalLink,
  Gauge,
  Info,
  LocateFixed,
  MapPin,
  MapPinPen,
  RotateCcw,
  Search,
} from "lucide-react";
import type { Coordinate } from "@/lib/geo/types";
import type { RouteResult } from "@/lib/routing/types";
import { formatDetour, formatDistance, formatDuration } from "@/lib/geo/format";
import { SHOW_GAP_METERS } from "@/lib/routing/endpointFit";
import { adjustmentGap, closerWalk, displayedWalks, labelPin, pinTradeoff, routeEndpoints } from "@/lib/map/routeDisplay";
import { gapFootprint } from "@/lib/routing/gapReview";
import { isValidCoordinate } from "@/lib/geo/validation";
import { routeTargets, type AccessSelection } from "@/lib/routing/pedestrianAccess";
import { walkingPoints, type WalkingPoints } from "@/lib/routing/walkAreas";
import { doorDistances, pinLineGap, type PinReferences } from "@/lib/routing/pinReferences";
import { visitorGuide } from "@/lib/routing/pinInspection";
import { stillOffered, venueStart } from "@/lib/routing/venueStart";
import { preferFlat } from "@/lib/map/buildingView";
import { mapLanding, MAP_HOME } from "@/lib/map/mapOrigin";
import {
  requestComfortRouteComparison,
  requestFastestWalkingRoute,
} from "@/lib/routing/client";
import type { PlaceResult, PlaceSuggestion } from "@/lib/geocoding/types";
import {
  retrievePlace,
  reverseGeocode,
  searchPlaces,
} from "@/lib/geocoding/client";
import {
  messageForGeolocationStatus,
  statusFromGeolocationError,
  type GeolocationStatus,
} from "@/lib/geolocation/state";
import {
  normalizeSearchQuery,
  SEARCH_DEBOUNCE_MS,
  shouldRequestSearch,
} from "@/lib/search/searchBehavior";
import { requestWeatherBundle } from "@/lib/weather/client";
import { OBSERVATION_TTL_MS } from "@/lib/weather/freshness";
import { coordinateDistanceMeters, selectWeatherCoordinate } from "@/lib/weather/location";
import type { WeatherBundle } from "@/lib/weather/types";
import type { ShadeAnalysisResult } from "@/lib/environment/shade/types";
import type { WindAnalysisResult } from "@/lib/environment/wind/types";
import type { RainAnalysisResult } from "@/lib/environment/rain/types";
import type { HeatAnalysisResult } from "@/lib/environment/heat/types";
import type { SnowAnalysisResult } from "@/lib/environment/snow/types";
import type { ComfortAnalysisResult } from "@/lib/comfort/types";
import type {
  AnalyzedRouteCandidate,
  ComfortRouteComparisonResult,
} from "@/lib/comfort-routing/types";
import { EnvironmentSummary } from "./EnvironmentSummary";
import { decideRoutingContext } from "@/lib/comfort-routing/contextualMode";
import { describeShade, explainComfortRoute } from "@/lib/comfort-routing/explanations";
import { createRouteEvent, type ComfortRouteEvent } from "@/lib/comfort-routing/events";
import { PUBLIC_PRODUCT_NAME } from "@/lib/brand";

const pathNotes = {
  footpath: "within 3 m of a mapped footpath",
  sidewalk: "within 3 m of a mapped sidewalk",
  door: "main door mapped, walking link unknown",
  entry: "a door is mapped nearby, public entry unknown",
  corner: "several sidewalks meet nearby. Original pin kept",
  plaza: "inside a mapped pedestrian area",
  park: "near a mapped footpath and park trail",
};

const ComfortMap = lazy(async () => {
  const loaded = await import("./ComfortMap");
  return { default: loaded.ComfortMap };
});

type SelectionMode = "origin" | "destination";
type PinEdit = { target: SelectionMode; origin?: Coordinate; destination?: Coordinate };
type RouteState = "idle" | "loading" | "success" | "error";
type SearchState = "idle" | "loading" | "success" | "empty" | "error";
type WeatherState = "idle" | "loading" | "success" | "error";
type ShadeState = "idle" | "loading" | "success" | "error";
type WindState = "idle" | "loading" | "success" | "error";
type RainState = "idle" | "loading" | "success" | "error";
type HeatState = "idle" | "loading" | "success" | "error";
type SnowState = "idle" | "loading" | "success" | "error";
type ComfortState = "idle" | "loading" | "success" | "error";
type ContextualRouteLabel =
  | "Stay Warm"
  | "Stay Dry"
  | "Snow Comfort"
  | "Stay Cool"
  | "Comfort";
type ComfortAnalysisState =
  | { status: "idle" }
  | { status: "loading"; startedAt: string }
  | { status: "complete"; result: ComfortRouteComparisonResult }
  | { status: "limited"; reason: string; result?: ComfortRouteComparisonResult }
  | { status: "failed"; reason: string };
const COMFORT_ANALYSIS_TIMEOUT_MS = 12_000;

function subscribeViewPreference(notify: () => void) {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  preference.addEventListener("change", notify);
  return () => preference.removeEventListener("change", notify);
}

function defaultBuildings() {
  const device = navigator as Navigator & { deviceMemory?: number; connection?: {saveData?: boolean} };
  return !preferFlat({ memory: device.deviceMemory, cores: device.hardwareConcurrency,
    saveData: device.connection?.saveData, reduced: matchMedia("(prefers-reduced-motion: reduce)").matches });
}

export function ComfortOSApp({ publicTileToken, allowAreaCheck = false }: { publicTileToken?: string; allowAreaCheck?: boolean }) {
  // A cached document or an embedded browser may never reach the Worker redirect.
  // Gate the planner before its first client effect so it cannot load tiles there.
  const exhibition = useSyncExternalStore(noNavigation, onExhibition, () => false);
  useEffect(() => {
    if (onExhibition() && window.self === window.top) window.location.replace(MAP_HOME);
  }, []);
  if (exhibition) return (
    <main className="policy-page">
      <h1>Ahhway</h1>
      <a href={MAP_HOME} target="_top" rel="noreferrer">Open the walking map at ahhway.com</a>
    </main>
  );
  return <MapPlanner publicTileToken={publicTileToken} allowAreaCheck={allowAreaCheck} />;
}

const noNavigation = () => () => {};
const onExhibition = () => mapLanding(window.location) !== null;

function MapPlanner({ publicTileToken, allowAreaCheck }: { publicTileToken?: string; allowAreaCheck: boolean }) {
  const [trip, setTrip] = useState(0);
  const [selectedView, setShowBuildings] = useState<boolean>();
  const initialView = useSyncExternalStore(subscribeViewPreference, defaultBuildings, () => false);
  const showBuildings = selectedView ?? initialView;
  // A reset also discards the old viewport, proximity bias and search session.
  return <WalkPlanner key={trip} publicTileToken={publicTileToken} allowAreaCheck={allowAreaCheck} onReset={() => setTrip(t => t + 1)}
    showBuildings={showBuildings} setShowBuildings={setShowBuildings} />;
}

function PinReferenceLegend({references,endpoint}:{references:PinReferences;endpoint?:Coordinate}) {
  const gap=endpoint && pinLineGap(references,endpoint);
  const {kinds,doors}=references;
  const door=doorDistances(references);
  return (
    <div className="pin-reference-legend" role="status">
      <div>
        {(kinds.includes("sidewalk") || kinds.includes("survey")) && <span className="sidewalk-key">Sidewalk</span>}
        {!!references.surfaces?.length && <span className="surface-key">Sidewalk area</span>}
        {kinds.includes("stairs") && <span className="stairs-key">Steps</span>}
        {(kinds.includes("footpath") || kinds.includes("fragment") || doors?.some(d=>d.trace)) && <span className="footpath-key">Footpath</span>}
        {doors && <span className="door-key">{doors.length===1 ? doors[0].main ? "Main door" : "Door" : "Doors"}</span>}
        {(kinds.includes("census") || kinds.includes("nps")) && <span className="trail-key">Trail</span>}
        {kinds.includes("path") && <span className="trail-key">Path · may be shared</span>}
        <a href={references.inventory ? "/data-sources#inspection" : "/data-sources#pin-references"}
          target="_blank" rel="noopener noreferrer">Sources</a>
      </div>
      {gap && (gap.ambiguous ? "Multiple lines nearby. " :
        <>Route point: {gap.meters<1?"<1 m":"~"+formatDistance(gap.meters)} from a mapped {gap.kind}. </>)}
      {door && <>Door ~{formatDistance(door.offset)} from original pin. {door.along &&
        <>Mapped path to sidewalk ~{formatDistance(door.along)}. </>}</>}
      {doors && doors.length>1 && <>{doors.length} mapped doors. None selected. </>}
      {doors?.some(d=>d.stairs) && "Steps nearby. "}
      {references.wider && "Wider map (65–120 m). "}
      {doors ? "Access unverified. Not part of the route." : references.inventory ?
        "Map only. Access and connection to the pin unverified." : "No confirmed link to the pin."}
    </div>
  );
}

function WalkPlanner({ publicTileToken, onReset, showBuildings, setShowBuildings, allowAreaCheck }: {
  publicTileToken?: string; onReset: () => void; allowAreaCheck:boolean;
  showBuildings: boolean; setShowBuildings: (value: boolean) => void;
}) {
  const [origin, setOrigin] = useState<PlaceResult | null>(null);
  const [destination, setDestination] = useState<PlaceResult | null>(null);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("origin");
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeComparison, setRouteComparison] =
    useState<ComfortRouteComparisonResult | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [routeState, setRouteState] = useState<RouteState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<PlaceSuggestion[]>([]);
  const [searchSessionToken, setSearchSessionToken] = useState(() =>
    globalThis.crypto.randomUUID(),
  );
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [focusCoordinate, setFocusCoordinate] = useState<(Coordinate & {inspect?:boolean; meeting?:Coordinate}) | null>(null);
  const [mapViewportCenter, setMapViewportCenter] = useState<Coordinate | null>(null);
  const [weather, setWeather] = useState<WeatherBundle | null>(null);
  const [weatherNow, setWeatherNow] = useState(0);
  const [weatherState, setWeatherState] = useState<WeatherState>("idle");
  const [shadeAnalysis, setShadeAnalysis] = useState<ShadeAnalysisResult | null>(null);
  const [shadeState, setShadeState] = useState<ShadeState>("idle");
  const [windAnalysis, setWindAnalysis] = useState<WindAnalysisResult | null>(null);
  const [windState, setWindState] = useState<WindState>("idle");
  const [rainAnalysis, setRainAnalysis] = useState<RainAnalysisResult | null>(null);
  const [rainState, setRainState] = useState<RainState>("idle");
  const [heatAnalysis, setHeatAnalysis] = useState<HeatAnalysisResult | null>(null);
  const [heatState, setHeatState] = useState<HeatState>("idle");
  const [snowAnalysis, setSnowAnalysis] = useState<SnowAnalysisResult | null>(null);
  const [snowState, setSnowState] = useState<SnowState>("idle");
  const [comfortAnalysis, setComfortAnalysis] = useState<ComfortAnalysisResult | null>(null);
  const [comfortState, setComfortState] = useState<ComfortState>("idle");
  const [comfortAnalysisState, setComfortAnalysisState] =
    useState<ComfortAnalysisState>({ status: "idle" });
  const [events, setEvents] = useState<ComfortRouteEvent[]>([]);
  const [geolocationStatus, setGeolocationStatus] =
    useState<GeolocationStatus>("idle");
  const [tripEditorOpen, setTripEditorOpen] = useState(true);
  const [pinEdit, setPinEdit] = useState<PinEdit | null>(null);
  const [matched, setMatched] = useState<{
    origin:Coordinate; destination:Coordinate; points:WalkingPoints; checked:boolean;
  } | null>(null);
  const [checkingArea, setCheckingArea] = useState(false);
  const areaPrompt = useRef<HTMLDialogElement>(null);
  const areaRequest = useRef<AbortController | null>(null);
  const [requested, setRequested] = useState<AccessSelection>({});
  const [routed, setRouted] = useState<AccessSelection>({});
  const [pinChanges, setPinChanges] = useState<string[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const searchRequestId = useRef(0);
  const routeRequestId = useRef(0);
  const routeAbortController = useRef<AbortController | null>(null);
  const comfortAbortController = useRef<AbortController | null>(null);
  const locationPrompt = useRef<HTMLDialogElement>(null);
  const pendingPoint = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const sheet = panel.current;
    if (!sheet) return;
    const observer = new ResizeObserver(() => {
      sheet.parentElement?.style.setProperty("--sheet-height", sheet.offsetHeight + "px");
    });
    observer.observe(sheet);
    return () => {
      observer.disconnect();
      pendingPoint.current?.abort();
      routeAbortController.current?.abort();
      comfortAbortController.current?.abort();
      routeRequestId.current += 1;
    };
  }, []);

  const startPointRequest = useCallback(() => {
    pendingPoint.current?.abort();
    const controller = new AbortController();
    pendingPoint.current = controller;
    setGeolocationStatus("idle");
    return controller.signal;
  }, []);

  const originCoordinate = origin?.coordinate ?? null;
  const destinationCoordinate = destination?.coordinate ?? null;
  useEffect(() => {
    if (!originCoordinate || !destinationCoordinate) return;
    const controller = new AbortController();
    void walkingPoints(originCoordinate,destinationCoordinate,controller.signal).then(points => {
      if (!controller.signal.aborted) setMatched({origin:originCoordinate,destination:destinationCoordinate,points,checked:false});
    });
    return () => {
      controller.abort();
      areaRequest.current?.abort();
    };
  }, [originCoordinate,destinationCoordinate]);
  const current = matched?.origin === originCoordinate && matched.destination === destinationCoordinate ? matched : null;
  const inspecting=pinEdit?.target ?? (tripEditorOpen && focusCoordinate?.inspect ? selectionMode : null);
  const references=inspecting ? current?.points[inspecting].references : undefined;
  const meeting = current && !current.points.origin.option && !current.points.origin.water
    ? venueStart(origin) : undefined;
  const choices: AccessSelection = {
    origin: current?.points.origin.option ?? meeting, destination: current?.points.destination.option,
  };
  const outside = current && (!current.points.origin.covered || !current.points.destination.covered);
  async function checkArea() {
    areaPrompt.current?.close();
    if (!allowAreaCheck || !current || !outside || checkingArea) return;
    const controller = new AbortController();
    areaRequest.current = controller;
    setCheckingArea(true);
    const points = await walkingPoints(current.origin,current.destination,controller.signal,current.points);
    if (!controller.signal.aborted) {
      setMatched({...current,points,checked:true});
      setCheckingArea(false);
    }
  }
  const endpoints = useMemo(() => routeEndpoints(route?.geometry ?? null, originCoordinate, destinationCoordinate),
    [route, originCoordinate, destinationCoordinate]);
  const gaps = {
    origin: adjustmentGap(endpoints.origin, routed.origin),
    destination: adjustmentGap(endpoints.destination, routed.destination),
  };
  const originReview = current?.points.origin.review;
  const crossing = useMemo(() => !routed.origin && originCoordinate && endpoints.origin?.gapMeters
    ? gapFootprint(originReview,originCoordinate,endpoints.origin.point) : undefined,
    [originReview,originCoordinate,endpoints.origin,routed.origin]);
  const editingOutline = pinEdit?.target === "origin" && !pinEdit.origin ? crossing?.line : undefined;
  const closer = useMemo(() => current
    ? closerWalk(routeComparison, originCoordinate, destinationCoordinate, routed, originReview) : null,
    [routeComparison, originCoordinate, destinationCoordinate, routed, current, originReview]);
  const walks = useMemo(() => routeComparison ? displayedWalks(routeComparison, closer?.candidate) : [],
    [routeComparison, closer]);
  const weatherStart = (tripEditorOpen ? requested : routed).origin;
  const weatherCoordinate = selectWeatherCoordinate({
    selectedOrigin: weatherStart?.kind === "meeting point" ? weatherStart.target : originCoordinate,
  });
  const routingContext =
    routeComparison?.debug.context ??
    decideRoutingContext(weather, {
      rainCapable: false,
      snowCapable: false,
      heatCapable: false,
    });
  const rainCoverQuality =
    routeComparison?.debug.capabilities?.rainCover ?? "unavailable";
  const shadeReport = describeShade(shadeAnalysis);
  const debugMode =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("debug")
      : null;
  const showShadeDebug = debugMode === "shade" || debugMode === "environment";
  const showWindDebug = debugMode === "wind" || debugMode === "environment";
  const showComfortDebug = debugMode === "comfort" || debugMode === "environment";
  const showRoutingDebug = debugMode === "routing" || debugMode === "environment";
  const showRainDebug = debugMode === "rain" || debugMode === "environment";
  const showHeatDebug = debugMode === "heat" || debugMode === "environment";
  const showSnowDebug = debugMode === "snow" || debugMode === "environment";

  const recordEvent = useCallback((event: ComfortRouteEvent) => {
    setEvents((current) => [...current.slice(-24), event]);
  }, []);

  const resetAnalysisState = useCallback(() => {
    areaRequest.current?.abort();
    setCheckingArea(false);
    setMatched(null);
    setRequested({});
    setRouted({});
    setPinChanges([]);
    routeAbortController.current?.abort();
    comfortAbortController.current?.abort();
    setRoute(null);
    setRouteComparison(null);
    setSelectedCandidateId(null);
    setRouteState("idle");
    setShadeAnalysis(null);
    setShadeState("idle");
    setWindAnalysis(null);
    setWindState("idle");
    setRainAnalysis(null);
    setRainState("idle");
    setHeatAnalysis(null);
    setHeatState("idle");
    setSnowAnalysis(null);
    setSnowState("idle");
    setComfortAnalysis(null);
    setComfortState("idle");
    setComfortAnalysisState({ status: "idle" });
  }, []);

  useEffect(() => {
    if (!weatherCoordinate) {
      return;
    }

    const abortController = new AbortController();
    let busy = false;
    let due = 0;
    const refresh = async () => {
      if (document.hidden || abortController.signal.aborted) return;
      const now = Date.now();
      setWeatherNow(now);
      if (busy || now < due) return;
      busy = true;
      const first = due === 0;
      try {
        if (first) {
          setWeatherState("loading");
          setWeather(null);
        }
        const weatherBundle = await requestWeatherBundle(
          weatherCoordinate,
          abortController.signal,
        );
        if (abortController.signal.aborted) return;
        const received = Date.now();
        const expires = weatherBundle.current
          ? Date.parse(weatherBundle.current.timestamp) + OBSERVATION_TTL_MS
          : received + 2 * 60_000;
        const partial = !weatherBundle.current || !Number.isFinite(weatherBundle.current.temperatureC) ||
          !weatherBundle.hourlyForecast.length || weatherBundle.quality?.alertsAvailable === false;
        due = Math.min(received + (partial ? 1 : 5) * 60_000, expires);
        setWeatherNow(received);
        setWeather(weatherBundle);
        setWeatherState("success");
      } catch {
        if (abortController.signal.aborted) return;
        due = Date.now() + 60_000;
        setWeather(null);
        setWeatherState("error");
      } finally {
        busy = false;
      }
    };
    const timeout = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      abortController.abort();
    };
  }, [weatherCoordinate]);

  useEffect(() => {
    const normalizedQuery = normalizeSearchQuery(query);

    if (!shouldRequestSearch(normalizedQuery)) {
      return;
    }

    const requestId = searchRequestId.current + 1;
    searchRequestId.current = requestId;
    const abortController = new AbortController();

    const timeout = window.setTimeout(async () => {
      try {
        setSearchState("loading");
        setSearchError(null);
        const results = await searchPlaces(
          normalizedQuery,
          mapViewportCenter ??
            originCoordinate ??
            destinationCoordinate ??
            undefined,
          searchSessionToken,
          abortController.signal,
        );

        if (abortController.signal.aborted || searchRequestId.current !== requestId) return;

        setPlaces(results);
        setSearchState(results.length > 0 ? "success" : "empty");
      } catch (searchFailure) {
        if (abortController.signal.aborted || searchRequestId.current !== requestId) {
          return;
        }

        setPlaces([]);
        setSearchState("error");
        setSearchError(
          searchFailure instanceof Error
            ? searchFailure.message
            : "Unable to search places.",
        );
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeout);
      abortController.abort();
    };
  }, [
    destinationCoordinate,
    mapViewportCenter,
    originCoordinate,
    query,
    searchSessionToken,
  ]);

  function makeSelectedPointPlace(coordinate: Coordinate): PlaceResult {
    return {
      id: `selected:${coordinate.latitude.toFixed(6)},${coordinate.longitude.toFixed(6)}`,
      name: "Selected point",
      address: "Map pin",
      coordinate,
      category: "map-selection",
    };
  }

  const setPlaceForMode = useCallback(
    (place: PlaceResult, mode = selectionMode) => {
      if (mode === "origin") {
        setOrigin(place);
        setSelectionMode("destination");
      } else {
        setDestination(place);
      }

      routeRequestId.current += 1;
      setFocusCoordinate(place.coordinate);
      resetAnalysisState();
      setError(null);
    },
    [resetAnalysisState, selectionMode],
  );

  const handleMapSelect = useCallback(
    (coordinate: Coordinate) => {
      if (pinEdit) {
        if (routeState !== "loading" && isValidCoordinate(coordinate)) {
          setPinEdit({ ...pinEdit, [pinEdit.target]: coordinate });
          setError(null);
        }
        return;
      }
      const modeAtSelection = selectionMode;
      const pin = makeSelectedPointPlace(coordinate);
      setPlaceForMode(pin, modeAtSelection);

      const signal = startPointRequest();
      reverseGeocode(coordinate, signal)
        .then((place) => {
          if (signal.aborted || !place) return;
          const updatePoint = modeAtSelection === "origin" ? setOrigin : setDestination;
          updatePoint(current => labelPin(current, pin, place));
        })
        .catch(() => {
          // Map selection is already usable with raw coordinates.
        });
    },
    [selectionMode, setPlaceForMode, startPointRequest, pinEdit, routeState],
  );

  const canRoute = Boolean(originCoordinate && destinationCoordinate);

  async function calculateRoute() {
    const { start, end, used } = routeTargets(originCoordinate, destinationCoordinate,
      pinEdit ? routed : requested, pinEdit);
    if (!stillOffered(used.origin, origin)) {
      setRequested({});
      setPinEdit(null);
      setTripEditorOpen(true);
      setFocusCoordinate(originCoordinate);
      setError("That meeting point is no longer available. Review your start before continuing.");
      return;
    }
    if ((used.origin || used.destination) && start && end && coordinateDistanceMeters(start, end) < 5) {
      setError("These points are too close. Choose different points or use your original pins.");
      return;
    }
    if (!start) {
      setError("Choose an origin first.");
      setRouteState("error");
      return;
    }

    if (!end) {
      setError("Choose a destination first.");
      setRouteState("error");
      return;
    }

    areaRequest.current?.abort();
    setCheckingArea(false);
    setRouteState("loading");
    setError(null);
    setTripEditorOpen(false);
    setDetailsOpen(false);
    setSheetExpanded(false);
    const requestId = routeRequestId.current + 1;
    routeRequestId.current = requestId;
    routeAbortController.current?.abort();
    comfortAbortController.current?.abort();
    const fastestController = new AbortController();
    routeAbortController.current = fastestController;
    recordEvent(createRouteEvent("route_requested"));

    try {
      const departureTime = new Date().toISOString();
      const fastestRoute = await requestFastestWalkingRoute({
        origin: start,
        destination: end,
        departureTime,
      }, fastestController.signal);
      if (routeRequestId.current !== requestId) return;
      routeAbortController.current = null;
      setRequested(used);
      setRouted(used);

      // Commit the two new pins only once a replacement walk exists.
      if (pinEdit) {
        pendingPoint.current?.abort();
        const changes = [];
        if (pinEdit.origin && originCoordinate) {
          setOrigin({ ...makeSelectedPointPlace(start), name: "Adjusted start" });
          changes.push(`start ~${formatDistance(coordinateDistanceMeters(start, originCoordinate))}`);
        }
        if (pinEdit.destination && destinationCoordinate) {
          setDestination({ ...makeSelectedPointPlace(end), name: "Adjusted end" });
          changes.push(`end ~${formatDistance(coordinateDistanceMeters(end, destinationCoordinate))}`);
        }
        setPinChanges(changes);
        setPinEdit(null);
      }
      setRouteComparison(null);
      setShadeAnalysis(null);
      setWindAnalysis(null);
      setRainAnalysis(null);
      setHeatAnalysis(null);
      setSnowAnalysis(null);
      setComfortAnalysis(null);
      setRoute(fastestRoute);
      setRouteState("success");
      setSelectedCandidateId("fastest-pending");
      recordEvent(createRouteEvent("fastest_ready"));

      const comfortController = new AbortController();
      comfortAbortController.current = comfortController;
      setComfortAnalysisState({ status: "loading", startedAt: new Date().toISOString() });
      setShadeState("loading");
      setWindState("loading");
      setRainState("loading");
      setHeatState("loading");
      setSnowState("loading");
      setComfortState("loading");
      recordEvent(createRouteEvent("comfort_analysis_started"));
      const comfortTimeout = window.setTimeout(() => {
        comfortController.abort();
        if (routeRequestId.current !== requestId) return;
        setShadeState("error");
        setWindState("error");
        setRainState("error");
        setHeatState("error");
        setSnowState("error");
        setComfortState("error");
        setComfortAnalysisState({
          status: "failed",
          reason: "The comfort check is taking longer than expected.",
        });
      }, COMFORT_ANALYSIS_TIMEOUT_MS);

      requestComfortRouteComparison({
        includeBuildingView: showBuildings,
        origin: start,
        destination: end,
        departureTime,
        generationMode: "enhanced",
        generationPolicy: {
          maxCandidateAttempts: 4,
          maxConcurrentCandidateRequests: 3,
          maxEnvironmentAnalyzedCandidates: 5,
        },
        includeEnvironmentalDebug:
          showShadeDebug ||
          showWindDebug ||
          showComfortDebug ||
          showRainDebug ||
          showHeatDebug ||
          showSnowDebug,
      }, comfortController.signal)
        .then((comparison) => {
          window.clearTimeout(comfortTimeout);
          if (
            routeRequestId.current !== requestId ||
            comfortController.signal.aborted
          ) {
            return;
          }

          const selectedCandidate = comparison.comfort;
          const selectedId =
            comparison.fastest.id === comparison.comfort.id
              ? comparison.fastest.id
              : selectedCandidate.id;
          setRouteComparison(comparison);
          setSelectedCandidateId(selectedId);
          setRoute(selectedCandidate.route);
          applyCandidateEnvironmentalAnalysis(selectedCandidate);

          if (!hasComparableComfort(comparison)) {
            setComfortAnalysisState({
              status: "limited",
              reason: "Limited environmental data.",
              result: comparison,
            });
            recordEvent(createRouteEvent("comfort_analysis_limited"));
            return;
          }

          setComfortAnalysisState({ status: "complete", result: comparison });
          recordEvent(createRouteEvent("comfort_analysis_completed"));
          recordEvent(
            createRouteEvent(
              comparison.fastest.id === comparison.comfort.id
                ? "comfort_route_same"
                : "comfort_route_different",
            ),
          );
        })
        .catch((comfortError) => {
          window.clearTimeout(comfortTimeout);
          if (
            routeRequestId.current !== requestId ||
            comfortController.signal.aborted
          ) {
            return;
          }
          setShadeState("error");
          setWindState("error");
          setRainState("error");
          setHeatState("error");
          setSnowState("error");
          setComfortState("error");
          setComfortAnalysisState({
            status: "failed",
            reason:
              comfortError instanceof Error
                ? comfortError.message
                : "We could not finish the comfort check.",
          });
        });
    } catch (routeError) {
      if (routeRequestId.current !== requestId || fastestController.signal.aborted) return;
      routeAbortController.current = null;
      if (pinEdit) {
        setRouteState("success");
        setError("No updated walk available. Adjust the pin or keep your previous walk.");
        return;
      }
      setRoute(null);
      setRouteComparison(null);
      setSelectedCandidateId(null);
      setShadeAnalysis(null);
      setShadeState("idle");
      setWindAnalysis(null);
      setWindState("idle");
      setComfortAnalysis(null);
      setComfortState("idle");
      setComfortAnalysisState({ status: "idle" });
      setError(
        routeError instanceof Error
          ? routeError.message
          : "Unable to calculate a walking route.",
      );
      setRouteState("error");
      setTripEditorOpen(true);
    }
  }

  function clearRoute() {
    pendingPoint.current?.abort();
    onReset();
  }

  async function selectSearchResult(suggestion: PlaceSuggestion) {
    const signal = startPointRequest();
    try {
      setSearchState("loading");
      setSearchError(null);
      const place = suggestion.coordinate
        ? { ...suggestion, coordinate: suggestion.coordinate }
        : await retrievePlace(suggestion.id, searchSessionToken, signal);

      if (signal.aborted) return;
      setPlaceForMode(place);
      setQuery("");
      setPlaces([]);
      setSearchSessionToken(globalThis.crypto.randomUUID());
      setSearchState("idle");
    } catch (searchFailure) {
      if (signal.aborted) return;
      setSearchState("error");
      setSearchError(
        searchFailure instanceof Error
          ? searchFailure.message
          : "Unable to load the selected place.",
      );
    }
  }

  function handleQueryChange(value: string) {
    setQuery(value);

    if (!shouldRequestSearch(value)) {
      setPlaces([]);
      setSearchState("idle");
      setSearchError(null);
    }
  }

  function useCurrentLocation() {
    locationPrompt.current?.close();
    const signal = startPointRequest();
    if (!navigator.geolocation) {
      setGeolocationStatus("unavailable");
      return;
    }

    setGeolocationStatus("requesting");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (signal.aborted) return;
        const coordinate = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        const currentLocation: PlaceResult = {
          id: "device-location",
          name: "Current location",
          address: "Device location",
          coordinate,
          category: "current-location",
        };

        setQuery("");
        setPlaces([]);
        setSearchState("idle");
        setSearchError(null);
        routeRequestId.current += 1;
        setOrigin(currentLocation);
        setSelectionMode("destination");
        setFocusCoordinate(coordinate);
        resetAnalysisState();
        setError(null);
        setGeolocationStatus("granted");
      },
      (geoError) => {
        if (signal.aborted) return;
        setGeolocationStatus(statusFromGeolocationError(geoError));
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      },
    );
  }

  const geolocationMessage = messageForGeolocationStatus(geolocationStatus);
  function focusTripPoint(mode: SelectionMode) {
    if (routeState==="loading") return;
    setSelectionMode(mode);
    const point = mode === "origin" ? originCoordinate : destinationCoordinate;
    if (!point) {setFocusCoordinate(null);return;}
    setFocusCoordinate({...point,inspect:true});
    setSheetExpanded(false);
  }
  const activePointLabel = selectionMode === "origin" ? "origin" : "destination";
  const comparisonRouteGeometries = useMemo(() =>
    walks
      .map((candidate) => ({
        id: candidate.id,
        role: candidate.role,
        geometry: candidate.route.geometry,
        selected: candidate.id === selectedCandidateId,
      })), [walks, selectedCandidateId]);

  function adjustPin(target: SelectionMode) {
    setPinEdit(previous => ({ ...previous, target }));
    setDetailsOpen(false);
    setSheetExpanded(false);
    setError(null);
    panel.current?.scrollTo(0, 0);
  }

  function selectRouteCandidate(candidateId: string) {
    const candidate = walks.find((value) => value.id === candidateId);
    if (!candidate) return;

    setSelectedCandidateId(candidate.id);
    setRoute(candidate.route);
    applyCandidateEnvironmentalAnalysis(candidate);
    recordEvent(createRouteEvent("route_selected", { role: candidate.role }));
  }

  function applyCandidateEnvironmentalAnalysis(candidate: AnalyzedRouteCandidate) {
    setShadeAnalysis(candidate.shadeAnalysis ?? null);
    setShadeState(candidate.shadeAnalysis ? "success" : "error");
    setWindAnalysis(candidate.windAnalysis ?? null);
    setWindState(candidate.windAnalysis ? "success" : "error");
    setRainAnalysis(candidate.rainAnalysis ?? null);
    setRainState(candidate.rainAnalysis ? "success" : "error");
    setHeatAnalysis(candidate.heatAnalysis ?? null);
    setHeatState(candidate.heatAnalysis ? "success" : "error");
    setSnowAnalysis(candidate.snowAnalysis ?? null);
    setSnowState(candidate.snowAnalysis ? "success" : "error");
    setComfortAnalysis(candidate.comfortAnalysis ?? null);
    setComfortState(candidate.comfortAnalysis ? "success" : "error");
  }

  return (
    <main className="app-shell">
      {allowAreaCheck && <dialog ref={areaPrompt} className="location-prompt" aria-labelledby="walk-check-title">
        <h2 id="walk-check-title">Check nearby sidewalks?</h2>
        <p>For points without local data, Ahhway asks Dresel Systems in Germany for a map area
          around a roughly 500 m grid cell. This can reveal the neighborhood. The provider logs
          the area and our server IP for 14 days.</p>
          <p>No names, addresses or exact pins are included in the query. You can skip this check and use
          your pins. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy notice</a></p>
        <div>
          <button type="button" onClick={() => areaPrompt.current?.close()}>Cancel</button>
          <button type="button" onClick={() => void checkArea()}>Check once</button>
        </div>
      </dialog>}
      <dialog ref={locationPrompt} className="location-prompt" aria-labelledby="location-title"
        aria-describedby="location-purpose location-choice">
        <h2 id="location-title">Use your location for this walk?</h2>
        <p id="location-purpose">Ahhway uses one precise location as your start. Mapbox sees the map
          area and receives your trip points when you request a route. The National Weather Service
          receives a rounded point via Ahhway. Building queries cover the route area.</p>
        <p id="location-choice">No background tracking. Reset clears this trip. You can search or pick
          a pin instead. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy notice</a></p>
        <div>
          <button type="button" onClick={() => locationPrompt.current?.close()}>Cancel</button>
          <button type="button" onClick={useCurrentLocation}>Use location once</button>
        </div>
      </dialog>
      <Suspense
        fallback={<div className="map-shell map-loading" role="status" aria-label="Loading map" />}
      >
        <ComfortMap
          accessPreview={tripEditorOpen ? requested : null}
          missedMeeting={!tripEditorOpen && routed.origin?.kind==="meeting point" &&
            gaps.origin?.reference==="selected point" ? routed.origin.target : undefined}
          references={references}
          gapOutline={editingOutline}
          pinEdit={pinEdit}
          publicTileToken={publicTileToken}
          enabled3D={showBuildings}
          setEnabled3D={setShowBuildings}
          buildingView={routeComparison?.buildingView ?? null}
          comparing={comfortAnalysisState.status === "loading"}
          origin={originCoordinate}
          destination={destinationCoordinate}
          routeGeometry={route?.geometry ?? null}
          endpoints={endpoints}
          comparisonRouteGeometries={comparisonRouteGeometries}
          shadeAnalysis={shadeAnalysis}
          windAnalysis={windAnalysis}
          rainAnalysis={rainAnalysis}
          heatAnalysis={heatAnalysis}
          comfortAnalysis={comfortAnalysis}
          showShadeDebug={showShadeDebug}
          showWindDebug={showWindDebug}
          showRainDebug={showRainDebug}
          showHeatDebug={showHeatDebug}
          showComfortDebug={showComfortDebug}
          selectionMode={pinEdit?.target ?? selectionMode}
          focusCoordinate={tripEditorOpen ? focusCoordinate : null}
          onMapSelect={handleMapSelect}
          onViewportCenterChange={setMapViewportCenter}
        />
      </Suspense>

      <section className="top-chrome" aria-label="Current map context">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-copy">
            <h1>{PUBLIC_PRODUCT_NAME}</h1>
            <span>the nicer walk</span>
          </span>
        </div>
        <EnvironmentSummary weather={weather} state={weatherState} now={weatherNow} />
      </section>

      <section
        ref={panel}
        className={`bottom-sheet ${route ? "has-route" : "planning"} ${
          sheetExpanded ? "expanded" : ""
        }`}
        aria-label="Walking route controls"
      >
        <header className="sheet-header">
          <div>
            <p className="eyebrow">A route for right now</p>
            <h2>
              {pinEdit ? (pinEdit.target === "origin" ? "Adjust start" : "Adjust end")
                : route ? "Pick your walk" : origin ? "Where to?" : "Where are we starting?"}
            </h2>
          </div>
          <div className="sheet-tools">
            <details className="product-menu">
              <summary aria-label="Product information" title="Product information">
                <Info size={18} />
              </summary>
              <nav aria-label="Coverage, privacy, terms, data sources, and support">
                <Link href="/coverage">Coverage</Link>
                <Link href="/data-sources">Data sources</Link>
                <Link href="/privacy">Privacy</Link>
                <Link href="/terms">Terms</Link>
                <Link href="/support">Support</Link>
              </nav>
            </details>
            <button
              type="button"
              className="sheet-size-action"
              aria-label={sheetExpanded ? "Collapse route panel" : "Expand route panel"}
              title={sheetExpanded ? "Collapse panel" : "Expand panel"}
              onClick={() => setSheetExpanded((current) => !current)}
            >
              {sheetExpanded ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
            </button>
          </div>
        </header>

        <nav className="trip-privacy" aria-label="Privacy policies">
          <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a>
          <a href="/health-privacy" target="_blank" rel="noopener noreferrer">Consumer health data privacy</a>
        </nav>

        {weather?.alerts[0] ? (
          <div className="weather-alert" role="alert">
            <span className="eyebrow">Official weather alert</span>
            <strong>{weather.alerts[0].event}</strong>
            <span>{weather.alerts[0].headline ?? "Active NWS alert."}</span>
          </div>
        ) : weather?.quality?.alertsAvailable === false || weatherState === "error" ? (
          <div className="weather-alert" role="status">Weather alerts unavailable.</div>
        ) : null}

        {!pinEdit && !places.length && (["origin","destination"] as const).map(key=>{
          const place=key==="origin"?origin:destination;
          const guide=key==="origin" && meeting ? {url:meeting.guide,label:"Visitor info"}
            : current?.points[key].option ? undefined : visitorGuide(place);
          const water=current?.points[key].water;
          if(!guide && !water)return null;
          return <p className={water ? "access-note water-note" : "access-note"} key={key}>
            {key==="origin"?"Start":"End"}: {water && <span role="status">
              Pin overlaps <a href="/data-sources#inspection" target="_blank" rel="noreferrer">mapped water</a>.
              Check the pin or bridge.{" "}
            </span>}
            {guide && <a className="visitor-guide" href={guide.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
              aria-label={guide.label+" for "+place?.name+" (external)"}>{guide.label} <ExternalLink size={13} aria-hidden="true" /></a>}
          </p>;
        })}
        {pinEdit && (
          <div className="pin-editor">
            <div className="pin-actions" role="group" aria-label="Adjust trip points">
              {(["origin", "destination"] as const).map(key => gaps[key] && (
                <button key={key} type="button" aria-pressed={pinEdit.target === key}
                  disabled={routeState === "loading"} onClick={() => adjustPin(key)}>
                  <span className={`point-dot ${key}-dot`} aria-hidden="true" />
                  {key === "origin" ? "Start" : "End"}
                  {pinEdit[key] ? <Check aria-label="Edited" size={16} /> : null}
                </button>
              ))}
            </div>
            <p role="status">{pinEdit[pinEdit.target] ? "New pin selected. " : ""}
              {!pinEdit[pinEdit.target] && gaps[pinEdit.target] && <>~{formatDistance(gaps[pinEdit.target]!.meters)} from {gaps[pinEdit.target]!.reference}. </>}
              {editingOutline && "Orange marks a building in the gap. "}
              Access unverified.
            </p>
            {references && <PinReferenceLegend references={references} endpoint={endpoints[pinEdit.target]?.point} />}
            <button type="button" className="pin-place" disabled={routeState === "loading"}
              onClick={() => {
                const point = endpoints[pinEdit.target]?.point;
                if (point) setPinEdit({ ...pinEdit, [pinEdit.target]: point });
                setError(null);
              }}>
              <MapPin size={16} aria-hidden="true" />
              {pinEdit.target === "origin" ? "Move pin to route start" : "Move pin to route end"}
            </button>
            <div className="pin-actions">
              <button type="button" disabled={routeState === "loading"}
                onClick={() => { setPinEdit(null); setError(null); }}>Cancel</button>
              <button type="button" className="pin-confirm"
                disabled={(!pinEdit.origin && !pinEdit.destination) || routeState === "loading"}
                onClick={calculateRoute}>
                {routeState === "loading" ? "Updating..." : "Update route"}
              </button>
            </div>
          </div>
        )}
        {route && !tripEditorOpen && !pinEdit ? (
          <button
            type="button"
            className="trip-summary"
            onClick={() => {
              setTripEditorOpen(true);
              setSheetExpanded(true);
            }}
          >
            <span className="trip-summary-points" aria-hidden="true">
              <span className="point-dot origin-dot" />
              <span className="trip-line" />
              <span className="point-dot destination-dot" />
            </span>
            <span className="trip-summary-copy">
              <span>{origin?.name ?? "Origin"}</span>
              <strong>{destination?.name ?? "Destination"}</strong>
            </span>
            <span className="trip-edit-label">Change</span>
          </button>
        ) : null}

        {!route || tripEditorOpen ? (
          <div className="trip-editor">
            <div className="point-grid" role="group" aria-label="Trip points">
              <button
                type="button"
                className={`point-row ${selectionMode === "origin" ? "active" : ""}`}
                aria-pressed={selectionMode === "origin"}
                onClick={() => focusTripPoint("origin")}
                title={origin ? current?.points.origin.references?.doors ? "Show mapped doors near start" :
                  current?.points.origin.references ? "Show mapped paths near start" : "Zoom to start pin" : undefined}
              >
                <span className="point-dot origin-dot" aria-hidden="true" />
                <span>
                  <span className="point-label">Origin{current?.points.origin.references?.wider ? " · Wider map" :
                    current?.points.origin.references?.doors ? " · Mapped doors" :
                    current?.points.origin.references && " · Nearby paths"}</span>
                  <strong>{origin?.name ?? "Pick a starting point"}</strong>
                  {origin ? <small>{origin.address ?? "Selected place"}</small> : null}
                </span>
                {origin && <MapPinPen size={17} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className={`point-row ${selectionMode === "destination" ? "active" : ""}`}
                aria-pressed={selectionMode === "destination"}
                onClick={() => focusTripPoint("destination")}
                title={destination ? current?.points.destination.references?.doors ? "Show mapped doors near end" :
                  current?.points.destination.references ? "Show mapped paths near end" : "Zoom to end pin" : undefined}
              >
                <span className="point-dot destination-dot" aria-hidden="true" />
                <span>
                  <span className="point-label">Destination{current?.points.destination.references?.wider ? " · Wider map" :
                    current?.points.destination.references?.doors ? " · Mapped doors" :
                    current?.points.destination.references && " · Nearby paths"}</span>
                  <strong>{destination?.name ?? "Pick a destination"}</strong>
                  {destination ? (
                    <small>{destination.address ?? "Selected place"}</small>
                  ) : null}
                </span>
                {destination && <MapPinPen size={17} aria-hidden="true" />}
              </button>
            </div>

            {references && !places.length && !pinEdit && <PinReferenceLegend references={references} />}
            <label className="sr-only" htmlFor="place-search">
              Search {activePointLabel}
            </label>
            <div className="search-row">
              <div className="search-field">
                <Search size={18} aria-hidden="true" />
                <input
                  id="place-search"
                  type="search"
                  value={query}
                  placeholder={`Search ${activePointLabel}`}
                  autoComplete="off"
                  onChange={(event) => handleQueryChange(event.target.value)}
                  aria-controls="place-results"
                />
              </div>
              <button
                type="button"
                className="location-action"
                aria-haspopup="dialog"
                onClick={() => locationPrompt.current?.showModal()}
                disabled={geolocationStatus === "requesting"}
                aria-label="Use current location as origin"
                title="Use current location"
              >
                <LocateFixed size={19} aria-hidden="true" />
              </button>
            </div>

            <div className="search-feedback" aria-live="polite">
              {searchState === "loading" ? "Searching..." : null}
              {searchState === "empty" ? "No places found." : null}
              {searchState === "error" ? searchError : null}
              {geolocationMessage ? geolocationMessage : null}
            </div>

            {allowAreaCheck && outside && !places.length && routeState !== "loading" && (
              <button type="button" className="pin-place" disabled={checkingArea} aria-haspopup="dialog"
                onClick={() => areaPrompt.current?.showModal()}>
                <MapPin size={16} aria-hidden="true" />
                {checkingArea ? "Checking sidewalks..." : current.checked ? "Retry sidewalk check" : "Check nearby sidewalks"}
              </button>
            )}
            {current && current.checked && !places.length && (
              <p role="status" className="access-note">{outside ? "Some map data is unavailable. You can still use your pins."
                : !choices.origin && !choices.destination ? "No clear walking points found. Your pins are unchanged."
                : "Nearby map checked. Your pins are unchanged."} © OpenStreetMap contributors.</p>
            )}
            {current && !places.length && (["origin","destination"] as const).map(key => {
              const {context,evidence} = current.points[key];
              if (current.points[key].references?.doors && inspecting===key) return null;
              if (context) return <p className="access-note" role="status" key={key}>
                {key === "origin" ? "Start" : "End"} pin: {current.points[key].references?.doors?.some(d=>d.trace)
                  ? "mapped footpath between a door and sidewalk" : pathNotes[context]}.
                {" "}Access unverified. <a href="/data-sources#walk-footpaths">© OpenStreetMap contributors{context==="park" ? " · NPS" : ""}</a>
              </p>;
              if (!evidence || evidence.relation === "target") return null;
              return <p className="access-note" role="status" key={key}>
                {key === "origin" ? "Start" : "End"} pin: {evidence.relation === "area"
                  ? "inside a mapped sidewalk area" : evidence.relation === "near"
                  ? "within 3 m of a mapped sidewalk" : "sidewalk mapped, walking link unclear"}.
                {" "}Access unverified. <a href={"/data-sources#walk-"+evidence.source}>Source</a>
              </p>;
            })}
            {(!places.length || requested.origin || requested.destination) && (choices.origin || choices.destination) && (
              <div className="access-choice" role="group" aria-label="Optional walking points">
                {(["origin", "destination"] as const).map(key => {
                  const point = choices[key];
                  return point ? (
                    <label key={key}>
                      <input type="checkbox" checked={!!requested[key]} disabled={routeState === "loading"}
                        aria-describedby={point.kind==="meeting point" ? "meeting-note" : undefined}
                        onChange={event => {
                          const checked=event.target.checked;
                          setRequested({ ...requested, [key]: checked ? point : undefined });
                          if (point.kind==="meeting point" && originCoordinate) {
                            setFocusCoordinate(checked ? {...originCoordinate,meeting:point.target} : originCoordinate);
                          }
                        }} />
                      <span>{key === "origin" ? "Start" : "End"} at {point.kind === "meeting point" ? point.label :
                        <>mapped {point.kind === "entrance" ? "main entrance" :
                        point.kind === "junction" ? "sidewalk junction" :
                        point.kind === "sidewalk" && point.evidence === "door-side" ? "sidewalk beside main door" :
                        point.kind === "footpath" && point.evidence === "between-junctions" ? "path between junctions" :
                        point.kind}</>}</span>
                      <span>~{point.kind==="meeting point" ? Math.round(point.meters)+" m" : formatDistance(point.meters)}</span>
                    </label>
                  ) : null;
                })}
                {meeting && <small id="meeting-note">
                  {meeting.description} Distance from pin, not a connecting walk. Access unverified.{" "}
                  <a href="/data-sources#meeting-points" target="_blank" rel="noreferrer">Source</a>
                </small>}
                {(!meeting || choices.destination) && <small>From original pins. {Object.values(choices).some(c=>c?.kind==="footpath" && c.evidence==="between-junctions")
                  ? "Path only. Access, hours and closures unverified." : Object.values(choices).some(choice => choice && choice.kind !== "entrance")
                  ? "Door access unverified." : "Sidewalk link mapped, access unverified."} Gaps excluded from time. © OpenStreetMap contributors.
                  {Object.values(choices).some(c=>c?.kind==="footpath" || c?.kind==="plaza path" || (c?.kind==="sidewalk" && c.evidence)) &&
                    <>{" "}<a href="/data-sources#walk-footpaths">Walking data</a></>}
                  {current && (["origin","destination"] as const).map(key => {
                    const info = current.points[key].evidence;
                    return info?.relation === "target" ? <span key={key}>{" "}
                      <a href={"/data-sources#walk-"+info.source}>{key === "origin" ? "Start" : "End"} source</a>
                    </span> : null;
                  })}
                </small>}
              </div>
            )}

            {places.length > 0 ? (
              <div id="place-results" className="place-results" role="listbox">
                {places.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    className="place-result"
                    role="option"
                    aria-selected="false"
                    onClick={() => void selectSearchResult(place)}
                  >
                    <span>{place.name}</span>
                    <small>
                      {place.address ?? place.category ?? "Place"}
                    </small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {route && !tripEditorOpen && !pinEdit ? (
          <div className="route-options" aria-label="Route comparison">
            {(routed.origin || routed.destination) && (
              <div className="access-result" role="status">
                {(["origin", "destination"] as const).map(key => {
                  const chosen = routed[key];
                  const point = endpoints[key]?.point;
                  const original = key === "origin" ? originCoordinate : destinationCoordinate;
                  if (!chosen || !point || !original) return null;
                  const miss = coordinateDistanceMeters(chosen.target, point);
                  if (chosen.kind==="meeting point") return <span key={key}>
                    <strong>{chosen.label}</strong> · ~{Math.round(chosen.meters)} m from the original pin.
                    {" "}Walk begins {miss < 1 ? "<1 m" : "~" + Math.round(miss) + " m"} from this point{miss > 3 ? " (off target)" : ""}.
                    {" "}Route start to original pin: ~{Math.round(coordinateDistanceMeters(original,point))} m.
                  </span>;
                  return <span key={key}>
                    <strong>{key === "origin" ? "Start" : "End"}</strong>
                    {" "}~{formatDistance(coordinateDistanceMeters(original, point))} from pin ·{" "}
                    {miss < 1 ? "<1 m" : "~" + formatDistance(miss)} from {chosen.kind}
                    {miss > 3 ? " (off target)" : ""}
                  </span>;
                })}
                <small>Map distances only. Access and path use unverified. Time excludes gaps.</small>
              </div>
            )}
            {pinChanges.length > 0 && (
              <div className="route-offset" role="status">
                Last edit: {pinChanges.join(", ")} from the previous pin{pinChanges.length > 1 ? "s" : ""}.
                Travel between old and new pins is not included.
              </div>
            )}
            {(gaps.origin || gaps.destination) && (
              <div className="route-offset">
                <div className="pin-actions">
                  {(["origin", "destination"] as const).map(key => {
                    const gap = gaps[key];
                    return gap ? (
                      <button key={key} type="button" disabled={comfortAnalysisState.status === "loading"}
                        onClick={() => adjustPin(key)}>
                        <MapPinPen size={16} aria-hidden="true" />
                        <span>{key === "origin" ? "Adjust start" : "Adjust end"} <span className="pin-distance">
                          {routed[key]?.kind==="meeting point" ? (gap.reference==="original pin" ? "· pin " : "· target ") : ""}
                          ~{routed[key]?.kind==="meeting point" ? Math.round(gap.meters)+" m" : formatDistance(gap.meters)}</span></span>
                      </button>
                    ) : null;
                  })}
                </div>
                {!routed.origin && (!routed.destination || crossing) && <span>
                  {gaps.origin ? `Walk starts ~${formatDistance(gaps.origin.meters)} from your pin. ` : "Straight-line gap outside the walk. "}
                  {crossing && "A mapped building lies in this gap. "}
                  Access unverified; time excludes gaps.
                </span>}
              </div>
            )}
            {routeComparison ? (
              <ComfortRouteCards
                comparison={routeComparison}
                walks={walks}
                closer={closer}
                selectedCandidateId={selectedCandidateId}
                contextualRouteLabel={routingContext.routeLabel}
                onSelect={selectRouteCandidate}
              />
            ) : (
              <button
                type="button"
                className="route-option selected"
                aria-pressed="true"
              >
                <span className="route-option-icon" aria-hidden="true">
                  <Clock3 size={17} />
                </span>
                <span className="route-option-copy">
                  <span className="route-option-top">
                    <span className="route-option-label">Fastest</span>
                  </span>
                  <span className="route-note-inline">
                    Standard walking route is ready.
                  </span>
                </span>
                <span className="route-option-main">
                  <strong>{formatDuration(route.durationSeconds)}</strong>
                  <span>{formatDistance(route.distanceMeters)}</span>
                </span>
                <span className="route-option-status" aria-hidden="true">
                  <Check size={17} />
                </span>
              </button>
            )}

            <ComfortProgressPanel
              state={comfortAnalysisState}
              contextualRouteLabel={routingContext.routeLabel}
              weatherState={weatherState}
            />
          </div>
        ) : null}

        {route && !tripEditorOpen && !pinEdit ? (
          <button
            type="button"
            className="details-toggle"
            aria-expanded={detailsOpen}
            onClick={() => {
              const nextOpen = !detailsOpen;
              setDetailsOpen(nextOpen);
              if (nextOpen) setSheetExpanded(true);
            }}
          >
            <span>Why this one?</span>
            {detailsOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        ) : null}

        {route && !tripEditorOpen && detailsOpen ? <div className="route-details-body">

        {showRoutingDebug && routeComparison ? (
          <div className="shade-estimate debug-panel">
            <p className="eyebrow">Routing debug</p>
            <strong>
              {routeComparison.debug.generation?.environmentAnalyzedCandidates ??
                routeComparison.candidates.length}{" "}
              candidate(s) analyzed
            </strong>
            {routeComparison.debug.generation ? (
              <small>
                generated {routeComparison.debug.generation.generatedCandidates} · deduped{" "}
                {routeComparison.debug.generation.deduplicatedCandidates} · detour rejected{" "}
                {routeComparison.debug.generation.detourFilteredCandidates} · diversity rejected{" "}
                {routeComparison.debug.generation.diversityFilteredCandidates}
              </small>
            ) : null}
            {routeComparison.debug.routingProvider ? (
              <small>
                Routing {routeComparison.debug.routingProvider.name} /{" "}
                {routeComparison.debug.routingProvider.mode} · profile{" "}
                {routeComparison.debug.routingProvider.profile} · endpoint{" "}
                {routeComparison.debug.routingProvider.endpointFamily}
              </small>
            ) : null}
            {weather ? <small>Weather {weather.source}</small> : null}
            {routeComparison.debug.buildings ? (
              <small>
                buildings source {routeComparison.debug.buildings.provider ?? "unknown"} · mode{" "}
                {routeComparison.debug.buildings.providerMode} · dataset{" "}
                {routeComparison.debug.buildings.datasetVersion ?? "unknown"} · region{" "}
                {routeComparison.debug.buildings.region ?? "unknown"} · loaded{" "}
                {routeComparison.debug.buildings.loadedBuildings} · explicit{" "}
                {routeComparison.debug.buildings.explicitHeightBuildings} · floors{" "}
                {routeComparison.debug.buildings.floorDerivedHeightBuildings} · unknown{" "}
                {routeComparison.debug.buildings.unknownHeightBuildings} · query{" "}
                {formatBoolean(routeComparison.debug.buildings.querySucceeded)}
              </small>
            ) : null}
            {routeComparison.debug.coveredFeatures ? (
              <small>
                cover source {routeComparison.debug.coveredFeatures.provider ?? "unknown"} · mode{" "}
                {routeComparison.debug.coveredFeatures.providerMode} · region{" "}
                {routeComparison.debug.coveredFeatures.region ?? "unknown"} · features{" "}
                {routeComparison.debug.coveredFeatures.loadedFeatures} · eligible{" "}
                {routeComparison.debug.coveredFeatures.eligibleFeatures ?? "n/a"} · restricted{" "}
                {routeComparison.debug.coveredFeatures.restrictedFeatures ?? "n/a"} · quality{" "}
                {Math.round(
                  (routeComparison.debug.coveredFeatures.rainCoverCoverageQuality ?? 0) * 100,
                )}
                % · query{" "}
                {formatBoolean(routeComparison.debug.coveredFeatures.querySucceeded)}
              </small>
            ) : null}
            {routeComparison.debug.context ? (
              <small>
                context {routeComparison.debug.context.context} · profile{" "}
                {routeComparison.debug.context.profile} · rain capable{" "}
                {formatBoolean(routeComparison.debug.context.rainCapable)} · rain severity{" "}
                {routeComparison.debug.context.rainSeverity.toFixed(2)} · snow capable{" "}
                {formatBoolean(routeComparison.debug.context.snowCapable)} · snow severity{" "}
                {routeComparison.debug.context.snowSeverity.toFixed(2)} · cold severity{" "}
                {routeComparison.debug.context.coldSeverity.toFixed(2)} · heat capable{" "}
                {formatBoolean(routeComparison.debug.context.heatCapable)} · heat severity{" "}
                {routeComparison.debug.context.heatSeverity.toFixed(2)}
              </small>
            ) : null}
            {routeComparison.debug.performanceMs ? (
              <small>
                Fastest {formatMilliseconds(routeComparison.debug.performanceMs.fastestRoute)} ·
                candidate routing{" "}
                {formatMilliseconds(routeComparison.debug.performanceMs.candidateGeneration)} ·
                environment{" "}
                {formatMilliseconds(routeComparison.debug.performanceMs.candidateAnalysis)} ·
                Comfort total {formatMilliseconds(routeComparison.debug.performanceMs.total)}
              </small>
            ) : null}
            {routeComparison.debug.routingUsage ? (
              <small>
                managed requests {routeComparison.debug.routingUsage.totalRequests} · Fastest{" "}
                {routeComparison.debug.routingUsage.fastestRequests} · candidates{" "}
                {routeComparison.debug.routingUsage.candidateRequests} · failed{" "}
                {routeComparison.debug.routingUsage.failedRequests}
              </small>
            ) : null}
            {events.length > 0 ? (
              <small>
                events {events.slice(-6).map((event) => event.name).join(" · ")}
              </small>
            ) : null}
            <div className="shade-debug-grid">
              {routeComparison.debug.candidates.map((candidate) => (
                <small key={candidate.id}>
                  {candidate.id} · {candidate.generator} · {candidate.selectedRole} ·{" "}
                  {formatDuration(candidate.durationSeconds)} ·{" "}
                  {formatDistance(candidate.distanceMeters)} · overlap{" "}
                  {Math.round(candidate.overlapWithFastest * 100)}% · unique{" "}
                  {Math.round(candidate.uniqueMeters)} m · lateral{" "}
                  {Math.round(candidate.maxLateralSeparationMeters)} m · raw{" "}
                  {candidate.rawEnvironmentalCost === null
                    ? "n/a"
                    : candidate.rawEnvironmentalCost.toFixed(1)}
                  {" · "}score {candidate.comfortScore ?? "Limited data"} · confidence{" "}
                  {Math.round(candidate.confidence * 100)}% · completeness{" "}
                  {Math.round(candidate.completeness * 100)}% · comparable{" "}
                  {formatBoolean(candidate.comparable)} · detour{" "}
                  {formatBoolean(candidate.detourEligible)}
                  {" · "}rain{" "}
                  {candidate.rainExposure === null ? "n/a" : candidate.rainExposure.toFixed(2)}
                  {" · "}snow{" "}
                  {candidate.snowExposure === null ? "n/a" : candidate.snowExposure.toFixed(2)}
                  {" · "}ice{" "}
                  {candidate.iceExposure === null ? "n/a" : candidate.iceExposure.toFixed(2)}
                  {" · "}heat{" "}
                  {candidate.heatExposure === null ? "n/a" : candidate.heatExposure.toFixed(2)}
                  {" · "}direct sun{" "}
                  {candidate.directSunRatio === null
                    ? "n/a"
                    : `${Math.round(candidate.directSunRatio * 100)}%`}
                  {" · "}sun run{" "}
                  {candidate.longestContinuousSunMeters === null
                    ? "n/a"
                    : `${Math.round(candidate.longestContinuousSunMeters)} m`}
                  {" · "}covered{" "}
                  {candidate.coveredMeters === null ? "n/a" : `${Math.round(candidate.coveredMeters)} m`}
                  {" · "}cover ratio{" "}
                  {candidate.coveredRatio === null
                    ? "n/a"
                    : `${Math.round(candidate.coveredRatio * 100)}%`}
                  {" · "}longest run{" "}
                  {candidate.longestContinuousCoveredMeters === null
                    ? "n/a"
                    : `${Math.round(candidate.longestContinuousCoveredMeters)} m`}
                  {candidate.waypoint ? " · via waypoint" : ""}
                </small>
              ))}
            </div>
          </div>
        ) : null}

        {route ? (
          <div className="shade-estimate route-metric heat-metric" aria-live="polite">
            <p className="eyebrow">Heat exposure</p>
            {heatState === "loading" ? <strong>Estimating heat exposure...</strong> : null}
            {heatState === "error" ? <strong>Heat exposure unavailable</strong> : null}
            {heatAnalysis && heatState === "success" ? (
              <>
                <strong>{formatHeatExposureLabel(heatAnalysis.summary.averageHeatExposure)}</strong>
                <span>
                  {shadeReport.ratio === null && shadeAnalysis?.status !== "night"
                    ? "Sun exposure uncertain · " : ""}
                  Heat confidence{" "}
                  {Math.round(heatAnalysis.summary.confidence * 100)}%
                </span>
                {showHeatDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      analyzed {Math.round(heatAnalysis.summary.analyzedMeters)} m · unknown{" "}
                      {Math.round(heatAnalysis.summary.unknownMeters)} m · completeness{" "}
                      {Math.round(heatAnalysis.summary.completeness * 100)}%
                    </small>
                    <small>
                      ambient {heatAnalysis.summary.ambientHeatExposure.toFixed(2)} · solar{" "}
                      {heatAnalysis.summary.solarExposure.toFixed(2)} · ventilation{" "}
                      {heatAnalysis.summary.ventilationModifier.toFixed(2)}
                    </small>
                    <small>
                      longest sunny stretch{" "}
                      {Math.round(heatAnalysis.summary.longestContinuousSunMeters)} m ·{" "}
                      {Math.round(heatAnalysis.summary.longestContinuousSunSeconds)} s · runs{" "}
                      {heatAnalysis.summary.sunnyRunCount}
                    </small>
                    <small>segment sample: {formatHeatSegmentDebug(heatAnalysis)}</small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showHeatDebug ? <small>Debug layer: heat exposure route segments</small> : null}
          </div>
        ) : null}

        {route ? (
          <div className="shade-estimate route-metric rain-metric" aria-live="polite">
            <p className="eyebrow">Rain exposure</p>
            {rainState === "loading" ? <strong>Estimating rain exposure...</strong> : null}
            {rainState === "error" ? <strong>Rain exposure unavailable</strong> : null}
            {rainAnalysis && rainState === "success" ? (
              <>
                <strong>{formatRainExposureLabel(rainAnalysis.summary.averageRainExposure)}</strong>
                <span>
                  {rainCoverQuality === "unavailable" ? (
                    <>
                      Overhead cover data unavailable · weather confidence{" "}
                      {Math.round(rainAnalysis.summary.confidence * 100)}%
                    </>
                  ) : (
                    <>
                      {Math.round(rainAnalysis.summary.exposedMeters)} m exposed ·{" "}
                      {Math.round(rainAnalysis.summary.coveredMeters)} m covered
                      {rainCoverQuality === "partial" ? " (limited coverage)" : ""} · confidence{" "}
                      {Math.round(rainAnalysis.summary.confidence * 100)}%
                    </>
                  )}
                </span>
                {showRainDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      precipitation{" "}
                      {formatNullableNumber(
                        rainAnalysis.segmentRain[0]?.precipitationIntensityMmPerHour,
                        " mm/h",
                      )}{" "}
                      · probability{" "}
                      {formatNullableNumber(
                        rainAnalysis.segmentRain[0]?.precipitationProbability,
                        "%",
                      )}
                    </small>
                    <small>
                      exposed {Math.round(rainAnalysis.summary.exposedMeters)} m · covered{" "}
                      {Math.round(rainAnalysis.summary.coveredMeters)} m · unknown{" "}
                      {Math.round(rainAnalysis.summary.unknownMeters)} m
                    </small>
                    <small>
                      longest covered run{" "}
                      {Math.round(rainAnalysis.summary.longestContinuousCoveredMeters)} m · runs{" "}
                      {rainAnalysis.summary.coveredSegmentCount} · avg run{" "}
                      {Math.round(rainAnalysis.summary.averageCoveredRunLength)} m
                    </small>
                    <small>
                      wind-driven modifier{" "}
                      {(rainAnalysis.segmentRain[0]?.windDrivenExposureFactor ?? 1).toFixed(2)}
                    </small>
                    <small>
                      segment sample: {formatRainSegmentDebug(rainAnalysis)}
                    </small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showRainDebug ? <small>Debug layer: rain exposure route segments</small> : null}
          </div>
        ) : null}

        {route && (routingContext.context === "snow" || showSnowDebug) ? (
          <div className="shade-estimate route-metric snow-metric" aria-live="polite">
            <p className="eyebrow">Snow &amp; ice exposure</p>
            {snowState === "loading" ? <strong>Estimating winter exposure...</strong> : null}
            {snowState === "error" ? <strong>Winter exposure unavailable</strong> : null}
            {snowAnalysis && snowState === "success" ? (
              <>
                <strong>{formatSnowExposureLabel(snowAnalysis)}</strong>
                <span>
                  snowfall {formatNullableNumber(snowAnalysis.summary.maximumSnowfallMmPerHour, " mm/h")} · ice{" "}
                  {formatNullableNumber(snowAnalysis.summary.maximumIceAccumulationMmPerHour, " mm/h")} · confidence{" "}
                  {Math.round(snowAnalysis.summary.confidence * 100)}%
                </span>
                {showSnowDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      analyzed {Math.round(snowAnalysis.summary.analyzedMeters)} m · unknown weather{" "}
                      {Math.round(snowAnalysis.summary.unknownMeters)} m · completeness{" "}
                      {Math.round(snowAnalysis.summary.completeness * 100)}%
                    </small>
                    <small>
                      covered {Math.round(snowAnalysis.summary.coveredMeters)} m · exposed{" "}
                      {Math.round(snowAnalysis.summary.exposedMeters)} m · unknown cover{" "}
                      {Math.round(snowAnalysis.summary.unknownCoverMeters)} m
                    </small>
                    <small>
                      snowfall exposure {snowAnalysis.summary.averageSnowfallExposure.toFixed(2)} · ice exposure{" "}
                      {snowAnalysis.summary.averageIceExposure.toFixed(2)}
                    </small>
                    <small>segment sample: {formatSnowSegmentDebug(snowAnalysis)}</small>
                    <small>
                      Terrain grade, plowing, and observed sidewalk ice are not active inputs.
                    </small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showSnowDebug ? <small>Debug layer: snow and ice exposure route segments</small> : null}
          </div>
        ) : null}

        {route ? (
          <div className="shade-estimate route-metric shade-metric" aria-live="polite">
            <p className="eyebrow">Estimated building shade</p>
            {shadeState === "loading" ? <strong>Estimating building shade...</strong> : null}
            {shadeState === "error" ? <strong>Shade estimate unavailable</strong> : null}
            {shadeAnalysis && shadeState === "success" ? (
              <>
                <strong>{shadeReport.title}</strong>
                <span>{shadeReport.detail}</span>
                {showShadeDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      departure {formatDebugTime(shadeAnalysis.departureTime)} · solar{" "}
                      {Math.round(shadeAnalysis.solarPosition.azimuthDeg)}° az /{" "}
                      {Math.round(shadeAnalysis.solarPosition.elevationDeg)}° el
                    </small>
                    <small>
                      exact shaded {Math.round(shadeAnalysis.summary.shadedMeters)} m · exposed{" "}
                      {Math.round(shadeAnalysis.summary.exposedMeters)} m · unknown{" "}
                      {Math.round(shadeAnalysis.summary.unknownMeters)} m
                    </small>
                    <small>
                      height coverage {Math.round(shadeAnalysis.quality.heightCoverage * 100)}% ·{" "}
                      explicit {shadeAnalysis.coverage.explicitHeightBuildingCount} · derived{" "}
                      {shadeAnalysis.coverage.floorDerivedHeightBuildingCount} · unknown{" "}
                      {shadeAnalysis.coverage.unknownHeightBuildingCount}
                    </small>
                    <small>
                      segment sample: {formatSegmentDebug(shadeAnalysis)}
                    </small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showShadeDebug ? <small>Debug layer: buildings, shadows, route segments</small> : null}
          </div>
        ) : null}

        {route ? (
          <div className="shade-estimate route-metric comfort-metric" aria-live="polite">
            <p className="eyebrow">Outdoor Comfort</p>
            {comfortState === "loading" ? <strong>Estimating outdoor comfort...</strong> : null}
            {comfortState === "error" ? <strong>Comfort check unavailable</strong> : null}
            {comfortAnalysis && comfortState === "success" ? (
              <>
                <strong>
                  {comfortAnalysis.summary.comfortScore === null
                    ? "Limited data"
                    : comfortAnalysis.summary.comfortScore}
                </strong>
                <span>
                  confidence {Math.round(comfortAnalysis.summary.confidence * 100)}% · completeness{" "}
                  {Math.round(comfortAnalysis.completeness.analyzedWeight * 100)}%
                </span>
                {showComfortDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      profile {comfortAnalysis.profile} · score{" "}
                      {comfortAnalysis.summary.scoreStatus} · total cost{" "}
                      {comfortAnalysis.summary.totalComfortCost.toFixed(1)}
                    </small>
                    <small>{formatComfortCompleteness(comfortAnalysis)}</small>
                    <small>
                      thermal {comfortAnalysis.summary.thermalExposure.toFixed(2)} · wind{" "}
                      {comfortAnalysis.summary.windExposure.toFixed(2)} · solar{" "}
                      {comfortAnalysis.summary.solarExposure.toFixed(2)} · rain{" "}
                      {comfortAnalysis.summary.rainExposure.toFixed(2)} · snow{" "}
                      {comfortAnalysis.summary.snowExposure.toFixed(2)} · ice{" "}
                      {comfortAnalysis.summary.iceExposure.toFixed(2)} · heat{" "}
                      {comfortAnalysis.summary.heatExposure.toFixed(2)}
                    </small>
                    <small>
                      dominant factors: {formatDominantFactors(comfortAnalysis)}
                    </small>
                    <small>
                      segment sample: {formatComfortSegmentDebug(comfortAnalysis)}
                    </small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showComfortDebug ? <small>Debug layer: comfort cost route segments</small> : null}
          </div>
        ) : null}

        {route ? (
          <div className="shade-estimate route-metric wind-metric" aria-live="polite">
            <p className="eyebrow">Estimated wind exposure</p>
            {windState === "loading" ? <strong>Estimating wind exposure...</strong> : null}
            {windState === "error" ? <strong>Wind estimate unavailable</strong> : null}
            {windAnalysis && windState === "success" ? (
              <>
                <strong>{formatWindExposureLabel(windAnalysis.summary.averageEstimatedExposureMps)}</strong>
                <span>
                  {Math.round(windAnalysis.coverage.analyzedMeters)} m analyzed · confidence{" "}
                  {Math.round(windAnalysis.summary.confidence * 100)}%
                </span>
                {showWindDebug ? (
                  <div className="shade-debug-grid">
                    <small>
                      regional wind {formatMps(windAnalysis.segmentWind[0]?.regionalWindSpeedMps ?? 0)} · from{" "}
                      {Math.round(windAnalysis.segmentWind[0]?.regionalWindDirectionDeg ?? 0)}°
                    </small>
                    <small>
                      exposure {formatMps(windAnalysis.summary.averageEstimatedExposureMps)} · headwind{" "}
                      {formatMps(windAnalysis.summary.averageHeadwindMps)} · crosswind{" "}
                      {formatMps(windAnalysis.summary.averageCrosswindMps)}
                    </small>
                    <small>
                      sheltered {Math.round(windAnalysis.summary.shelteredMeters)} m · neutral{" "}
                      {Math.round(windAnalysis.summary.neutralMeters)} m · exposed{" "}
                      {Math.round(windAnalysis.summary.exposedMeters)} m · unknown{" "}
                      {Math.round(windAnalysis.summary.unknownMeters)} m
                    </small>
                    <small>
                      segment sample: {formatWindSegmentDebug(windAnalysis)}
                    </small>
                  </div>
                ) : null}
              </>
            ) : null}
            {showWindDebug ? <small>Debug layer: wind exposure route segments</small> : null}
          </div>
        ) : null}

          <p className="environment-disclaimer" role="note">
            Conditions are estimates and can change. Official weather alerts take priority.
          </p>
        </div> : null}

        {error ? <p className="error-message">{error}</p> : null}

        {!route || tripEditorOpen ? (
          <div className="action-row">
            <button
              type="button"
              className="secondary-action"
              onClick={clearRoute}
              aria-label="Reset trip"
              title="Reset trip"
            >
              <RotateCcw size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="primary-action"
              disabled={!canRoute || routeState === "loading"}
              onClick={calculateRoute}
            >
              <span>
                {routeState === "loading"
                  ? "Looking for nicer ways..."
                  : canRoute
                    ? "Find the nicer way"
                    : "Add two places"}
              </span>
              {routeState !== "loading" ? <ArrowRight size={18} aria-hidden="true" /> : null}
            </button>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function ComfortRouteCards({
  comparison,
  walks,
  closer,
  selectedCandidateId,
  contextualRouteLabel,
  onSelect,
}: {
  comparison: ComfortRouteComparisonResult;
  walks: AnalyzedRouteCandidate[];
  closer: ReturnType<typeof closerWalk>;
  selectedCandidateId: string | null;
  contextualRouteLabel: ContextualRouteLabel;
  onSelect: (candidateId: string) => void;
}) {
  return (
    <>
      {walks.map((candidate) => {
          const explanations =
            candidate.role === "comfort"
              ? contextualRouteLabel === "Stay Dry"
                ? explainRainRoute({
                    fastest: comparison.fastest,
                    comfort: comparison.comfort,
                  })
                : contextualRouteLabel === "Stay Cool"
                  ? explainHeatRoute({
                      fastest: comparison.fastest,
                      comfort: comparison.comfort,
                    })
                : contextualRouteLabel === "Snow Comfort"
                  ? explainSnowRoute({
                      fastest: comparison.fastest,
                      comfort: comparison.comfort,
                    })
                : explainComfortRoute({
                    fastest: comparison.fastest,
                    comfort: comparison.comfort,
                  })
              : [];
          const selected = candidate.id === selectedCandidateId;
          const recommended = candidate.id === comparison.comfort.id;
          const pinDifference = closer?.candidate.id === candidate.id
            ? pinTradeoff(candidate, comparison.comfort) : "";

          return (
            <button
              key={candidate.id}
              type="button"
              className={`route-option ${selected ? "selected" : ""} ${
                candidate.role === "comfort" ? "comfort-option" : ""
              }`}
              aria-pressed={selected}
              onClick={() => onSelect(candidate.id)}
            >
              <span className="route-option-icon" aria-hidden="true">
                {candidate.role === "alternative" ? <MapPin size={17} /> :
                  candidate.role === "comfort" ? <Gauge size={17} /> : <Clock3 size={17} />}
              </span>
              <span className="route-option-copy">
                <span className="route-option-top">
                  <span className="route-option-label">
                    {candidate.role === "alternative" && closer && "selectedTargets" in closer
                      ? "Closer to selected points" : formatCandidateLabel(candidate, contextualRouteLabel)}
                  </span>
                  {recommended ? <span className="route-recommendation">Recommended</span> : null}
                </span>
                {closer?.candidate.id === candidate.id ? (
                  <span className="route-note-inline">
                    {!("selectedTargets" in closer) && closer.startReduction >= SHOW_GAP_METERS
                      ? `Starts ~${formatDistance(closer.startReduction)} closer to your pin`
                      : `~${formatDistance(closer.reduction)} less total gap${"selectedTargets" in closer ? " to selected points" : ""}`}
                    {pinDifference ? `, ${pinDifference}` : ""} vs. recommended.
                  </span>
                ) : null}
                {candidate.role === "alternative" ? null : candidate.role === "comfort" ? (
                  <span className="route-tradeoff">
                    {formatDetour(candidate.metrics.extraDurationSeconds)} ·{" "}
                    {explanations[0]?.label ?? "Lower environmental exposure"}
                  </span>
                ) : candidate.role === "fastest-and-comfort" && candidate.status === "complete" ? (
                  <span className="route-note-inline">
                    {comparison.candidates.some(other => other.id !== candidate.id && other.status === "complete")
                      ? "No clear comfort gain from a detour."
                      : "No other walk had enough data to compare."}
                  </span>
                ) : candidate.role === "fastest-and-comfort" ? (
                  <span className="route-note-inline">
                    The comfort check has limited environmental data.
                  </span>
                ) : (
                  <span className="route-note-inline">
                    Standard walking route for the time comparison.
                  </span>
                )}
                {candidate.role === "comfort" && explanations.length > 1 ? (
                  <span className="route-note-inline">
                    {explanations.slice(1).map((item) => item.label).join(" · ")}
                  </span>
                ) : null}
                {candidate === comparison.pinAlternative ? (
                  <span className="route-note-inline">Comfort not assessed.</span>
                ) : candidate.status !== "complete" ? (
                  <span className="route-note-inline">Limited environmental data.</span>
                ) : null}
              </span>
              <span className="route-option-main">
                <strong>{formatDuration(candidate.route.durationSeconds)}</strong>
                <span>{formatDistance(candidate.route.distanceMeters)}</span>
              </span>
              <span className="route-option-status" aria-hidden="true">
                {selected ? <Check size={17} /> : <ChevronRight size={17} />}
              </span>
            </button>
          );
        })}
    </>
  );
}

function ComfortProgressPanel({
  state,
  contextualRouteLabel,
  weatherState,
}: {
  state: ComfortAnalysisState;
  contextualRouteLabel: ContextualRouteLabel;
  weatherState: WeatherState;
}) {
  if (weatherState === "error") {
    return (
      <div className="comfort-progress limited">
        <strong>Live conditions unavailable.</strong>
        <span>Standard walking route is still available.</span>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="comfort-progress" aria-live="polite">
        <strong>Checking which walk feels better...</strong>
        <span>
          {contextualRouteLabel === "Stay Warm"
            ? "Checking cold and wind exposure."
            : contextualRouteLabel === "Stay Dry"
              ? "Checking rain exposure and covered walking."
              : contextualRouteLabel === "Stay Cool"
                ? "Checking heat exposure and estimated building shade."
                : contextualRouteLabel === "Snow Comfort"
                  ? "Checking snowfall, ice accumulation, cover, and wind exposure."
              : "Checking environmental alternatives."}
        </span>
      </div>
    );
  }

  if (state.status === "failed") {
    return (
      <div className="comfort-progress limited">
        <strong>Comfort check unavailable.</strong>
        <span>{state.reason}</span>
      </div>
    );
  }

  if (state.status === "limited") {
    return (
      <div className="comfort-progress limited">
        <strong>Limited environmental data.</strong>
        <span>Fastest remains fully usable.</span>
      </div>
    );
  }

  return null;
}

function formatCandidateLabel(
  candidate: AnalyzedRouteCandidate,
  contextualRouteLabel: ContextualRouteLabel,
) {
  if (candidate.role === "alternative") return "Closer to pins";
  if (candidate.role === "comfort") {
    return contextualRouteLabel === "Comfort" ? "Comfiest" : contextualRouteLabel;
  }
  if (candidate.role === "fastest-and-comfort") return "Fastest";
  return "Fastest";
}

function hasComparableComfort(comparison: ComfortRouteComparisonResult) {
  return comparison.candidates.some(
    (candidate) => candidate.comfortAnalysis?.routeComfortCost.comparable === true,
  );
}

function explainRainRoute({
  fastest,
  comfort,
}: {
  fastest: AnalyzedRouteCandidate;
  comfort: AnalyzedRouteCandidate;
}) {
  const fastestExposure = fastest.rainAnalysis?.summary.averageRainExposure;
  const comfortExposure = comfort.rainAnalysis?.summary.averageRainExposure;
  if (
    typeof fastestExposure !== "number" ||
    typeof comfortExposure !== "number" ||
    fastestExposure <= 0
  ) {
    return [{ label: "Lower estimated rain exposure" }];
  }

  const reduction = Math.max(0, (fastestExposure - comfortExposure) / fastestExposure);
  if (reduction < 0.03) return [{ label: "Lower estimated rain exposure" }];
  return [{ label: `${Math.round(reduction * 100)}% lower estimated rain exposure` }];
}

function explainHeatRoute({
  fastest,
  comfort,
}: {
  fastest: AnalyzedRouteCandidate;
  comfort: AnalyzedRouteCandidate;
}) {
  const fastestExposure = fastest.heatAnalysis?.summary.averageHeatExposure;
  const comfortExposure = comfort.heatAnalysis?.summary.averageHeatExposure;
  const explanations: Array<{ label: string }> = [];

  if (
    typeof fastestExposure === "number" &&
    typeof comfortExposure === "number" &&
    fastestExposure > 0
  ) {
    const reduction = Math.max(0, (fastestExposure - comfortExposure) / fastestExposure);
    if (reduction >= 0.03) {
      explanations.push({ label: `${Math.round(reduction * 100)}% lower estimated heat exposure` });
    }
  }

  const fastestShade = describeShade(fastest.shadeAnalysis).ratio;
  const comfortShade = describeShade(comfort.shadeAnalysis).ratio;
  if (
    typeof fastestShade === "number" &&
    typeof comfortShade === "number" &&
    comfortShade - fastestShade >= 0.05
  ) {
    explanations.push({ label: "More estimated building shade" });
  }

  return explanations.length > 0 ? explanations : [{ label: "Lower estimated heat exposure" }];
}

function explainSnowRoute({
  fastest,
  comfort,
}: {
  fastest: AnalyzedRouteCandidate;
  comfort: AnalyzedRouteCandidate;
}) {
  const fastestSnow = fastest.snowAnalysis?.summary;
  const comfortSnow = comfort.snowAnalysis?.summary;
  const explanations: Array<{ label: string }> = [];
  if (fastestSnow && comfortSnow) {
    const fastestExposure =
      fastestSnow.averageSnowfallExposure + fastestSnow.averageIceExposure;
    const comfortExposure =
      comfortSnow.averageSnowfallExposure + comfortSnow.averageIceExposure;
    if (fastestExposure > 0) {
      const reduction = Math.max(
        0,
        (fastestExposure - comfortExposure) / fastestExposure,
      );
      if (reduction >= 0.03) {
        explanations.push({
          label: `${Math.round(reduction * 100)}% lower estimated winter exposure`,
        });
      }
    }
    if (
      comfortSnow.coveredMeters - fastestSnow.coveredMeters >= 15 &&
      comfortSnow.maximumSnowfallMmPerHour !== null &&
      comfortSnow.maximumSnowfallMmPerHour > 0
    ) {
      explanations.push({ label: "More covered walking during snowfall" });
    }
  }

  const fastestWind = fastest.windAnalysis?.summary.averageEstimatedExposureMps;
  const comfortWind = comfort.windAnalysis?.summary.averageEstimatedExposureMps;
  if (
    typeof fastestWind === "number" &&
    typeof comfortWind === "number" &&
    fastestWind - comfortWind >= 0.35
  ) {
    explanations.push({ label: "Lower estimated wind exposure" });
  }

  return explanations.length > 0
    ? explanations.slice(0, 3)
    : [{ label: "Lower estimated snow, ice, and cold exposure" }];
}

function formatRainExposureLabel(value: number) {
  if (value <= 0.02) return "Minimal estimated rain exposure";
  if (value <= 0.25) return "Light estimated rain exposure";
  if (value <= 0.6) return "Moderate estimated rain exposure";
  return "High estimated rain exposure";
}

function formatHeatExposureLabel(value: number) {
  if (value <= 0.05) return "Minimal estimated heat exposure";
  if (value <= 0.7) return "Low estimated heat exposure";
  if (value <= 1.7) return "Moderate estimated heat exposure";
  return "High estimated heat exposure";
}

function formatSnowExposureLabel(snowAnalysis: SnowAnalysisResult) {
  const exposure =
    snowAnalysis.summary.averageSnowfallExposure + snowAnalysis.summary.averageIceExposure;

  if (exposure <= 0.02) return "Minimal estimated winter exposure";
  if (exposure <= 0.25) return "Light estimated winter exposure";
  if (exposure <= 0.6) return "Moderate estimated winter exposure";
  return "High estimated winter exposure";
}

function formatNullableNumber(value: number | null | undefined, unit: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "unknown";
  return `${Math.round(value * 10) / 10}${unit}`;
}

function formatDebugTime(timestamp: string) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSegmentDebug(shadeAnalysis: ShadeAnalysisResult) {
  const segment = shadeAnalysis.segmentShade[0];
  if (!segment?.estimatedMidpointTime) return "none";

  return `${formatDebugTime(segment.estimatedMidpointTime)} · ${Math.round(
    segment.shadedMeters,
  )}/${Math.round(segment.totalMeters)} m · ${Math.round(
    segment.solarAzimuthDeg ?? 0,
  )}° az`;
}

function formatWindExposureLabel(exposureMps: number) {
  if (exposureMps < 1.5) return "Estimated wind exposure: Low";
  if (exposureMps < 3.5) return "Estimated wind exposure: Moderate";
  return "Estimated wind exposure: High";
}

function formatMps(value: number) {
  return `${value.toFixed(1)} m/s`;
}

function formatMilliseconds(value?: number) {
  if (value === undefined) return "n/a";
  if (value >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${value} ms`;
}

function formatWindSegmentDebug(windAnalysis: WindAnalysisResult) {
  const segment = windAnalysis.segmentWind[0];
  if (!segment) return "none";

  return `${formatDebugTime(segment.estimatedMidpointTime)} · bearing ${Math.round(
    segment.segmentBearingDeg,
  )}° · shelter ${Math.round(segment.shelterFactor * 100)}% · exposure ${formatMps(
    segment.estimatedExposureMps,
  )}`;
}

function formatRainSegmentDebug(rainAnalysis: RainAnalysisResult) {
  const segment = rainAnalysis.segmentRain[0];
  if (!segment) return "none";

  return `${formatDebugTime(segment.timestamp)} · exposure ${segment.estimatedRainExposure.toFixed(
    2,
  )} · covered ${Math.round(segment.coveredRatio * 100)}% · wind modifier ${segment.windDrivenExposureFactor.toFixed(
    2,
  )}`;
}

function formatHeatSegmentDebug(heatAnalysis: HeatAnalysisResult) {
  const segment = heatAnalysis.segmentHeat[0];
  if (!segment) return "none";

  return `${formatDebugTime(segment.timestamp)} · heat ${segment.totalHeatExposureCost.toFixed(
    2,
  )} · direct sun ${
    segment.directSunRatio === null ? "n/a" : `${Math.round(segment.directSunRatio * 100)}%`
  } · temp ${
    segment.effectiveHeatTemperatureC === null
      ? "n/a"
      : `${segment.effectiveHeatTemperatureC.toFixed(1)}°C`
  }`;
}

function formatDominantFactors(comfortAnalysis: ComfortAnalysisResult) {
  if (!comfortAnalysis.summary.dominantFactors.length) return "none";

  return comfortAnalysis.summary.dominantFactors
    .map(
      (factor) =>
        `${factor.type} ${Math.round(factor.contribution * 100)}%`,
    )
    .join(" · ");
}

function formatComfortSegmentDebug(comfortAnalysis: ComfortAnalysisResult) {
  const segment = comfortAnalysis.segmentComfort[0];
  if (!segment) return "none";

  const windChill =
    segment.estimatedPedestrianWindChillC === null
      ? "n/a"
      : `${segment.estimatedPedestrianWindChillC.toFixed(1)}°C`;

  return `${formatDebugTime(segment.estimatedMidpointTime)} · temp ${
    segment.temperatureC === null ? "n/a" : `${segment.temperatureC.toFixed(1)}°C`
  } · estimated wind chill ${windChill} · cost ${segment.comfortCostRate.toFixed(
    2,
  )}`;
}

function formatComfortCompleteness(comfortAnalysis: ComfortAnalysisResult) {
  const completeness = comfortAnalysis.completeness;

  return `available: weather ${formatBoolean(completeness.weatherAvailable)} · wind ${formatBoolean(
    completeness.windAvailable,
  )} · shade ${formatBoolean(completeness.shadeAvailable)} · rain ${formatBoolean(
    completeness.rainAvailable,
  )} · snow ${formatBoolean(completeness.snowAvailable)} · heat ${formatBoolean(
    completeness.heatAvailable,
  )}`;
}

function formatSnowSegmentDebug(snowAnalysis: SnowAnalysisResult) {
  const segment = snowAnalysis.segmentSnow[0];
  if (!segment) return "none";

  return `${formatDebugTime(segment.timestamp)} · ${segment.precipitationType ?? "unknown"} · wind factor ${segment.windDrivenSnowFactor.toFixed(
    2,
  )} · snow ${segment.estimatedSnowfallExposure.toFixed(2)} · ice ${segment.estimatedIceExposure.toFixed(
    2,
  )}`;
}

function formatBoolean(value: boolean) {
  return value ? "yes" : "no";
}
