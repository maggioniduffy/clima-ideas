import type { exportResult, SideFileRef } from "@maggioniduffy/flowsim";

type ExportedResult = ReturnType<typeof exportResult>["json"];
export type FloodGrid = ExportedResult["grid"];
export interface FloodOutletAdjustment {
  published: { lat: number; lon: number };
  used: { lat: number; lon: number };
  distance_m: number;
}

export type FloodResult = Pick<ExportedResult, "schemaVersion" | "metadata" | "provenance" | "grid" | "points" | "sources">
  & { verificationStatus: string; maxH: SideFileRef<"m">; outletAdjustment?: FloodOutletAdjustment; outletDrainSlope?: number };

export interface FloodData {
  result: FloodResult;
  maxH: Float32Array;
}

export interface FloodResultsIndex {
  version: 1;
  runs: { id: string; t: string | number; cn: string; json: string; maxh: string }[];
  files: string[];
}
