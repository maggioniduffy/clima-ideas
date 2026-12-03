import { es } from "../i18n/es";
import type { DebrisFloodState } from "../layers/useDebrisFlood";
import type { FloodResult } from "../flowsim/result";
import { Disclosure } from "./Disclosure";

const copy = es.debris.flood;
const ramp = copy.depthTicks.map((_, i) => `var(--rain-${i}) ${i * 20}% ${(i + 1) * 20}%`).join(", ");

function hasUnverifiedSource({ source, period }: FloodResult["sources"]) {
  return [source, period].some((value) => value.trim().toLowerCase() === copy.unverified);
}

function FloodDetails({ result, mode, outletMaxH }: {
  result: FloodResult; mode: "precomputed" | "live"; outletMaxH?: number;
}) {
  const samples = result.points.find((point) => point.id === "outlet")?.series;
  const sampledDepth = samples?.reduce((max, sample) => Math.max(max, sample.depth_m), -Infinity);
  const depth = samples?.length ? outletMaxH ?? sampledDepth : undefined;
  const sampled = depth != null && outletMaxH == null;
  const unverified = result.provenance.filter(hasUnverifiedSource);
  const sources = result.provenance.filter((entry) => !hasUnverifiedSource(entry));
  const sourceText = copy.source(result.sources.source, result.sources.period);
  const showSource = hasUnverifiedSource(result.sources);

  return (
    <>
      <p className="conv-note" data-testid="debris-flood-mode">{copy.run(mode, result.metadata.backend)}</p>
      <p className="conv-note" data-testid="debris-flood-verification">{result.verificationStatus}</p>
      <p className="conv-note">{copy.verification}</p>
      <div className="debris-flood-legend" role="group" aria-label={copy.depth}>
        <p className="conv-label">{copy.depth}</p>
        <div className="map-legend-bar" style={{ background: `linear-gradient(to right, ${ramp})` }} />
        <div className="debris-flood-ticks">
          {copy.depthTicks.map((tick) => <span key={tick}>{tick}</span>)}
        </div>
        <p className="conv-note">{copy.cut}</p>
      </div>
      <dl className="kv debris-kv">
        <dt>{sampled ? copy.sampledOutletDepth(result.metadata.snapshotIntervalS) : copy.outletDepth}</dt>
        <dd className="num">{depth == null ? copy.noData : copy.metres(depth)}</dd>
      </dl>
      {result.outletAdjustment && <p className="conv-note">{copy.outletAdjustment(result.outletAdjustment.distance_m)}</p>}
      {result.outletDrainSlope != null && <p className="conv-note">{copy.outletDrainSlope(result.outletDrainSlope)}</p>}
      <p className="conv-note">{copy.downstream}</p>
      {showSource && <p className="conv-note">{sourceText}</p>}
      {unverified.map((entry, i) => (
        <p className="conv-note" key={i}>
          {entry.label}<br /><span>{copy.source(entry.source, entry.period)}</span>
        </p>
      ))}
      <Disclosure label={copy.provenance} data-testid="debris-flood-provenance">
        {!showSource && <p className="conv-note">{sourceText}</p>}
        {sources.map((entry, i) => (
          <Disclosure key={i} label={es.disclosure.input(entry.label)}>
            <p className="conv-note">{copy.source(entry.source, entry.period)}</p>
          </Disclosure>
        ))}
      </Disclosure>
    </>
  );
}

export function DebrisFlood({ state }: { state: DebrisFloodState }) {
  const status = state.status;
  const run = "run" in state ? state.run : undefined;
  const message = status === "running"
    ? (state.backend ? copy.simulating(state.backend) : copy.preparing)
    : status === "result" ? (state.liveFailed ? copy.failed : null)
    : status === "ready" ? null : copy[status];
  const notes = state.notes?.filter((note) => status === "result" || note !== copy.verification);

  return (
    <section className="debris-flood" data-testid="debris-flood" aria-labelledby="debris-flood-title">
      <h4 className="debris-h" id="debris-flood-title">{copy.title}</h4>
      {message && <p className="conv-note" role="status">{message}</p>}
      {status === "running" && (
        <div className="debris-flood-controls">
          <progress max={1} value={state.progress} aria-label={message ?? copy.preparing} />
          <button type="button" onClick={state.cancel}>{copy.cancel}</button>
        </div>
      )}
      {run && <button type="button" onClick={run}>{copy.simulate}</button>}
      {status === "result" && <FloodDetails result={state.result} mode={state.mode} outletMaxH={state.outletMaxH} />}
      {status !== "result" && state.notes?.includes(copy.verification) && <p className="conv-note">{copy.verification}</p>}
      {!!notes?.length && (
        <Disclosure label={copy.notes} data-testid="debris-flood-notes">
          <ul className="debris-caveats">
            {notes.map((note, i) => <li className="conv-note" key={i}>{note}</li>)}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
