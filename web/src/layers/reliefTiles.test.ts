import { WebMercatorViewport } from "@deck.gl/core";
import { reliefColors } from "./reliefLayer";
import { decodeReliefTile, parseReliefTileIndex, selectReliefTiles, type ReliefTileView } from "./reliefTiles";

const origin = [-74.0001388889, -33.9998611111];
const core = 225;
const side = 227;

function index(files = ["tiles/1/4_4.bin", "tiles/2/16_16.bin", "tiles/2/17_16.bin"]) {
  return {
    version: 1, origin, core, border: 1, nodata: -32768,
    levels: [
      { id: "1", step: 1 / 225, span: 1, cols: 8, rows: 9, files: files.filter((file) => file.startsWith("tiles/1/")) },
      { id: "2", step: 1 / 900, span: 0.25, cols: 32, rows: 36, files: files.filter((file) => file.startsWith("tiles/2/")) },
    ],
  };
}

function view(zoom: number, width = 900, height = 600, pitch = 40, right = 0): ReliefTileView {
  const viewport = new WebMercatorViewport({ longitude: -69.75, latitude: -38.125, zoom, pitch, width, height });
  return { viewport, right: width - right, top: 0, bottom: height };
}

test("validates the fixed index and rejects unsafe or ambiguous entries", () => {
  const valid = index();
  expect(parseReliefTileIndex(valid)?.levels["2"].files.size).toBe(2);
  expect(parseReliefTileIndex(null)).toBeNull();
  expect(parseReliefTileIndex({ ...valid, version: 2 })).toBeNull();
  expect(parseReliefTileIndex({ ...valid, origin: [0, NaN] })).toBeNull();
  expect(parseReliefTileIndex({ ...valid, levels: [valid.levels[0]] })).toBeNull();
  for (const file of ["tiles/2/../17_16.bin", "tiles/2/32_0.bin", "tiles/2/017_16.bin"]) {
    expect(parseReliefTileIndex(index([file]))).toBeNull();
  }
  expect(parseReliefTileIndex(index(["tiles/2/17_16.bin", "tiles/2/17_16.bin"]))).toBeNull();
});

test.each([[8.49, null], [8.5, "1"], [10.49, "1"], [10.5, "2"], [12, "2"]])(
  "selects the terrain level at zoom %s",
  (zoom, level) => {
    expect(selectReliefTiles(parseReliefTileIndex(index())!, view(zoom))?.level.id ?? null).toBe(level);
  },
);

test("counts only intersected listed pieces against the wide and narrow budgets", () => {
  const parsed = parseReliefTileIndex(index([
    ...Array.from({ length: 8 * 9 }, (_, i) => "tiles/1/" + i % 8 + "_" + Math.floor(i / 8) + ".bin"),
    ...Array.from({ length: 32 * 36 }, (_, i) => "tiles/2/" + i % 32 + "_" + Math.floor(i / 32) + ".bin"),
  ]))!;
  expect(selectReliefTiles(parsed, view(10.5, 640, 2600))?.level.id).toBe("1");
  expect(selectReliefTiles(parsed, view(10.5, 641, 2600))?.level.id).toBe("2");
  expect(selectReliefTiles(parsed, view(10.5, 4096, 2500))?.level.id).toBe("1");
  expect(selectReliefTiles(parsed, view(8.5, 640, 8000))).toBeNull();
  expect(selectReliefTiles(parsed, view(10.5, 30_000, 30_000))).toBeNull();
  expect(selectReliefTiles(parsed, view(10.5, 900, 600, 40, 700))?.pieces.length).toBeLessThan(
    selectReliefTiles(parsed, view(10.5))?.pieces.length ?? 0,
  );
});

test("uses the real border and puts adjoining fine samples one step apart", () => {
  const parsed = parseReliefTileIndex(index())!;
  const level = parsed.levels["2"];
  function piece(col: number) {
    const buffer = new ArrayBuffer(side * side * 2);
    const data = new DataView(buffer);
    for (let row = 0; row < side; row++) for (let x = 0; x < side; x++) {
      data.setInt16((row * side + x) * 2, 500 + (col - 16) * core + x + row, true);
    }
    return decodeReliefTile(buffer, parsed.origin, level, { col, row: 16 });
  }
  const left = piece(16);
  const right = piece(17);
  const step = level.step;
  expect(left.length).toBe(core * core);
  expect(left.elevation[0]).toBe(502);
  expect(left.positions[2]).toBe(502 * 3);
  expect(left.shade[core - 1]).toBe(right.shade[0]);
  expect(reliefColors(left, "light").length).toBe(core * core * 4);
  const a = [left.positions[3 * (core - 1)]!, left.positions[1]!];
  const b = [right.positions[0]!, right.positions[1]!];
  expect(Math.abs(b[0]! - a[0]! - step)).toBeLessThan(step / 100);
  const viewport = view(12).viewport;
  const x = viewport.project(a)[0]!;
  expect(Math.abs(x - viewport.project([origin[0]! + 17 * level.span - step / 2, origin[1]! - 16 * level.span - step / 2])[0]!)).toBeLessThan(0.05);
  expect(viewport.project(b)[0]!).toBeGreaterThan(x);
  expect(() => decodeReliefTile(new ArrayBuffer(2), parsed.origin, level, { col: 16, row: 16 })).toThrow();
});


test("includes pieces beyond the flat far edge only when the pitched canvas sees them", () => {
  const farPiece = "tiles/2/16_15.bin";
  const parsed = parseReliefTileIndex(index([farPiece, "tiles/2/16_16.bin"]))!;
  const flat = selectReliefTiles(parsed, view(10.5, 900, 600, 0));
  const pitched = selectReliefTiles(parsed, view(10.5, 900, 600, 40));
  expect(flat?.pieces.map(({ file }) => file)).not.toContain(farPiece);
  expect(pitched?.pieces.map(({ file }) => file)).toContain(farPiece);
  const underPanel = { ...view(10.5, 900, 600, 40), top: 180 };
  expect(selectReliefTiles(parsed, underPanel)?.pieces.map(({ file }) => file)).not.toContain(farPiece);
});
