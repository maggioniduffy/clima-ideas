import { es } from "../i18n/es";
import type { DebrisFloodState } from "../layers/useDebrisFlood";
import type { FloodResult } from "../flowsim/result";

const copy = es.debris.flood;
const ramp = copy.depthTicks.map((_, i) => `var(--rain-${i}) ${i * 20}% ${(i + 1) * 20}%`).join(", ");

function FloodDetails({ result, mode }: { result: FloodResult; mode: "precomputed" | "live" }) {
  const samples = result.points.find((point) => point.id === "outlet")?.series ?? result.points[0]?.series;
  const depth = samples?.length ? samples.reduce((max, sample) => Math.max(max, sample.depth_m), -Infinity) : null;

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
        <p className="conv-note">{copy.source(result.sources.source, result.sources.period)}</p>
      </div>
      <dl className="kv debris-kv">
        <dt>{copy.outletDepth}</dt>
        <dd className="num">{depth == null ? copy.noData : copy.metres(depth)}</dd>
      </dl>
      <p className="conv-note">{copy.downstream}</p>
      <div>
        <p className="conv-label">{copy.provenance}</p>
        <ul className="debris-caveats" data-testid="debris-flood-provenance">
          {result.provenance.map((entry, i) => (
            <li className="conv-note" key={i}>
              <span>{entry.label}</span>
              <span>{copy.source(entry.source, entry.period)}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function DebrisFlood({ state }: { state: DebrisFloodState }) {
  const status = state.status;
  const run = "run" in state ? state.run : undefined;
  const message = status === "running"
    ? (state.backend ? copy.simulating(state.backend) : copy.preparing)
    : status === "result" || status === "ready" ? null : copy[status];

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
      {status === "result" && <FloodDetails result={state.result} mode={state.mode} />}
    </section>
  );
}
