import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Annotated

import typer

from clima_nqn.api.app import DEFAULT_DATA_ROOT
from clima_nqn.forecast.cli import forecast_app
from clima_nqn.io import basins as basins_io
from clima_nqn.io import camels_cl, dem, era5, flow, forcing, imerg, snow
from clima_nqn.io import isd as isd_io
from clima_nqn.io.enso import DEFAULT_PATH, build_enso, fetch_oni, read_enso, write_enso
from clima_nqn.layers import flood_stations
from clima_nqn.ops.cli import ops_app
from clima_nqn.publish import (
    PublishError,
    make_client,
    plan_layer_uploads,
    plan_uploads,
    publish_layers,
    publish_one_layer,
    resolve_credentials,
)
from clima_nqn.stages.ar import catalog as ar_catalog
from clima_nqn.stages.ar import enso as ar_enso
from clima_nqn.stages.ar import enso_extremes as ar_enso_extremes
from clima_nqn.stages.ar import extremes as ar_extremes
from clima_nqn.stages.ar import layer as ar_layer
from clima_nqn.stages.ar import response as ar_response
from clima_nqn.stages.debris import catchments as debris_catchments_mod
from clima_nqn.stages.debris import run as debris_run
from clima_nqn.stages.flood import causes as flood_causes
from clima_nqn.stages.flood import enso as flood_enso
from clima_nqn.stages.flood import extremes as flood_extremes
from clima_nqn.stages.flood import hindcast as flood_hindcast
from clima_nqn.stages.flood import hydro_models as flood_hydro
from clima_nqn.stages.flood import lstm as flood_lstm
from clima_nqn.stages.flood import streamflow_eval
from clima_nqn.stages.hindcast.cli import hindcast_app
from clima_nqn.stages.seasonal.cli import seasonal_app
from clima_nqn.stages.stations import qc as station_qc

app = typer.Typer(help="clima-nqn command line interface.")


@app.callback()
def main() -> None:
    """clima-nqn command line interface."""


@app.command()
def version() -> None:
    """Print the package version."""
    typer.echo("0.1.0")


app.add_typer(ops_app, name="ops")
app.add_typer(forecast_app, name="forecast")
app.add_typer(hindcast_app, name="hindcast")
app.add_typer(seasonal_app, name="seasonal")

enso_app = typer.Typer(help="Shared ENSO index (NOAA CPC ONI).")
app.add_typer(enso_app, name="enso")


@enso_app.command("fetch")
def enso_fetch(
    out: Annotated[Path, typer.Option(help="Output Parquet path.")] = DEFAULT_PATH,
) -> None:
    """Fetch ONI, classify phases and write the monthly Parquet."""
    df = build_enso(fetch_oni())
    path = write_enso(df, out)
    typer.echo(f"{len(df)} rows, {df['date'].min():%Y-%m} to {df['date'].max():%Y-%m} -> {path}")


dem_app = typer.Typer(help="Relief layer (Copernicus DEM GLO-30).")
app.add_typer(dem_app, name="dem")


@dem_app.command("fetch")
def dem_fetch(
    dest: Annotated[Path, typer.Option(help="Raw tile directory.")] = dem.RAW_DIR,
) -> None:
    """Download the GLO-30 tiles covering Neuquén (existing files are skipped)."""
    paths = dem.fetch_tiles(dest=dest)
    size = sum(p.stat().st_size for p in paths) / 1e6
    typer.echo(f"{len(paths)} tiles, {size:.0f} MB in {dest}")


@dem_app.command("build")
def dem_build(
    raw: Annotated[Path, typer.Option(help="Raw tile directory.")] = dem.RAW_DIR,
    out: Annotated[Path, typer.Option(help="Output layer directory.")] = dem.OUT_DIR,
    step: Annotated[float, typer.Option(help="Grid step in degrees.")] = dem.DEFAULT_STEP,
) -> None:
    """Decimate tiles to relief.bin (Float32 [lon, lat, elev_m]) with its manifest."""
    path = dem.build_relief(raw, out, step=step)
    typer.echo(f"{path.stat().st_size / 1e6:.2f} MB -> {path}")


@dem_app.command("tiles")
def dem_tiles(
    raw: Annotated[Path, typer.Option(help="Raw tile directory.")] = dem.RAW_DIR,
    out: Annotated[Path, typer.Option(help="Existing relief layer directory.")] = dem.OUT_DIR,
) -> None:
    """Build the two bordered relief tile levels and add their index to the layer."""
    typer.echo(dem.build_relief_tiles(raw, out))


debris_app = typer.Typer(help="Debris flows (phase 4).")
app.add_typer(debris_app, name="debris")


@debris_app.command("catchments")
def debris_catchments(
    targets: Annotated[
        Path, typer.Argument(help="GeoJSON of road lines / neighbourhood polygons.")
    ],
    bbox: Annotated[
        tuple[float, float, float, float], typer.Option(help="lon_min lat_min lon_max lat_max.")
    ],
    out: Annotated[Path, typer.Option(help="Output Parquet.")] = debris_run.OUT_PATH,
    min_area_km2: Annotated[float, typer.Option()] = debris_catchments_mod.DEFAULT_MIN_AREA_KM2,
    max_area_km2: Annotated[float, typer.Option()] = debris_catchments_mod.DEFAULT_MAX_AREA_KM2,
) -> None:
    """Small catchments draining onto the targets (F4.1); downloads GLO-30 tiles if missing."""
    path, n = debris_run.run(bbox, targets, out, min_area_km2, max_area_km2)
    typer.echo(f"{n} catchments -> {path}")


@debris_app.command("layer")
def debris_layer(
    catchments: Annotated[
        list[Path], typer.Argument(help="Catchment Parquet(s) from `debris catchments`.")
    ],
    out: Annotated[
        Path | None, typer.Option(help="Layer directory (default: <data root>/debris-catchments).")
    ] = None,
) -> None:
    """Build the debris-catchments viewer layer: peaks per CN scenario and return period (F4.3)."""
    from clima_nqn.layers import debris_catchments as layer

    typer.echo(layer.build(catchments, out or layer.DEFAULT_OUT))


@debris_app.command("flowsim-inputs")
def debris_flowsim_inputs(
    layer_dir: Annotated[
        Path, typer.Argument(help="Directorio de la capa debris-catchments publicada o local.")
    ],
    ids: Annotated[
        str | None, typer.Option(help="IDs separados por coma. Por defecto, las cuencas del ranking.")
    ] = None,
    dem_dir: Annotated[
        Path, typer.Option(help="Directorio GLO-30 de solo lectura. Las descargas van a una caché temporal.")
    ] = dem.RAW_DIR,
) -> None:
    """Genera insumos para flowsim dentro de flood/ y agrega su índice al manifiesto."""
    from clima_nqn.stages.debris.flowsim_inputs import write_inputs

    try:
        path, notes = write_inputs(
            layer_dir, dem_dir, [part.strip() for part in ids.split(",")] if ids is not None else None
        )
    except (KeyError, OSError, ValueError) as exc:
        typer.echo(f"No se pudieron generar los insumos de flowsim: {exc}", err=True)
        raise typer.Exit(code=1) from exc
    for note in notes:
        typer.echo(note, err=True)
    typer.echo(path)


@debris_app.command("flood-select")
def debris_flood_select(
    source: Annotated[Path, typer.Option(help="Capa debris-catchments con las simulaciones completas.")],
    out: Annotated[Path, typer.Option(help="Nuevo directorio para la capa seleccionada.")],
    ids: Annotated[str, typer.Option(help="IDs de cuenca separados por comas.")],
) -> None:
    """Copia las simulaciones seleccionadas de una capa debris-catchments."""
    from clima_nqn.stages.debris.flood_select import select_flood

    try:
        select_flood(source, out, ids)
    except (KeyError, OSError, TypeError, ValueError) as exc:
        typer.echo(f"No se pudo seleccionar las simulaciones: {exc}", err=True)
        raise typer.Exit(code=1) from exc
    typer.echo(out)


flow_app = typer.Typer(help="Daily streamflow from SNIH (phase 2).")
app.add_typer(flow_app, name="flow")

from clima_nqn.stages.flood import conditional_clim_cli

flow_app.command("conditional-clim")(conditional_clim_cli.conditional_clim)

from clima_nqn.stages.flood import highflow_cli

flow_app.command("highflow-fetch-ops")(highflow_cli.fetch_ops)
flow_app.command("highflow")(highflow_cli.highflow)


@flow_app.command("fetch")
def flow_fetch(
    raw: Annotated[Path, typer.Option(help="Raw JSON directory.")] = flow.RAW_DIR,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default all.")
    ] = None,
) -> None:
    """Download daily mean flow (SNIH, ~1 s between requests) to raw JSON."""
    path = flow.fetch_flow(raw, stations=station, progress=typer.echo)
    typer.echo(f"raw flow -> {path}")


@flow_app.command("ingest")
def flow_ingest(
    raw: Annotated[Path, typer.Option(help="Raw JSON directory.")] = flow.RAW_DIR,
    out: Annotated[Path, typer.Option(help="Output Parquet directory.")] = flow.OUT_DIR,
    report: Annotated[Path, typer.Option(help="Gap report path.")] = flow.REPORT_PATH,
) -> None:
    """Build per-station Parquet files and the gap report from raw JSON (no network)."""
    frames, meta = flow.ingest_flow(raw, out)
    if not frames:
        raise typer.BadParameter(f"no raw series in {raw} (run clima-nqn flow fetch)")
    flow.write_report(flow.build_report(frames, meta), report)
    typer.echo(f"{len(frames)} stations -> {out}; report -> {report}")


@flow_app.command("gev")
def flow_gev(
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    out: Annotated[
        Path, typer.Option(help="Output directory for <id>.json.")
    ] = flood_extremes.GEV_DIR,
    report: Annotated[Path, typer.Option(help="Report path.")] = flood_extremes.REPORT_PATH,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default 12004, 12010, 12012.")
    ] = None,
) -> None:
    """Annual maxima and GEV return levels with 95 % CI (pyextremes) per natural station."""
    results = flood_extremes.run(flow_dir, out, report, stations=station)
    typer.echo(f"{len(results)} stations -> {out}; report -> {report}")


@flow_app.command("enso")
def flow_enso(
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    enso: Annotated[Path, typer.Option(help="ENSO Parquet (clima-nqn enso fetch).")] = DEFAULT_PATH,
    out: Annotated[Path, typer.Option(help="Output JSON.")] = flood_enso.OUT_PATH,
    report: Annotated[Path, typer.Option(help="Report path.")] = flood_enso.REPORT_PATH,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default 12004, 12010, 12012.")
    ] = None,
    analysis_station: Annotated[
        list[int] | None,
        typer.Option(
            help="Station that counts for the F6.2 verdict (repeatable); default 12004, 12010. Others are flagged unreliable."
        ),
    ] = None,
    n_perm: Annotated[int, typer.Option(help="Permutations per phase test.")] = flood_enso.N_PERM,
    addendum: Annotated[
        bool, typer.Option(help="Run the post-hoc robustness addendum (12004, 12010).")
    ] = True,
    addendum_n_perm: Annotated[
        int, typer.Option(help="Permutations per addendum permutation test.")
    ] = flood_enso.N_PERM,
) -> None:
    """Flow by ENSO phase and GEV with ONI covariate vs. stationary, BH-adjusted (F2.7)."""
    if not enso.exists():
        raise typer.BadParameter(f"ENSO table not found: {enso} (run clima-nqn enso fetch)")
    res = flood_enso.run(
        flow_dir, enso, out, report, stations=station,
        analysis=tuple(analysis_station or flood_enso.ANALYSIS_STATIONS), n_perm=n_perm,
        addendum=addendum, addendum_n_perm=addendum_n_perm,
    )  # fmt: skip
    typer.echo(f"{len(res['stations'])} stations; verdict F6.2: {res['meta']['verdict']}")
    if "addendum" in res:
        typer.echo(f"gate F6.2 (addendum): {res['addendum']['gate']['outcome']}")
    typer.echo(f"-> {out}, {report}")


@flow_app.command("snow-fetch")
def flow_snow_fetch(
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    catalog: Annotated[
        Path, typer.Option(help="AR event catalog (clima-nqn ar catalog).")
    ] = flood_causes.DEFAULT_CATALOG,
    out: Annotated[Path, typer.Option(help="Output Parquet.")] = snow.DEFAULT_OUT,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default 12004, 12010, 12012.")
    ] = None,
    workers: Annotated[int, typer.Option(help="Concurrent day reads.")] = 16,
    retries: Annotated[int, typer.Option(help="Attempts per read.")] = 3,
    retry_wait: Annotated[float, typer.Option(help="Seconds of linear backoff.")] = 30,
    basins: Annotated[
        Path | None,
        typer.Option(
            "--basins",
            help="HydroBASINS GeoJSON (io/gauge_basins.geojson): read the snow over the basin "
            "polygons (cells weighted by cos(lat) x fraction) instead of the approximate boxes.",
        ),
    ] = None,
) -> None:
    """Download ERA5 snow water equivalent around the flood peaks (ARCO-ERA5, anonymous; F2.3)."""
    if not catalog.is_file():
        raise typer.BadParameter(f"AR catalog not found: {catalog}")
    if basins is not None and not basins.is_file():
        raise typer.BadParameter(f"basins file not found: {basins}")
    geoms = basins_io.read_geojson(basins) if basins is not None else None
    try:
        flood_causes.validate_stations(station, geoms)
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    _, period = flood_causes.load_catalog(catalog)
    floods = flood_causes.collect_floods(flow_dir, station, period, geoms)
    windows = [(sid, d) for sid, df in floods.items() for d in df["date"]]
    path = snow.fetch_snow(
        windows,
        out,
        basins={sid: geoms[sid] for sid in floods} if geoms is not None else None,
        workers=workers,
        retries=retries,
        retry_wait=retry_wait,
        progress=typer.echo,
    )
    typer.echo(f"snow -> {path}")


@flow_app.command("forcing")
def flow_forcing(
    era5_dir: Annotated[
        Path, typer.Option(help="Per-year ERA5 Zarr stores with tp and deg0l (era5 fetch).")
    ] = forcing.DEFAULT_ERA5_DIR,
    t2m_dir: Annotated[
        Path,
        typer.Option(
            help="Per-year ERA5 Zarr stores with t2m (era5 fetch --variables 2m_temperature). "
            "Missing years leave the temperature and PET columns NaN; rerun to fill them."
        ),
    ] = forcing.DEFAULT_T2M_DIR,
    t2m_run_id: Annotated[
        str | None, typer.Option(help="Workflow run id of the t2m download, recorded as source.")
    ] = None,
    dem_dir: Annotated[
        Path, typer.Option(help="GLO-30 tiles for the static elevation attributes.")
    ] = dem.RAW_DIR,
    out: Annotated[
        Path | None,
        typer.Option(
            help="Output Parquet (static JSON goes next to it); required with --basins "
            "(suggested: data/flow/forcing-basins.parquet)."
        ),
    ] = None,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default 12004, 12010, 12012.")
    ] = None,
    basins: Annotated[
        Path | None,
        typer.Option(
            help="GeoJSON of gauge basins (flow basins): average over the polygons, not the boxes."
        ),
    ] = None,
) -> None:
    """Daily ERA5 forcing (P, freezing level, T, PET) per upstream basin for the flow models (F2.5)."""
    polygons = None
    if basins is not None:
        if out is None:
            raise typer.BadParameter(
                "--out is required with --basins (suggested: data/flow/forcing-basins.parquet)",
                param_hint="--out",
            )
        try:
            polygons = basins_io.read_geojson(basins)
        except (OSError, KeyError, ValueError) as e:
            raise typer.BadParameter(str(e), param_hint="--basins") from e
    out = out or forcing.DEFAULT_OUT
    try:
        if polygons is not None:
            chosen = sorted(station or polygons)
        else:
            chosen = flood_causes.validate_stations(station)
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    source = None if basins is None else basins_io.read_geojson_meta(basins)["source"]
    try:
        result = forcing.build_forcing(
            era5_dir, out, t2m_dir, t2m_run_id, stations=chosen, progress=typer.echo,
            basins=polygons, basins_source=source,
        )  # fmt: skip
    except (FileNotFoundError, ValueError, KeyError) as e:
        raise typer.BadParameter(str(e)) from e
    static = forcing.build_static(
        out, dem_dir, stations=chosen, basins=polygons, basins_source=source
    )
    typer.echo(f"forcing -> {result['path']}")
    typer.echo(f"static -> {static}")
    if result["missing_t2m_years"]:
        years = ", ".join(str(y) for y in result["missing_t2m_years"])
        typer.echo(f"no temperature (NaN) for years: {years}; rerun once --t2m-dir has them")


@flow_app.command("forcing-static")
def flow_forcing_static(
    out: Annotated[
        Path, typer.Option(help="Forcing Parquet path whose static JSON is (re)built.")
    ] = forcing.DEFAULT_OUT,
    basins: Annotated[
        Path | None, typer.Option(help="GeoJSON of gauge basins; default: the approximate boxes.")
    ] = None,
    dem_dir: Annotated[Path, typer.Option(help="GLO-30 tiles.")] = dem.RAW_DIR,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default: all.")
    ] = None,
) -> None:
    """Rebuild only the static attributes JSON of a forcing file (DEM stats, hypsometry; F2.5)."""
    try:
        if basins is None:
            chosen = flood_causes.validate_stations(station)
            path = forcing.build_static(out, dem_dir, stations=chosen)
        else:
            polygons = basins_io.read_geojson(basins)
            chosen = sorted(station or polygons)
            source = basins_io.read_geojson_meta(basins)["source"]
            path = forcing.build_static(
                out, dem_dir, stations=chosen, basins=polygons, basins_source=source
            )
    except (OSError, KeyError, ValueError) as e:
        raise typer.BadParameter(str(e)) from e
    typer.echo(f"static -> {path}")


@flow_app.command("basins")
def flow_basins(
    hybas: Annotated[Path, typer.Option(help="HydroBASINS level-12 GeoParquet.")],
    flow_dir: Annotated[
        Path, typer.Option(help="Directory with stations.json (F2.1).")
    ] = flow.OUT_DIR,
    out: Annotated[Path, typer.Option(help="Output GeoJSON.")] = basins_io.DEFAULT_GEOJSON,
) -> None:
    """Delineate the gauge basins upstream of the HydroBASINS polygon holding each gauge (F2.5)."""
    try:
        path = basins_io.build(hybas, flow_dir / "stations.json", out, progress=typer.echo)
    except (OSError, KeyError, ValueError) as e:
        raise typer.BadParameter(str(e)) from e
    typer.echo(f"basins -> {path}")


@flow_app.command("lstm-train")
def flow_lstm_train(
    run_name: Annotated[str, typer.Option(help="Run name: output goes to <out-dir>/<run-name>.")],
    mode: Annotated[
        str, typer.Option(help="sim: forcing only; forecast: + observed flow up to the issue day.")
    ] = "sim",
    split: Annotated[
        str, typer.Option(help="default: test 2014-2025; alt: test 1980-1991 (hydrological years).")
    ] = "default",
    pretrain: Annotated[
        bool,
        typer.Option(
            "--pretrain/--no-pretrain",
            help="Pretrain on CAMELS-CL, then fine-tune on Neuquén (default), or train on Neuquén only.",
        ),
    ] = True,
    seeds: Annotated[int, typer.Option(help="Ensemble size (seeds 0..N-1).")] = 5,
    epochs: Annotated[
        int, typer.Option(help="Epochs of the Neuquén stage (fine-tune, or the whole training).")
    ] = 30,
    pretrain_epochs: Annotated[int, typer.Option(help="Epochs of the CAMELS-CL stage.")] = 10,
    samples_per_epoch: Annotated[
        int, typer.Option(help="Windows sampled per epoch (caps the cost of pretraining).")
    ] = 20000,
    hidden: Annotated[int, typer.Option(help="LSTM hidden size.")] = 64,
    seq_len: Annotated[int, typer.Option(help="Window (sim) or history (forecast) in days.")] = 365,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default: all in the forcing.")
    ] = None,
    forcing_path: Annotated[
        Path, typer.Option("--forcing", help="Forcing Parquet (clima-nqn flow forcing).")
    ] = forcing.DEFAULT_OUT,
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    camels_dir: Annotated[
        Path, typer.Option(help="Directory with the CAMELS-CL zips (PANGAEA download).")
    ] = camels_cl.DEFAULT_DIR,
    camels_cache: Annotated[
        Path, typer.Option(help="Tidy CAMELS-CL Parquet (built from the zips if missing).")
    ] = camels_cl.DEFAULT_OUT,
    out_dir: Annotated[Path, typer.Option(help="Runs directory.")] = flood_lstm.DEFAULT_RUNS_DIR,
) -> None:
    """Train the daily-streamflow LSTM (needs `uv sync --group ml`): CAMELS-CL pretraining + Neuquén (F2.5)."""
    try:
        flood_lstm.import_torch()
    except flood_lstm.TorchMissing as e:
        typer.echo(str(e), err=True)
        raise typer.Exit(1) from e
    cfg = flood_lstm.TrainConfig(
        mode=mode, split=split, pretrain=pretrain, seeds=tuple(range(seeds)), epochs=epochs,
        pretrain_epochs=pretrain_epochs, samples_per_epoch=samples_per_epoch, hidden=hidden,
        seq_len=seq_len,
    )  # fmt: skip
    if mode not in ("sim", "forecast"):
        raise typer.BadParameter("mode must be sim or forecast", param_hint="--mode")
    if split not in flood_lstm.SPLITS:
        raise typer.BadParameter(
            f"split must be one of {sorted(flood_lstm.SPLITS)}", param_hint="--split"
        )
    try:
        neuquen, info = flood_lstm.neuquen_basins(forcing_path, flow_dir, station)
        camels = None
        if pretrain:
            table, attrs = camels_cl.load_camels(camels_dir, camels_cache)
            ids = camels_cl.select_basins(table)
            typer.echo(
                f"CAMELS-CL: {len(ids)} of {table['gauge_id'].nunique()} basins with >= 10 years of flow"
            )
            camels = flood_lstm.camels_basins(table, attrs, ids)
    except (FileNotFoundError, ValueError, KeyError) as e:
        raise typer.BadParameter(str(e)) from e
    run = flood_lstm.train_run(
        neuquen, camels, cfg, info={"run_name": run_name, "neuquen": info}, progress=typer.echo
    )
    path = flood_lstm.save_run(run, out_dir / run_name)
    typer.echo(f"run -> {path}")


@flow_app.command("streamflow-eval")
def flow_streamflow_eval(
    run_name: Annotated[str, typer.Option(help="Run name (see flow lstm-train).")],
    forcing_path: Annotated[
        Path, typer.Option("--forcing", help="Forcing Parquet (clima-nqn flow forcing).")
    ] = forcing.DEFAULT_OUT,
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    out_dir: Annotated[Path, typer.Option(help="Runs directory.")] = flood_lstm.DEFAULT_RUNS_DIR,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default: those of the run.")
    ] = None,
) -> None:
    """Test-period NSE/KGE of the LSTM vs GR4J+CemaNeige and persistence; writes metrics.json (F2.5)."""
    try:
        flood_lstm.import_torch()
    except flood_lstm.TorchMissing as e:
        typer.echo(str(e), err=True)
        raise typer.Exit(1) from e
    try:
        run = flood_lstm.load_run(out_dir / run_name)
        ids = station or [int(i) for i in run.info.get("neuquen_basins", [])] or None
        basins, _ = flood_lstm.neuquen_basins(forcing_path, flow_dir, ids)
    except (FileNotFoundError, ValueError, KeyError) as e:
        raise typer.BadParameter(str(e)) from e
    cfg = run.config
    metrics = streamflow_eval.evaluate(
        basins, cfg.mode, cfg.split, hist=cfg.seq_len, lead=cfg.lead, run=run, progress=typer.echo
    )
    path = streamflow_eval.write_metrics(metrics, out_dir / run_name)
    typer.echo(streamflow_eval.metrics_table(metrics))
    typer.echo(f"metrics -> {path}")


@flow_app.command("gr4j-bands")
def flow_gr4j_bands(
    layers: Annotated[
        list[int] | None, typer.Option(help="CemaNeige layer count (repeatable); default 1 and 5.")
    ] = None,
    split: Annotated[
        str, typer.Option(help="default: test 2014-2025; alt: test 1980-1991 (hydrological years).")
    ] = "default",
    grad_p: Annotated[
        float, typer.Option(help="Precipitation gradient, 1/m (Valéry 2010).")
    ] = flood_hydro.GRAD_P,
    grad_t: Annotated[
        float, typer.Option(help="Temperature lapse rate, degC/m (constant; sin verificar).")
    ] = flood_hydro.GRAD_T,
    z_inputs_source: Annotated[
        str, typer.Option(help="Elevation the forcing represents: era5_orog or dem_mean.")
    ] = "era5_orog",
    seeds: Annotated[str, typer.Option(help="Calibration seeds, comma separated.")] = "0,1,2",
    maxiter: Annotated[int, typer.Option(help="Differential evolution generations.")] = 50,
    popsize: Annotated[int, typer.Option(help="Differential evolution population factor.")] = 8,
    x1_min: Annotated[
        float, typer.Option(help="Lower bound of GR4J x1 (mm); default 1.0 = the model default.")
    ] = flood_hydro.BOUNDS[0][0],
    x2_max_abs: Annotated[
        float,
        typer.Option(help="GR4J x2 is bounded to [-v, v] mm/d; default 10.0 = model default."),
    ] = flood_hydro.BOUNDS[1][1],
    workers: Annotated[int, typer.Option(help="Parallel processes (station x layer count).")] = 1,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default: all in the forcing.")
    ] = None,
    forcing_path: Annotated[
        Path, typer.Option("--forcing", help="Forcing Parquet (clima-nqn flow forcing).")
    ] = forcing.DEFAULT_OUT,
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    name: Annotated[
        str | None, typer.Option(help="Output name; default <split>-L<layers>.")
    ] = None,
    out: Annotated[
        Path | None, typer.Option(help="Output JSON; default data/flow/gr4j-bands/<name>.json.")
    ] = None,
) -> None:
    """GR4J+CemaNeige with elevation bands on the test years, no LSTM needed (F2.5)."""
    counts = sorted(set(layers or [1, 5]))
    if split not in flood_lstm.SPLITS:
        raise typer.BadParameter(
            f"split must be one of {sorted(flood_lstm.SPLITS)}", param_hint="--split"
        )
    if z_inputs_source not in streamflow_eval.Z_INPUT_SOURCES:
        raise typer.BadParameter(
            f"must be one of {sorted(streamflow_eval.Z_INPUT_SOURCES)}",
            param_hint="--z-inputs-source",
        )
    try:
        seed_list = tuple(int(s) for s in seeds.split(",") if s.strip())
        basins, _ = flood_lstm.neuquen_basins(forcing_path, flow_dir, station)
        static = json.loads(forcing_path.with_suffix(forcing.STATIC_SUFFIX).read_text())["basins"]
        result = streamflow_eval.gr4j_bands(
            basins, static, split, counts, seed_list, maxiter, popsize, grad_p, grad_t,
            z_inputs_source, workers=workers, progress=typer.echo,
            x1_min=x1_min, x2_max_abs=x2_max_abs,
        )  # fmt: skip
    except (FileNotFoundError, ValueError, KeyError) as e:
        raise typer.BadParameter(str(e)) from e
    stem = name or f"{split}-L{'-'.join(str(n) for n in counts)}"
    path = out or flow.OUT_DIR / "gr4j-bands" / f"{stem}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2, ensure_ascii=False, allow_nan=True))
    typer.echo(streamflow_eval.bands_table(result))
    typer.echo(f"gr4j-bands -> {path}")


@flow_app.command("lstm-hindcast")
def flow_lstm_hindcast(
    run_name: Annotated[str, typer.Option(help="Forecast-mode run name (see flow lstm-train).")],
    forcing_path: Annotated[
        Path, typer.Option("--forcing", help="Forcing Parquet (clima-nqn flow forcing).")
    ] = forcing.DEFAULT_OUT,
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    out_dir: Annotated[Path, typer.Option(help="Runs directory.")] = flood_lstm.DEFAULT_RUNS_DIR,
    out: Annotated[
        Path, typer.Option(help="Layer directory that receives events/<id>.json.")
    ] = flood_stations.DEFAULT_OUT,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default: those of the run.")
    ] = None,
) -> None:
    """Flood-card hindcasts of a forecast run for past test-year floods, into the flood-stations layer (F2.6)."""
    try:
        flood_lstm.import_torch()
    except flood_lstm.TorchMissing as e:
        typer.echo(str(e), err=True)
        raise typer.Exit(1) from e
    try:
        run = flood_lstm.load_run(out_dir / run_name)
        run.info.setdefault("run_name", run_name)
        ids = station or [int(i) for i in run.info.get("neuquen_basins", [])] or None
        basins, _ = flood_lstm.neuquen_basins(forcing_path, flow_dir, ids)
        payloads = flood_hindcast.build_events(
            run, basins, flow_dir, [str(i) for i in ids] if ids else None, progress=typer.echo
        )
    except (FileNotFoundError, ValueError, KeyError) as e:
        raise typer.BadParameter(str(e)) from e
    if not payloads:
        raise typer.BadParameter("no station has an annual-maximum flood in the test years")
    paths = flood_hindcast.write_events(payloads, out)
    typer.echo(f"{len(paths)} stations -> {out / flood_hindcast.EVENTS_DIR}")


@flow_app.command("causes")
def flow_causes(
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    gev_dir: Annotated[
        Path, typer.Option(help="GEV JSON directory of F2.2.")
    ] = flood_extremes.GEV_DIR,
    catalog: Annotated[
        Path, typer.Option(help="AR event catalog (clima-nqn ar catalog).")
    ] = flood_causes.DEFAULT_CATALOG,
    snow_path: Annotated[
        Path, typer.Option("--snow", help="Snow Parquet (clima-nqn flow snow-fetch).")
    ] = snow.DEFAULT_OUT,
    out: Annotated[Path, typer.Option(help="Output JSON.")] = flood_causes.OUT_PATH,
    report: Annotated[Path, typer.Option(help="Report path.")] = flood_causes.REPORT_PATH,
    station: Annotated[
        list[int] | None, typer.Option(help="Station ID (repeatable); default 12004, 12010, 12012.")
    ] = None,
    n_perm: Annotated[
        int, typer.Option(help="Draws of the chance baseline.")
    ] = flood_causes.N_PERM,
    basins: Annotated[
        Path | None,
        typer.Option(
            "--basins",
            help="HydroBASINS GeoJSON; the snow file must come from snow-fetch --basins.",
        ),
    ] = None,
    forcing_path: Annotated[
        Path | None,
        typer.Option(
            "--forcing",
            help="forcing-basins.parquet: adds the basin 0 degC level and precipitation per flood "
            "(reported only).",
        ),
    ] = None,
    compare_with: Annotated[
        Path | None,
        typer.Option(
            "--compare-with", help="causes.json of the box run: adds the comparison section."
        ),
    ] = None,
) -> None:
    """Label the annual floods by probable cause: AR window, chance baseline and snow (F2.3)."""
    if not catalog.is_file():
        raise typer.BadParameter(f"AR catalog not found: {catalog} (run clima-nqn ar catalog)")
    for opt, path in (
        ("basins", basins),
        ("forcing", forcing_path),
        ("compare-with", compare_with),
    ):
        if path is not None and not path.is_file():
            raise typer.BadParameter(f"--{opt} file not found: {path}")
    try:
        flood_causes.validate_stations(
            station, basins_io.read_geojson(basins) if basins is not None else None
        )
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    if not snow_path.is_file():
        typer.echo(
            f"warning: no snow file {snow_path}; snow is 'sin dato' (run clima-nqn flow snow-fetch)"
        )
    try:
        res = flood_causes.run(
            flow_dir,
            gev_dir,
            catalog,
            snow_path,
            out,
            report,
            stations=station,
            n_perm=n_perm,
            basins=basins,
            forcing=forcing_path,
            compare_with=compare_with,
        )
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    for s in res["stations"]:
        typer.echo(f"{s['station_id']}: {s['n_floods']} floods, {s['label_counts']}")
    typer.echo(f"-> {out}, {report}")


@flow_app.command("layer")
def flow_layer(
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    gev_dir: Annotated[
        Path, typer.Option(help="GEV JSON directory of F2.2.")
    ] = flood_extremes.GEV_DIR,
    out: Annotated[
        Path, typer.Option(help="Layer directory (manifest.json, stations.json, stations/).")
    ] = flood_stations.DEFAULT_OUT,
    causes: Annotated[
        Path | None,
        typer.Option(
            help="causes.json of F2.3 (default: <flow-dir>/causes.json if it exists); adds AR ids to top floods."
        ),
    ] = None,
) -> None:
    """Publish the flood-stations viewer layer: stations, daily flow and GEV return periods (F2.4)."""
    if not (flow_dir / "stations.json").is_file():
        raise typer.BadParameter(f"no stations.json in {flow_dir} (run clima-nqn flow ingest)")
    if causes is not None and not causes.is_file():
        raise typer.BadParameter(f"causes file not found: {causes}")
    layer_dir = flood_stations.build_layer(flow_dir, gev_dir, out, causes)
    stations = json.loads((layer_dir / "stations.json").read_text(encoding="utf-8"))
    typer.echo(f"{len(stations)} stations -> {layer_dir}")


era5_app = typer.Typer(help="Regional ERA5 for Neuquén (ARCO-ERA5 Zarr, no CDS account).")
app.add_typer(era5_app, name="era5")


@era5_app.command("fetch")
def era5_fetch(
    year: Annotated[int | None, typer.Option(help="Calendar year.")] = None,
    years: Annotated[
        str | None, typer.Option(help='Several years, e.g. "1980-2025" or "1980-1985,1990".')
    ] = None,
    months: Annotated[str, typer.Option(help='Months, e.g. "1-12", "3", "1,2,5-7".')] = "1-12",
    hours: Annotated[str, typer.Option(help='UTC hours, e.g. "0-23", "0,12".')] = "0-23",
    area: Annotated[
        str, typer.Option("--area", help="N,W,S,E (use --area=N,W,S,E for negatives).")
    ] = ",".join(f"{x:g}" for x in era5.NEUQUEN_BOX),
    out: Annotated[Path, typer.Option(help="Per-year store directory.")] = era5.DEFAULT_OUT,
    workers: Annotated[
        int, typer.Option(help="Concurrent hour-chunk reads.")
    ] = era5.DEFAULT_WORKERS,
    retries: Annotated[int, typer.Option(help="Attempts per read.")] = 3,
    variables: Annotated[
        str,
        typer.Option(
            help="Comma-separated ERA5 names or short names to fetch: "
            + ", ".join(f"{k} ({v})" for k, v in era5.AVAILABLE_VARIABLES.items())
            + ". Default: the four phase-1 variables."
        ),
    ] = ",".join(era5.VARIABLES),
) -> None:
    """Fetch one or more years to <out>/<year>.zarr (complete years skipped, incomplete rebuilt)."""
    if (year is None) == (years is None):
        raise typer.BadParameter("give exactly one of --year or --years")
    try:
        box = era5.parse_area(area)
        month_list, hour_list = era5.parse_months(months), era5.parse_hours(hours)
        year_list = [year] if year is not None else era5.parse_years(years or "")
        var_map = era5.resolve_variables(variables)
    except ValueError as exc:
        raise typer.BadParameter(str(exc)) from exc
    failed: list[int] = []
    for y in year_list:
        try:
            era5.fetch_year(
                y,
                month_list,
                hour_list,
                box,
                out,
                workers=workers,
                retries=retries,
                variables=var_map,
            )
        except Exception as exc:  # noqa: BLE001 - keep going, report at the end
            typer.echo(f"year {y} failed: {exc}", err=True)
            failed.append(y)
    if failed:
        typer.echo(f"years failed: {failed}", err=True)
        raise typer.Exit(1)


@era5_app.command("combine")
def era5_combine(
    src: Annotated[Path, typer.Option(help="Per-year store directory.")] = era5.DEFAULT_OUT,
    out: Annotated[Path, typer.Option(help="Combined store.")] = era5.COMBINED,
) -> None:
    """Concatenate all per-year stores into one time-series store."""
    era5.combine(src, out)


imerg_app = typer.Typer(
    help="Regional GPM IMERG V07 (Final or Late Run) precipitation for Neuquén."
)
app.add_typer(imerg_app, name="imerg")


def _imerg_product(product: str) -> imerg.Product:
    try:
        return imerg.get_product(product)
    except ValueError as exc:
        raise typer.BadParameter(str(exc)) from exc


@imerg_app.command("fetch")
def imerg_fetch(
    year: Annotated[int | None, typer.Option(help="Calendar year.")] = None,
    years: Annotated[str | None, typer.Option(help='Year range, e.g. "2000-2026".')] = None,
    months: Annotated[str, typer.Option(help='Months, e.g. "1-12", "4".')] = "1-12",
    out: Annotated[
        Path | None, typer.Option(help="Per-month Zarr directory (default: the product's).")
    ] = None,
    product: Annotated[str, typer.Option(help="IMERG product: final or late.")] = "final",
    workers: Annotated[
        int, typer.Option(help="Harmony download worker count.")
    ] = imerg.DEFAULT_WORKERS,
    parallel: Annotated[
        int, typer.Option(help="Months processed at once (one Harmony job each).", min=1)
    ] = imerg.DEFAULT_PARALLEL_MONTHS,
    deadline_min: Annotated[
        float | None,
        typer.Option(
            help="Stop after this many minutes: leave running jobs for the next run, skip unstarted months."
        ),
    ] = None,
) -> None:
    """Fetch monthly half-hourly IMERG data (complete months skipped, others rebuilt)."""
    prod = _imerg_product(product)
    out = prod.out_dir if out is None else out
    if (year is None) == (years is None):
        raise typer.BadParameter("give exactly one of --year or --years")
    try:
        selected_years = [year] if year is not None else era5.parse_years(years or "")
        selected_months = era5.parse_months(months)
    except ValueError as exc:
        raise typer.BadParameter(str(exc)) from exc
    start = max(imerg.FIRST_MONTH, (min(selected_years), min(selected_months)))
    requested = [(y, m) for y in selected_years for m in selected_months if (y, m) >= start]

    deadline = None if deadline_min is None else time.monotonic() + 60 * deadline_min

    def one(month: tuple[int, int]) -> str | None:
        y, m = month
        if deadline is not None and time.monotonic() >= deadline:
            typer.echo(f"{y}-{m:02d} failed: deadline passed before start, not submitted", err=True)
            return f"{y}-{m:02d}"
        try:
            if deadline is None:
                imerg.fetch_month(y, m, out, workers=workers, product=product)
            else:
                imerg.fetch_month(y, m, out, workers=workers, deadline=deadline, product=product)
        except Exception as exc:  # noqa: BLE001 - continue and summarize failures
            typer.echo(f"{y}-{m:02d} failed: {exc}", err=True)
            return f"{y}-{m:02d}"
        return None

    with ThreadPoolExecutor(max_workers=parallel) as pool:
        failed = [f for f in pool.map(one, requested) if f]
    if failed:
        typer.echo(f"months failed: {failed}", err=True)
        raise typer.Exit(1)


@imerg_app.command("cancel-running")
def imerg_cancel_running(
    label: Annotated[
        str | None, typer.Option(help="Harmony job label to cancel (default: the product's).")
    ] = None,
    product: Annotated[str, typer.Option(help="IMERG product: final or late.")] = "final",
    keep_months: Annotated[
        str,
        typer.Option(help="Comma-separated YYYY-MM months whose jobs are kept (newest per month)."),
    ] = "",
) -> None:
    """Cancel this account's active Harmony jobs with the given label."""
    prod = _imerg_product(product)
    label = prod.label if label is None else label
    keep = []
    for tag in (t.strip() for t in keep_months.split(",")):
        if not tag:
            continue
        try:
            y, m = (int(part) for part in tag.split("-"))
        except ValueError as exc:
            raise typer.BadParameter(f"invalid month {tag!r}, expected YYYY-MM") from exc
        keep.append(imerg.month_label(y, m, product))
    cancelled = imerg.cancel_running(
        imerg._client(imerg.DEFAULT_WORKERS), label, keep=keep, product=product
    )
    typer.echo(f"cancelled {len(cancelled)} job(s) with label {label!r}: {cancelled}")


@imerg_app.command("combine")
def imerg_combine(
    src: Annotated[
        Path | None, typer.Option(help="Per-month store directory (default: the product's).")
    ] = None,
    out: Annotated[
        Path | None, typer.Option(help="Combined Zarr store (default: the product's).")
    ] = None,
    product: Annotated[str, typer.Option(help="IMERG product: final or late.")] = "final",
) -> None:
    """Concatenate available per-month stores."""
    prod = _imerg_product(product)
    imerg.combine(
        prod.out_dir if src is None else src, prod.combined if out is None else out, product=product
    )


convection_app = typer.Typer(help="Convection and IDF in the Confluencia (phase 3).")
app.add_typer(convection_app, name="convection")


@convection_app.command("idf")
def convection_idf(
    zarr: Annotated[Path, typer.Option(help="IMERG Final Zarr.")] = Path(
        "data/raw/imerg/neuquen.zarr"
    ),
    out: Annotated[Path, typer.Option(help="IDF Parquet.")] = Path(
        "data/processed/idf/imerg_neuquen_idf.parquet"
    ),
) -> None:
    """IMERG-only IDF curves for Neuquén Aero, without bias correction (F3.3)."""
    from clima_nqn.stages.convection import idf

    res = idf.run(zarr, out)
    typer.echo(res["main"].query("method == 'gev_lmom'").round(2).to_string(index=False))
    typer.echo(f"wrote {out}")


@convection_app.command("layer")
def convection_layer(
    zarr: Annotated[Path, typer.Option(help="IMERG Final Zarr.")] = Path(
        "data/raw/imerg/neuquen.zarr"
    ),
    out: Annotated[
        Path | None, typer.Option(help="Layer directory (default: <data root>/convection-idf).")
    ] = None,
) -> None:
    """Build the convection-idf viewer layer: IDF curves + April 2014 replay (F3.5)."""
    from clima_nqn.layers import convection_idf

    typer.echo(convection_idf.build(zarr, out or convection_idf.DEFAULT_OUT))


@hindcast_app.command("verification-layer")
def hindcast_verification_layer(
    forecasts: Annotated[
        Path | None, typer.Option(help="F5.1 forecasts directory (default: data/f51-forecasts).")
    ] = None,
    reports: Annotated[
        Path | None,
        typer.Option(help="Reports directory with F5.2/F5.4/F5.8 JSON (default: reports/05)."),
    ] = None,
    out: Annotated[
        Path | None,
        typer.Option(help="Layer directory (default: data/processed/hindcast-verification)."),
    ] = None,
) -> None:
    """Build the hindcast-verification viewer layer: event forecasts vs. ERA5, skill curves, evidence gate (F5.6)."""
    from clima_nqn.layers import hindcast_verification as hv

    typer.echo(
        hv.build(
            forecasts or hv.DEFAULT_FORECASTS, reports or hv.DEFAULT_REPORTS, out or hv.DEFAULT_OUT
        )
    )


@convection_app.command("bias")
def convection_bias(
    zarr: Annotated[Path, typer.Option(help="IMERG Final Zarr.")] = Path(
        "data/raw/imerg/neuquen.zarr"
    ),
    isd_dir: Annotated[Path, typer.Option(help="NOAA ISD cache directory.")] = Path("data/raw/isd"),
) -> None:
    """IMERG vs Neuquén Aero (NOAA ISD) bias tables for reports/03/F3.4.md."""
    from clima_nqn.stages.convection import bias

    typer.echo(bias.run(zarr, isd_dir))


ar_app = typer.Typer(help="Atmospheric rivers in the Neuquén cordillera (phase 1).")
app.add_typer(ar_app, name="ar")


@ar_app.command("catalog")
def ar_catalog_cmd(
    bard_dir: Annotated[Path, typer.Option(help="Directory searched for bard_neuquen_*.nc.")],
    era5_dir: Annotated[Path, typer.Option(help="Directory with the <year>.zarr stores.")],
    threshold: Annotated[float, typer.Option(help="BARD probability threshold.")] = 0.67,
    max_gap_steps: Annotated[
        int, typer.Option(help="Non-AR 6-hourly steps allowed inside one event.")
    ] = 0,
    out: Annotated[Path, typer.Option(help="Output Parquet path.")] = ar_catalog.DEFAULT_OUT,
    enso: Annotated[
        Path, typer.Option(help="ENSO Parquet (clima-nqn enso fetch); skipped if missing.")
    ] = DEFAULT_PATH,
) -> None:
    """Build the AR event catalog (BARD events + ERA5 statistics over the cordillera polygon)."""
    bard = sorted(bard_dir.rglob("bard_neuquen_*.nc"))
    era5_stores = sorted(p for p in era5_dir.glob("[0-9][0-9][0-9][0-9].zarr") if p.is_dir())
    if not bard:
        raise typer.BadParameter(f"no bard_neuquen_*.nc under {bard_dir}")
    if not era5_stores:
        raise typer.BadParameter(f"no <year>.zarr stores in {era5_dir}")
    enso_df = read_enso(enso) if enso.exists() else None
    if enso_df is None:
        typer.echo(f"ENSO table not found at {enso}: enso_phase left empty", err=True)
    df = ar_catalog.build_catalog(bard, era5_stores, threshold, max_gap_steps, enso=enso_df)
    path = ar_catalog.write_catalog(df, out)
    period = df.attrs["period"]
    first, last = (int(x[:4]) for x in period.split("/"))
    years = last - first + 1
    typer.echo(
        f"{len(df)} events, {period}, {len(df) / years:.1f} events/year "
        f"(threshold {threshold}, max_gap_steps {max_gap_steps}) -> {path}"
    )


@ar_app.command("extremes")
def ar_extremes_cmd(
    events: Annotated[Path, typer.Option(help="Catalog Parquet (clima-nqn ar catalog).")] = (
        ar_catalog.DEFAULT_OUT
    ),
    era5_dir: Annotated[Path, typer.Option(help="Directory with the <year>.zarr stores.")] = (
        era5.DEFAULT_OUT
    ),
    out_dir: Annotated[Path, typer.Option(help="Directory for F1.4.md and F1.4.json.")] = (
        ar_catalog.DEFAULT_OUT.parent
    ),
) -> None:
    """Coincidence of extreme daily rain over the cordillera with AR events (F1.4)."""
    if not events.exists():
        raise typer.BadParameter(f"catalog not found: {events}")
    era5_stores = sorted(p for p in era5_dir.glob("[0-9][0-9][0-9][0-9].zarr") if p.is_dir())
    if not era5_stores:
        raise typer.BadParameter(f"no <year>.zarr stores in {era5_dir}")
    results = ar_extremes.run(events, era5_stores, out_dir)
    typer.echo(ar_extremes.headline(results))
    typer.echo(f"-> {out_dir / 'F1.4.md'}, {out_dir / 'F1.4.json'}")


@ar_app.command("enso")
def ar_enso_cmd(
    events: Annotated[Path, typer.Option(help="Catalog Parquet (clima-nqn ar catalog).")] = (
        ar_catalog.DEFAULT_OUT
    ),
    era5_dir: Annotated[Path, typer.Option(help="Directory with the <year>.zarr stores.")] = (
        era5.DEFAULT_OUT
    ),
    enso: Annotated[Path, typer.Option(help="ENSO Parquet (clima-nqn enso fetch).")] = DEFAULT_PATH,
    out_dir: Annotated[Path, typer.Option(help="Directory for F1.8.md and F1.8.json.")] = (
        ar_catalog.DEFAULT_OUT.parent
    ),
    n_perm: Annotated[int, typer.Option(help="Permutations per test.")] = 10000,
) -> None:
    """ARs by ENSO phase and season: permutation tests, BH-adjusted (F1.8)."""
    if not events.exists():
        raise typer.BadParameter(f"catalog not found: {events}")
    if not enso.exists():
        raise typer.BadParameter(f"ENSO table not found: {enso} (run clima-nqn enso fetch)")
    era5_stores = sorted(p for p in era5_dir.glob("[0-9][0-9][0-9][0-9].zarr") if p.is_dir())
    if not era5_stores:
        raise typer.BadParameter(f"no <year>.zarr stores in {era5_dir}")
    results = ar_enso.run(events, era5_stores, enso, out_dir, n_perm=n_perm)
    rows = results["rows"]
    typer.echo(
        f"{len(rows)} tests, {sum(r['sustained'] for r in rows)} with p<0.05, "
        f"{sum(r['sustained_bh'] for r in rows)} after BH"
    )
    typer.echo(f"-> {out_dir / 'F1.8.md'}, {out_dir / 'F1.8.json'}")


@ar_app.command("enso-extremes")
def ar_enso_extremes_cmd(
    events: Annotated[Path, typer.Option(help="Catalog Parquet (clima-nqn ar catalog).")] = (
        ar_catalog.DEFAULT_OUT
    ),
    era5_dir: Annotated[Path, typer.Option(help="Directory with the <year>.zarr stores.")] = (
        era5.DEFAULT_OUT
    ),
    enso: Annotated[Path, typer.Option(help="ENSO Parquet (clima-nqn enso fetch).")] = DEFAULT_PATH,
    out_dir: Annotated[Path, typer.Option(help="Directory for F1.9.md and F1.9.json.")] = (
        ar_catalog.DEFAULT_OUT.parent
    ),
    n_perm: Annotated[int, typer.Option(help="Permutations per test.")] = 10000,
) -> None:
    """Extreme-rain days by ENSO phase and ONI, with p95 and rectangle sensitivity (F1.9)."""
    if not events.exists():
        raise typer.BadParameter(f"catalog not found: {events}")
    if not enso.exists():
        raise typer.BadParameter(f"ENSO table not found: {enso} (run clima-nqn enso fetch)")
    era5_stores = sorted(p for p in era5_dir.glob("[0-9][0-9][0-9][0-9].zarr") if p.is_dir())
    if not era5_stores:
        raise typer.BadParameter(f"no <year>.zarr stores in {era5_dir}")
    payload = ar_enso_extremes.run(events, era5_stores, enso, out_dir, n_perm=n_perm)
    main = payload["variants"]["main"]
    for r in main["rows"]:
        typer.echo(
            f"{r['season']}: diff Nino-Nina {r['diff_nino_nina']:.2f} d, p_bh {r['p_bh']:.3f}, "
            f"robust {payload['robust'][r['season']]}"
        )
    typer.echo(f"-> {out_dir / 'F1.9.md'}, {out_dir / 'F1.9.json'}")


@ar_app.command("layer")
def ar_layer_cmd(
    events: Annotated[Path, typer.Option(help="Catalog Parquet (clima-nqn ar catalog).")] = (
        ar_catalog.DEFAULT_OUT
    ),
    era5_dir: Annotated[Path, typer.Option(help="Directory with the <year>.zarr stores.")] = (
        era5.DEFAULT_OUT
    ),
    out: Annotated[Path, typer.Option(help="Processed root; writes <out>/ar-events/.")] = (
        ar_layer.DEFAULT_OUT
    ),
    enso_report: Annotated[
        Path,
        typer.Option(
            help="F1.8 JSON (clima-nqn ar enso); published as enso.json when it exists, else skipped."
        ),
    ] = ar_catalog.DEFAULT_OUT.parent / "F1.8.json",
    extremes_report: Annotated[
        Path,
        typer.Option(
            help="F1.9 JSON (clima-nqn ar enso-extremes); published as enso-extremes.json when it exists, else skipped."
        ),
    ] = ar_catalog.DEFAULT_OUT.parent / "F1.9.json",
) -> None:
    """Publish the ar-events viewer layer: events, hourly IVT frames and the ENSO report (F1.6, F1.8)."""
    if not events.exists():
        raise typer.BadParameter(f"catalog not found: {events}")
    if not any(era5_dir.glob("[0-9][0-9][0-9][0-9].zarr")):
        raise typer.BadParameter(f"no <year>.zarr stores in {era5_dir}")
    layer_dir, index = ar_layer.build_layer(
        events,
        era5_dir,
        out,
        enso_report if enso_report.is_file() else None,
        extremes_report if extremes_report.is_file() else None,
    )
    frames = sum(e["n_frames"] for e in index["events"].values())
    typer.echo(f"{len(index['events'])} events with frames, {frames} hourly frames -> {layer_dir}")


@ar_app.command("response")
def ar_response_cmd(
    events: Annotated[Path, typer.Option(help="Catalog Parquet (clima-nqn ar catalog).")] = (
        ar_catalog.DEFAULT_OUT
    ),
    flow_dir: Annotated[Path, typer.Option(help="Parquet directory of F2.1.")] = flow.OUT_DIR,
    out: Annotated[Path, typer.Option(help="ar-events layer directory.")] = (
        ar_layer.DEFAULT_OUT / ar_layer.LAYER_ID
    ),
) -> None:
    """Write responses.json: flow before and peak flow after each AR event, per station (viewer S5)."""
    if not events.exists():
        raise typer.BadParameter(f"catalog not found: {events}")
    if not (flow_dir / "stations.json").is_file():
        raise typer.BadParameter(f"no stations.json in {flow_dir} (run clima-nqn flow ingest)")
    result = ar_response.build(events, flow_dir, out)
    pairs = sum(len(v) for v in result["events"].values())
    typer.echo(
        f"{len(result['events'])} events, {len(result['stations'])} stations, {pairs} pairs -> "
        f"{out / ar_response.RESPONSES_NAME}"
    )


@app.command("publish")
def publish_cmd(
    root: Annotated[
        Path | None,
        typer.Option(help="Processed data root (default: $CLIMA_NQN_DATA or data/processed)."),
    ] = None,
    prefix: Annotated[str, typer.Option(help="Key prefix inside the bucket.")] = "",
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="List the objects to upload; no env vars, no network.")
    ] = False,
    layer: Annotated[
        str | None,
        typer.Option(
            help="Publish only this layer and merge its entry into the live layers.json "
            "(refused if the live index cannot be read)."
        ),
    ] = None,
) -> None:
    """Upload layers and the layers.json index to Cloudflare R2 (reads R2_* env vars)."""
    data_root = Path(root or os.environ.get("CLIMA_NQN_DATA") or DEFAULT_DATA_ROOT)
    # A missing root would publish an empty layers.json over the live catalog.
    if not data_root.is_dir():
        typer.echo(f"data root not found: {data_root}", err=True)
        raise typer.Exit(1)
    if dry_run:
        try:
            uploads = (
                plan_layer_uploads(data_root, layer, prefix)
                if layer
                else plan_uploads(data_root, prefix)
            )
        except PublishError as exc:
            typer.echo(str(exc), err=True)
            raise typer.Exit(1) from exc
        for u in uploads:
            typer.echo(f"{u.key}  {u.size} B  {u.content_type}")
        total = sum(u.size for u in uploads)
        typer.echo(f"{len(uploads)} objects, {total / 1e6:.2f} MB (dry run)")
        return
    try:
        cfg = resolve_credentials(os.environ)
    except ValueError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(1) from exc
    client = make_client(cfg["R2_ACCOUNT_ID"], cfg["R2_ACCESS_KEY_ID"], cfg["R2_SECRET_ACCESS_KEY"])
    if layer:
        try:
            count, total = publish_one_layer(data_root, layer, client, cfg["R2_BUCKET"], prefix)
        except PublishError as exc:
            typer.echo(str(exc), err=True)
            raise typer.Exit(1) from exc
    else:
        count, total = publish_layers(data_root, client, cfg["R2_BUCKET"], prefix)
    typer.echo(f"{count} objects, {total / 1e6:.2f} MB -> bucket {cfg['R2_BUCKET']}")


stations_app = typer.Typer(help="Station observations with quality control (phase 3).")
app.add_typer(stations_app, name="stations")


@stations_app.command("qc")
def stations_qc(
    raw: Annotated[Path, typer.Option(help="Directory of annual ISD files.")] = isd_io.DEFAULT_DIR,
    out: Annotated[Path, typer.Option(help="Output Parquet directory.")] = station_qc.OUT_DIR,
    year_from: Annotated[int, typer.Option(help="First year.")] = 2000,
    year_to: Annotated[int, typer.Option(help="Last year.")] = 2025,
    download: Annotated[
        bool, typer.Option(help="Download missing years from the public noaa-isd-pds bucket.")
    ] = True,
) -> None:
    """Classify every ISD 877150 precipitation group (valid/reason) and write the QC and gap Parquet files."""
    try:
        qc, gaps, paths = station_qc.build(raw, range(year_from, year_to + 1), out, download)
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    typer.echo(f"{len(qc)} groups, {int(qc['valid'].sum())} valid -> {paths['qc']}")
    for reason, n in qc["reason"].value_counts().items():
        typer.echo(f"  {reason}: {n}")
    typer.echo(f"gap summary ({len(gaps)} rows) -> {paths['gaps']}")
