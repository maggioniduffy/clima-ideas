# Geographic references

- `neuquen-province.geojson`: outline of Neuquén province. Source: Natural Earth 1:10m Admin 1 - States, Provinces
  (`ne_10m_admin_1_states_provinces`, feature `ARG-1276`), from
  https://github.com/nvkelso/natural-earth-vector. License: public domain (https://www.naturalearthdata.com/about/terms-of-use/).
  Only change: coordinates rounded to 3 decimals. Scale 1:10m, so the outline is approximate (kilometers).

- `rivers.geojson` is a simplified reference network clipped to the viewer's ERA5 box
  (74–66° W, 43–34° S). It includes named Argentine courses from the IGN and regional
  rivers including Chile's Bío-Bío from Natural Earth.
  - **FUENTE: Instituto Geográfico Nacional de la República Argentina.**
    [Corriente de agua perenne, Capas SIG](https://www.ign.gob.ar/NuestrasActividades/InformacionGeoespacial/CapasSIG),
    archive packaged October 1, 2026 (the ZIP does not include a separate revision date).
    The [IGN data terms](https://www.ign.gob.ar/descargas/tyc3.html) permit derivative
    reuse under attribution and free sharing, and allow “modificación, adaptación,
    extracción, reordenamiento y combinación” where reuse preserves the meaning of
    the data. The original archive is preserved and the viewer extract is free.
  - **Natural Earth 1:10m Rivers + Lake Centerlines 5.0.0**, December 2021.
    The publisher states the data “are in the public domain.” See the
    [dataset](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/)
    and [terms of use](https://www.naturalearthdata.com/about/terms-of-use/).
  - HydroRIVERS v1.0 geometry is excluded. Its
    [technical documentation](https://data.hydrosheds.org/file/technical-documentation/HydroRIVERS_TechDoc_v10.pdf)
    and the [site terms](https://www.hydrosheds.org/terms-of-use) refer to the
    [HydroSHEDS product license](https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf),
    Appendix A §2.1.2, which prohibits distributing the licensed materials
    “as a stand-alone product” and conditions distribution in derivative works on an end-user license.

The build selects IGN names from the basin-explorer roster at Strahler order 4 or
above, plus Colorado, Grande and Barrancas. Orders 4, 5, and 6+ are the three width
classes. Colorado uses the widest class, Grande and Barrancas the middle class.
Natural Earth fills in additional regional names, excluding lake centerlines,
with middle width for scale ranks 6 and below. The builder joins adjoining
same-name segments, simplifies by 0.0015° (approximately 120–167 m across the
region), rounds to four decimals and preserves separate paths across source gaps.

Rebuild using the backend Python environment (Shapely) and the
[Natural Earth ZIP](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_rivers_lake_centerlines.zip):

```sh
backend/.venv/bin/python tools/geo/build_rivers.py /path/to/basin-explorer \
  --natural-earth /path/to/ne_10m_rivers_lake_centerlines.zip
```
