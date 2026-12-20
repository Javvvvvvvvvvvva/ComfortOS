import type { Map as StreetMap } from "maplibre-gl";
import { MINNEAPOLIS_CENTER } from "@/lib/geo/types";
import {
  MIN_BUILDING_ZOOM, containsPoint, viewCell, type BuildingView,
} from "./buildingView";

export type ModelState = "loading" | "visible" | "partial" | "empty" | "failed" | "zoom";
const initial = viewCell(MINNEAPOLIS_CENTER);
export type ViewCache = Map<string, BuildingView>;

async function readView(cell: ReturnType<typeof viewCell>, signal: AbortSignal, cache: ViewCache) {
  const cached = cache.get(cell.id);
  if (cached) return cached;
  const response = cell.id === initial.id
    ? await fetch("/buildings-20260819.json", {signal})
    : await fetch("/api/map/buildings", {
      method: "POST", body: JSON.stringify(cell.center), signal, cache: "no-store",
      headers: {"Content-Type": "application/json"},
    });
  if (response.status === 204) return {bounds: cell.bounds, blocks: [], partial: false};
  if (!response.ok) throw new Error("Building view unavailable");
  const view: BuildingView = await response.json();
  if (!Array.isArray(view.blocks) || !view.bounds) throw new Error("Invalid building view");
  if (signal.aborted) throw new Error("Cancelled building view");
  if (cache.size >= 4) cache.delete(cache.keys().next().value!);
  cache.set(cell.id, view);
  return view;
}

export function showBuildings(
  map: StreetMap, before: string, routeView: BuildingView | null,
  awaitingComparison: boolean, cache: ViewCache, update: (s: ModelState) => void,
) {
  let model: ReturnType<typeof import("./buildingLayer").createBuildingLayer> | undefined;
  let current: BuildingView | undefined;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let disposed = false;
  const clear = () => {
    if (model && map.getLayer(model.layer.id)) map.removeLayer(model.layer.id);
    model = undefined;
    current = undefined;
  };
  const fail = () => {
    if (disposed) return;
    clear();
    update("failed");
  };
  const refresh = async () => {
    if (disposed || document.hidden || map.isMoving()) return;
    const center = map.getCenter().wrap();
    const point = {longitude: center.lng, latitude: center.lat};
    if (map.getZoom() < MIN_BUILDING_ZOOM) {
      clear();
      update("zoom");
      return;
    }
    if (current && containsPoint(current.bounds, point, current === routeView ? 0 : 0.001)) {
      update(current.partial ? "partial" : "visible");
      return;
    }
    if (awaitingComparison && !routeView) return;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      if (!current) update("loading");
      const shared = routeView && containsPoint(routeView.bounds, point);
      const [view, module] = await Promise.all([
        shared ? routeView : readView(viewCell(point), controller.signal, cache),
        import("./buildingLayer"),
      ]);
      if (disposed || request !== controller) return;
      if (controller.signal.aborted) return fail();
      if (!view.blocks.length) {
        clear();
        update("empty");
        return;
      }
      if (!model) {
        model = module.createBuildingLayer(fail);
        map.addLayer(model.layer, map.getLayer(before) ? before : undefined);
      }
      if (!model.setView(view)) return fail();
      current = view;
      update(view.partial ? "partial" : "visible");
      map.triggerRepaint();
    } catch {
      if (!disposed && request === controller) fail();
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = undefined;
    }
  };
  const cancel = () => {
    clearTimeout(timer);
    const previous = request;
    request = undefined;
    previous?.abort();
  };
  const schedule = () => {
    cancel();
    if (!document.hidden) timer = setTimeout(refresh, 400);
  };
  map.on("movestart", cancel);
  map.on("moveend", schedule);
  map.on("webglcontextlost", fail);
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return () => {
    disposed = true;
    cancel();
    document.removeEventListener("visibilitychange", schedule);
    map.off("movestart", cancel);
    map.off("moveend", schedule);
    map.off("webglcontextlost", fail);
    clear();
  };
}
