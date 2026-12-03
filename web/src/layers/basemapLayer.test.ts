import { BASEMAP_LAYER_ID, basemapAvailable, basemapUrl, buildBasemapLayer, cropRect } from "./basemapLayer";

test("tile URL uses the keyed raster endpoint, positron / dark-matter and @2x", () => {
  expect(basemapUrl("light", "k1")).toBe("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}@2x.png?key=k1");
  expect(basemapUrl("dark", "a b")).toBe("https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}@2x.png?key=a%20b");
});

test("the basemap layer is a non-pickable tile layer with a stable id", () => {
  const layer = buildBasemapLayer("dark", true, "k");
  expect(layer.id).toBe(BASEMAP_LAYER_ID);
  expect(layer.props.pickable).toBe(false);
  expect(layer.props.data).toBe(basemapUrl("dark", "k"));
  expect(layer.props.visible).toBe(true);
  expect(buildBasemapLayer("light", false, "k").props.visible).toBe(false);
});

test("without a key no basemap is drawn (CARTO would only return API KEY REQUIRED tiles)", () => {
  expect(basemapAvailable("")).toBe(false);
  expect(buildBasemapLayer("light", true, "").props.visible).toBe(false);
});

test("a clip sets the tile extent; without a clip the extent is unset", () => {
  const clip: [number, number, number, number] = [-72, -41, -68, -37];
  expect(buildBasemapLayer("light", true, "k", clip).props.extent).toEqual(clip);
  expect(buildBasemapLayer("light", true, "k").props.extent).toBeFalsy();
  expect(buildBasemapLayer("light", true, "k", null).props.extent).toBeFalsy();
});

describe("cropRect", () => {
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const tile: [number, number, number, number] = [-72, -42, -68, -36];

  test("tile fully inside the clip keeps the full image", () => {
    expect(cropRect(tile, [-80, -50, -60, -30], 512, 512)).toEqual({ sx: 0, sy: 0, sw: 512, sh: 512, bounds: tile });
  });

  test("tile fully outside the clip is dropped", () => {
    expect(cropRect(tile, [-60, -50, -50, -30], 512, 512)).toBeNull();
    expect(cropRect(tile, [-80, -30, -60, -20], 512, 512)).toBeNull();
  });

  test("west/east overlap crops linearly in longitude", () => {
    const r = cropRect(tile, [-70, -50, -60, -30], 512, 512)!;
    expect(r.bounds).toEqual([-70, -42, -68, -36]);
    expect(r.sx).toBeCloseTo(256);
    expect(r.sw).toBeCloseTo(256);
    expect(r.sy).toBe(0);
    expect(r.sh).toBe(512);
    const e = cropRect(tile, [-80, -50, -71, -30], 512, 512)!;
    expect(e.sx).toBe(0);
    expect(e.sw).toBeCloseTo(128);
  });

  test("north/south overlap crops by Web Mercator rows, not linear latitude", () => {
    const r = cropRect(tile, [-80, -40, -60, -30], 512, 512)!;
    const yTop = mercY(-36);
    const yBot = mercY(-42);
    const frac = (lat: number) => (yTop - mercY(lat)) / (yTop - yBot);
    expect(r.bounds).toEqual([-72, -40, -68, -36]);
    expect(r.sy).toBeCloseTo(0);
    expect(r.sh).toBeCloseTo(frac(-40) * 512, 6);
    const linear = ((-36 - -40) / 6) * 512;
    expect(Math.abs(r.sh - linear)).toBeGreaterThan(0.5);
    const s = cropRect(tile, [-80, -50, -60, -39], 512, 512)!;
    expect(s.sy).toBeCloseTo(frac(-39) * 512, 6);
    expect(s.sy + s.sh).toBeCloseTo(512, 6);
  });
});
