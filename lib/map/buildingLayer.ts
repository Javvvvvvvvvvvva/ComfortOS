import {
  BufferGeometry, Camera, Color, DoubleSide, Float32BufferAttribute, Matrix4, Mesh,
  MeshBasicMaterial, Scene, ShapeUtils, Vector2, Vector3, WebGLRenderer,
} from "three";
import { MercatorCoordinate, type CustomLayerInterface } from "maplibre-gl";
import type { BuildingView } from "./buildingView";

export const BUILDING_LAYER = "ahhway-building-model";

// A local metric origin avoids the loss of precision of world coordinates on the GPU.
// One batch per view, including courtyards. Colors are illustrative, not sun simulation.
export function buildingMesh(view: BuildingView) {
  const {west, east, south, north} = view.bounds;
  const origin = MercatorCoordinate.fromLngLat([(west + east) / 2, (south + north) / 2]);
  const scale = origin.meterInMercatorCoordinateUnits();
  const transform = new Matrix4().makeTranslation(origin.x, origin.y, 0).scale(new Vector3(scale, -scale, scale));
  const vertices: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new Color();
  for (const block of view.blocks) {
    const rings = block.rings.map(ring => ring.map(([lng, lat]) => {
      const p = MercatorCoordinate.fromLngLat([lng, lat]);
      return new Vector2((p.x - origin.x) / scale, (origin.y - p.y) / scale);
    }));
    const roof = ShapeUtils.triangulateShape(rings[0], rings.slice(1));
    if (!roof.length) continue;
    const index = vertices.length / 3;
    color.set(block.estimated ? "#ebebe4" : "#e4e9e8");
    for (const ring of rings) for (const p of ring) {
      vertices.push(p.x, p.y, block.height);
      colors.push(color.r, color.g, color.b);
    }
    for (const [a,b,c] of roof) indices.push(index + a, index + b, index + c);
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const length = p.distanceTo(q);
      if (!length) continue;
      const offset = vertices.length / 3;
      vertices.push(p.x, p.y, block.base, q.x, q.y, block.base,
        q.x, q.y, block.height, p.x, p.y, block.height);
      const light = 0.52 + 0.34 * Math.abs((q.x - p.x) / length);
      color.set(block.estimated ? "#d6cfc2" : "#afc0c4").multiplyScalar(light);
      for (let j = 0; j < 4; j++) colors.push(color.r, color.g, color.b);
      indices.push(offset, offset+1, offset+2, offset, offset+2, offset+3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return { geometry, transform };
}

export function createBuildingLayer(onFailure: () => void) {
  const camera = new Camera();
  const scene = new Scene();
  const material = new MeshBasicMaterial({
    side: DoubleSide, vertexColors: true, transparent: true, opacity: 0.76,
  });
  material.forceSinglePass = true;
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let renderer: WebGLRenderer | undefined;
  let model: Matrix4 | undefined;
  let failed = false;
  const layer: CustomLayerInterface = {
    id: BUILDING_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(map, gl) {
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
      renderer.autoClear = false;
      renderer.debug.onShaderError = () => {
        failed = true;
        queueMicrotask(onFailure);
      };
    },
    render(gl, options) {
      if (!model || !renderer || failed || gl.isContextLost()) return;
      try {
        camera.projectionMatrix.fromArray(options.defaultProjectionData.mainMatrix).multiply(model);
        renderer.resetState();
        renderer.render(scene, camera);
      } catch {
        failed = true;
        queueMicrotask(onFailure);
      }
    },
    onRemove() {
      mesh.geometry.dispose();
      material.dispose();
      renderer?.dispose();
      renderer = undefined;
    },
  };
  return {
    layer,
    setView(view: BuildingView) {
      const next = buildingMesh(view);
      mesh.geometry.dispose();
      mesh.geometry = next.geometry;
      model = next.transform;
      return Boolean(mesh.geometry.index?.count);
    },
  };
}
