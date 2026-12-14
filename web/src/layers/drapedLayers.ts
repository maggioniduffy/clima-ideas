import type { Layer, LayerProps, UpdateParameters } from "@deck.gl/core";
import { BitmapLayer, GeoJsonLayer, PathLayer, ScatterplotLayer, SolidPolygonLayer, type BitmapLayerProps, type GeoJsonLayerProps, type ScatterplotLayerProps } from "@deck.gl/layers";
import { cutPolygonByGrid, cutPolylineByGrid } from "@math.gl/polygon";
import type { FloodQuad } from "../flowsim/render";
import type { CatchmentCollection, CatchmentFeature, CatchmentProps } from "./debrisCatchments";
import { FLAT_RELIEF, type ReliefSurface } from "./reliefSurface";

type Position = [number, number];
type RaisedPosition = [number, number, number];
type Ring = Position[];
type Polygon = Ring[];
type Geometry = CatchmentFeature["geometry"];

// About 145 m in each direction in Neuquén.
const GRID_LON_STEP = 0.00165;
const GRID_LAT_STEP = 0.00130;
type CutCatchment = {
  points: Position[];
  faces: number[][][];
  paths: number[][];
  bounds: [number, number, number, number];
};
const cutCache = new WeakMap<Geometry, CutCatchment>();

function polygons(geometry: Geometry): Polygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates as Polygon] : geometry.coordinates as Polygon[];
}

export function cutCatchment(geometry: Geometry): CutCatchment {
  const cached = cutCache.get(geometry);
  if (cached) return cached;
  const points: Position[] = [];
  const faces: number[][][] = [];
  const paths: number[][] = [];
  const bounds: CutCatchment["bounds"] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const rings of polygons(geometry)) {
    const origin = rings[0]?.[0];
    if (!origin) continue;
    const x = Math.floor(origin[0] / GRID_LON_STEP) * GRID_LON_STEP;
    const y = Math.floor(origin[1] / GRID_LAT_STEP) * GRID_LAT_STEP;
    const byX = new Map<number, Map<number, number>>();
    function point(u: number, v: number) {
      let byY = byX.get(u);
      if (!byY) byX.set(u, byY = new Map());
      let id = byY.get(v);
      if (id === undefined) {
        const lon = x + u * GRID_LON_STEP, lat = y + v * GRID_LAT_STEP;
        bounds[0] = Math.min(bounds[0], lon);
        bounds[1] = Math.min(bounds[1], lat);
        bounds[2] = Math.max(bounds[2], lon);
        bounds[3] = Math.max(bounds[3], lat);
        id = points.push([lon, lat]) - 1;
        byY.set(v, id);
      }
      return id;
    }

    // Unit spacing places intersections exactly on the grid lines during recursive clipping.
    const positions: number[] = [];
    const holes: number[] = [];
    for (const ring of rings) {
      if (ring.length < 4) continue;
      const start = positions.length;
      if (start) holes.push(start);
      for (const [lon, lat] of ring) positions.push((lon - x) / GRID_LON_STEP, (lat - y) / GRID_LAT_STEP);
      const line = cutPolylineByGrid(positions, { gridResolution: 1, startIndex: start }) as number[];
      const path: number[] = [];
      for (let i = 0; i < line.length; i += 2) path.push(point(line[i]!, line[i + 1]!));
      paths.push(path);
    }
    for (const part of cutPolygonByGrid(positions, holes, { gridResolution: 1 })) {
      const starts = [0, ...(part.holeIndices ?? []), part.positions.length];
      const face: number[][] = [];
      for (let r = 1; r < starts.length; r++) {
        const ring: number[] = [];
        for (let i = starts[r - 1]!; i < starts[r]!; i += 2) {
          ring.push(point(part.positions[i]!, part.positions[i + 1]!));
        }
        if (ring[0] !== ring[ring.length - 1]) ring.push(ring[0]!);
        face.push(ring);
      }
      faces.push(face);
    }
  }
  const result = { points, faces, paths, bounds };
  cutCache.set(geometry, result);
  return result;
}

type DrapedGeometry = {
  type: "GeometryCollection";
  geometries: [
    { type: "MultiPolygon"; coordinates: RaisedPosition[][][] },
    { type: "MultiLineString"; coordinates: RaisedPosition[][] },
  ];
};
const geometryCache = new WeakMap<Geometry, WeakMap<ReliefSurface, DrapedGeometry>>();

export function drapeCatchment(geometry: Geometry, surface: ReliefSurface): DrapedGeometry {
  const { points, faces, paths, bounds } = cutCatchment(geometry);
  const local = surface.forBounds?.(bounds) ?? surface;
  let bySurface = geometryCache.get(geometry);
  if (!bySurface) geometryCache.set(geometry, bySurface = new WeakMap());
  let raised = bySurface.get(local);
  if (raised) return raised;

  const lifted = points.map(([lon, lat]): RaisedPosition => [lon, lat, local.heightAt(lon, lat)]);
  const path = (indices: number[]) => indices.map((id) => lifted[id]!);
  raised = {
    type: "GeometryCollection",
    geometries: [
      { type: "MultiPolygon", coordinates: faces.map((rings) => rings.map(path)) },
      { type: "MultiLineString", coordinates: paths.map(path) },
    ],
  };
  bySurface.set(local, raised);
  return raised;
}

type SurfaceProps = { surface: ReliefSurface; flatParameters?: LayerProps["parameters"] | null };
const surfaceDefaults = { surface: FLAT_RELIEF };
type CatchmentExtraProps = SurfaceProps & { catchments: CatchmentCollection };

function overlayParameters({
  surface = FLAT_RELIEF, parameters, flatParameters = parameters ?? null,
}: Partial<SurfaceProps & LayerProps>) {
  return {
    flatParameters,
    // Draw coincident overlays in layer order without raising the depth buffer for flat reference layers.
    parameters: surface === FLAT_RELIEF ? flatParameters ?? undefined
      : { ...flatParameters, depthCompare: "always" as const, depthWriteEnabled: false },
  };
}

type DrapeProps = { surface: ReliefSurface; catchments: CatchmentCollection };
type PositionTessellator = {
  vertexStarts: number[];
  get(name: "positions"): ArrayLike<number> | null;
};
type DrapeRow = { __source: { index: number } };
type PositionGroup = {
  startRow: number;
  endRow: number;
  bounds: CutCatchment["bounds"];
  previous?: ReliefSurface;
};
type DrapePositions = {
  data: readonly DrapeRow[];
  starts: number[];
  positions: Float32Array | Float64Array;
  groups: PositionGroup[];
};
const drapePositions = new WeakMap<PositionTessellator, DrapePositions>();

function updateHeights(
  mesh: PositionTessellator,
  rows: readonly DrapeRow[],
  { catchments, surface }: DrapeProps,
  geometryChanged: boolean,
) {
  const positions = mesh.get("positions");
  if (!(positions instanceof Float64Array || positions instanceof Float32Array)) return;
  const starts = mesh.vertexStarts;
  let cache = drapePositions.get(mesh);
  if (!cache || geometryChanged || cache.data !== rows || cache.starts !== starts || cache.positions !== positions) {
    const groups: PositionGroup[] = [];
    let startRow = 0;
    while (startRow < rows.length) {
      const sourceIndex = rows[startRow]!.__source.index;
      let endRow = startRow + 1;
      while (endRow < rows.length && rows[endRow]!.__source.index === sourceIndex) endRow++;
      const bounds = cutCatchment(catchments.features[sourceIndex]!.geometry).bounds;
      groups.push({ startRow, endRow, bounds });
      startRow = endRow;
    }
    cache = { data: rows, starts, positions, groups };
    drapePositions.set(mesh, cache);
  }

  let startRow = Infinity;
  let endRow = 0;
  for (const group of cache.groups) {
    const local = surface.forBounds?.(group.bounds) ?? surface;
    if (local === group.previous) continue;
    const from = starts[group.startRow]! * 3, to = starts[group.endRow]! * 3;
    for (let i = from; i < to; i += 3) positions[i + 2] = local.heightAt(positions[i]!, positions[i + 1]!);
    group.previous = local;
    startRow = Math.min(startRow, group.startRow);
    endRow = group.endRow;
  }

  if (endRow > startRow) return { startRow, endRow };
}

// A terrain change only writes z into Deck's existing tessellated position buffer.
// Its vertex order, indices, colors and source-feature picking indices stay intact.
class DrapedCatchmentFill extends SolidPolygonLayer<DrapeRow, DrapeProps> {
  static layerName = "DrapedCatchmentFill";
  static defaultProps = { ...SolidPolygonLayer.defaultProps, ...surfaceDefaults };

  updateState(params: UpdateParameters<this>) {
    const geometryChanged = Boolean(params.changeFlags.dataChanged);
    super.updateState(params);
    if (!geometryChanged && params.props.surface === params.oldProps.surface) return;
    const range = updateHeights(this.state.polygonTesselator, this.props.data as DrapeRow[], this.props, geometryChanged);
    if (range) this.getAttributeManager()?.invalidate("vertexPositions", range);
  }
}

class DrapedCatchmentOutline extends PathLayer<DrapeRow, DrapeProps> {
  static layerName = "DrapedCatchmentOutline";
  static defaultProps = { ...PathLayer.defaultProps, ...surfaceDefaults };

  updateState(params: UpdateParameters<this>) {
    const geometryChanged = Boolean(params.changeFlags.dataChanged) ||
      params.context.viewport.resolution !== this.state.tessellationResolution;
    super.updateState(params);
    if (!geometryChanged && params.props.surface === params.oldProps.surface) return;
    const range = updateHeights(this.state.pathTesselator, this.props.data as DrapeRow[], this.props, geometryChanged);
    if (range) this.getAttributeManager()?.invalidate(
      this.context.device.type === "webgpu" ? "pathPositions" : "vertexPositions", range,
    );
  }
}

const collectionCache = new WeakMap<CatchmentCollection, unknown>();

function drapeCollection(catchments: CatchmentCollection) {
  let collection = collectionCache.get(catchments);
  if (!collection) {
    collection = {
      type: catchments.type,
      features: catchments.features.map((feature) => ({ ...feature, geometry: drapeCatchment(feature.geometry, FLAT_RELIEF) })),
    };
    collectionCache.set(catchments, collection);
  }
  return collection;
}

export class DrapedCatchmentLayer extends GeoJsonLayer<CatchmentProps, CatchmentExtraProps> {
  static layerName = "DrapedCatchmentLayer";
  static defaultProps = { ...GeoJsonLayer.defaultProps, ...surfaceDefaults };

  constructor(props: Partial<GeoJsonLayerProps<CatchmentProps> & CatchmentExtraProps> & Pick<CatchmentExtraProps, "catchments">) {
    const { catchments, surface = FLAT_RELIEF } = props;
    super({
      ...props,
      ...overlayParameters(props),
      data: (surface === FLAT_RELIEF ? catchments : drapeCollection(catchments)) as never,
      _subLayerProps: surface === FLAT_RELIEF ? undefined : {
        "polygons-fill": { type: DrapedCatchmentFill, surface, catchments },
        linestrings: { type: DrapedCatchmentOutline, surface, catchments },
      } as GeoJsonLayerProps<CatchmentProps>["_subLayerProps"],
      // The raised fill contains internal cell edges. Stroke only the original boundary paths.
      stroked: surface === FLAT_RELIEF,
    });
  }
}

const outletCache = new WeakMap<CatchmentFeature, WeakMap<ReliefSurface, RaisedPosition>>();

function outletPosition(feature: CatchmentFeature, surface: ReliefSurface): Position | RaisedPosition {
  const { outlet_lon: lon, outlet_lat: lat } = feature.properties;
  if (surface === FLAT_RELIEF) return [lon, lat];
  const local = surface.forBounds?.([lon, lat, lon, lat]) ?? surface;
  let bySurface = outletCache.get(feature);
  if (!bySurface) outletCache.set(feature, bySurface = new WeakMap());
  let position = bySurface.get(local);
  if (!position) {
    position = [lon, lat, local.heightAt(lon, lat)];
    bySurface.set(local, position);
  }
  return position;
}

export class DrapedOutletLayer extends ScatterplotLayer<CatchmentFeature, SurfaceProps> {
  static layerName = "DrapedOutletLayer";
  static defaultProps = { ...ScatterplotLayer.defaultProps, ...surfaceDefaults };

  constructor(props: Partial<ScatterplotLayerProps<CatchmentFeature> & SurfaceProps>) {
    const { surface = FLAT_RELIEF } = props;
    super({
      ...props,
      ...overlayParameters(props),
      getPosition: (feature) => outletPosition(feature, surface),
      updateTriggers: { ...props.updateTriggers, getPosition: surface },
    });
  }
}

function createFloodGrid(bounds: FloodQuad) {
  const [[swX, swY], [nwX, nwY], [neX, neY], [seX, seY]] = bounds;
  const cols = Math.max(1, Math.ceil(Math.max(Math.abs(seX - swX), Math.abs(neX - nwX)) / GRID_LON_STEP));
  const rows = Math.max(1, Math.ceil(Math.max(Math.abs(nwY - swY), Math.abs(neY - seY)) / GRID_LAT_STEP));
  const positions = new Float64Array((cols + 1) * (rows + 1) * 3);
  const texCoords = new Float32Array((cols + 1) * (rows + 1) * 2);
  const indices = new Uint32Array(cols * rows * 6);
  let vertex = 0, index = 0;
  for (let c = 0; c <= cols; c++) {
    const u = c / cols;
    for (let r = 0; r <= rows; r++, vertex++) {
      const v = r / rows;
      positions[3 * vertex] = (swX * (1 - v) + nwX * v) * (1 - u) + (seX * (1 - v) + neX * v) * u;
      positions[3 * vertex + 1] = (swY * (1 - v) + nwY * v) * (1 - u) + (seY * (1 - v) + neY * v) * u;
      texCoords[2 * vertex] = u;
      texCoords[2 * vertex + 1] = 1 - v;
      if (c && r) {
        const previous = vertex - (rows + 1);
        indices.set([previous, previous - 1, vertex - 1, previous, vertex - 1, vertex], index);
        index += 6;
      }
    }
  }
  return { vertexCount: indices.length, positions, indices, texCoords };
}

type FloodMesh = ReturnType<typeof createFloodGrid>;
type FloodGrid = {
  grid: FloodMesh;
  bounds: [number, number, number, number];
  meshes: WeakMap<ReliefSurface, FloodMesh>;
};
const floodGrids = new WeakMap<FloodQuad, FloodGrid>();

export class DrapedFloodLayer extends BitmapLayer<SurfaceProps> {
  static layerName = "DrapedFloodLayer";
  static defaultProps = { ...BitmapLayer.defaultProps, ...surfaceDefaults };

  constructor(props: Partial<BitmapLayerProps & SurfaceProps>) {
    super({ ...props, ...overlayParameters(props) });
  }

  protected _createMesh() {
    const { bounds, surface } = this.props;
    if (surface === FLAT_RELIEF || typeof bounds[0] === "number") return super._createMesh();
    const quad = bounds as FloodQuad;
    let cached = floodGrids.get(quad);
    if (!cached) {
      const x = quad.map(([lon]) => lon), y = quad.map(([, lat]) => lat);
      cached = {
        grid: createFloodGrid(quad),
        bounds: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)],
        meshes: new WeakMap(),
      };
      floodGrids.set(quad, cached);
    }
    const local = surface.forBounds?.(cached.bounds) ?? surface;
    let mesh = cached.meshes.get(local);
    if (!mesh) {
      const positions = cached.grid.positions.slice();
      for (let i = 0; i < positions.length; i += 3) positions[i + 2] = local.heightAt(positions[i]!, positions[i + 1]!);
      mesh = { ...cached.grid, positions };
      cached.meshes.set(local, mesh);
    }
    return mesh;
  }

  updateState(params: UpdateParameters<this>): void {
    super.updateState(params);
    const { props, oldProps } = params;
    if (props.bounds !== oldProps.bounds || props.surface === oldProps.surface) return;
    const oldMesh = this.state.mesh;
    const mesh = this._createMesh();
    if (mesh === oldMesh) return;
    this.state.model!.setVertexCount(mesh.vertexCount);
    const attributes = this.getAttributeManager()!;
    attributes.invalidate("positions");
    if (mesh.indices !== oldMesh?.indices) attributes.invalidate("indices");
    if (mesh.texCoords !== oldMesh?.texCoords) attributes.invalidate("texCoords");
    this.setState({ mesh });
  }
}

export function acceptsReliefSurface(layer: Layer): layer is DrapedCatchmentLayer | DrapedOutletLayer | DrapedFloodLayer {
  return layer instanceof DrapedCatchmentLayer || layer instanceof DrapedOutletLayer || layer instanceof DrapedFloodLayer;
}
