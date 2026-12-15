import { useEffect, useRef, useState } from "react";
import { fetchLayerData, type LayerManifest } from "../api/client";
import type { AnalogsData, HindcastCases, HindcastSkill } from "./hindcast";

interface Verification {
  skill: HindcastSkill;
  /** `null` when the `hindcast-analogs` layer is absent or fails to load: the panel then omits that section. */
  analogs: AnalogsData | null;
}

const fileOf = (layer: LayerManifest | undefined, name: string) => layer?.files.find((f) => f === name);

/**
 * `hindcast-verification` layer (F5.6): forecasts of the F1.3 events against ERA5, skill curves and the evidence gate.
 * Cases are shared with the event story. Skill and optional analogs load only for the verification panel.
 */
export function useHindcast(layer: LayerManifest | undefined, analogsLayer: LayerManifest | undefined, active: boolean, story = false) {
  const layerId = layer?.id;
  const casesFile = fileOf(layer, "cases.json");
  const skillFile = fileOf(layer, "skill.json");
  const analogsId = analogsLayer?.id;
  const analogsFile = fileOf(analogsLayer, "analogs.json");
  const [verification, setVerification] = useState<Verification | null>(null);
  const [failed, setFailed] = useState(false);
  const [lastDemand, setLastDemand] = useState({ active, story });
  const [caseResult, setCaseResult] = useState<{ layerId: string; data: HindcastCases | null } | null>(null);
  const pendingCases = useRef<{ layerId: string } | null>(null);
  const caseSnapshot = caseResult?.layerId === layerId ? caseResult : null;
  const cases = casesFile ? caseSnapshot?.data ?? null : null;
  const wantsCases = active || story;

  if (lastDemand.active !== active || lastDemand.story !== story) {
    setLastDemand({ active, story });
    const reactivated = active && !lastDemand.active;
    if (reactivated) setFailed(false);
    if ((reactivated || (story && !lastDemand.story)) && caseSnapshot && !cases) setCaseResult(null);
  }

  useEffect(() => {
    if (!wantsCases || !layerId || !casesFile || caseSnapshot || pendingCases.current?.layerId === layerId) return;
    const request = { layerId };
    pendingCases.current = request;
    const finish = (data: HindcastCases | null) => {
      if (pendingCases.current !== request) return;
      pendingCases.current = null;
      setCaseResult({ layerId, data });
    };
    fetchLayerData<HindcastCases>(layerId, casesFile).then(finish, () => finish(null));
  }, [wantsCases, layerId, casesFile, caseSnapshot]);

  useEffect(() => {
    if (!active || !layerId || !casesFile || !skillFile || verification || failed) return;
    let cancelled = false;
    (async () => {
      const [skill, analogs] = await Promise.all([
        fetchLayerData<HindcastSkill>(layerId, skillFile),
        analogsId && analogsFile
          ? fetchLayerData<AnalogsData>(analogsId, analogsFile).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!cancelled) setVerification({ skill, analogs });
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [active, layerId, casesFile, skillFile, analogsId, analogsFile, verification, failed]);

  const casesStatus: "none" | "ready" | "error" | "loading" =
    !layerId || !casesFile ? "none" : cases ? "ready" : caseSnapshot ? "error" : wantsCases ? "loading" : "none";
  const status: "idle" | "loading" | "ready" | "error" = failed || (skillFile && casesStatus === "error")
    ? "error"
    : verification && cases
      ? "ready"
      : active && casesFile && skillFile
        ? "loading"
        : "idle";
  return { status, casesStatus, cases, skill: verification?.skill ?? null, analogs: verification?.analogs ?? null };
}

export type HindcastState = ReturnType<typeof useHindcast>;
