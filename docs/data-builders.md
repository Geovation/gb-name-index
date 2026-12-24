---
layout: default
title: Data builders
description: Learn how OS Open Names and Overture Places are combined into the searchable index.
nav_title: Data
nav_order: 2
published: true
---

# Data Builders

Apps otherwise have to reconcile two source schemas, coordinate systems, and category systems themselves. The builders do that work once, producing one searchable structure while retaining `source` for attribution and filtering. The main entry point is `builders/build_places_index.py`.

## Build the combined index

From the repository root, run:

```bash
.venv/bin/python -m builders.build_places_index
```

The builder discovers the current OS release and Overture release, reads records for Great Britain, applies the configured confidence and category rules, then writes the output to `build/data/`. The OS archive is cached in `.os-open-names-cache/` and reused until the source release changes. Overture files are read directly from the release assets; a coarse bounding box prunes remote parquet data, then a Natural Earth boundary excludes Northern Ireland and other non-GB locations, including when address country data is missing. This 1:10m boundary is approximate, particularly around coasts and small islands.

```mermaid
%% caption: Both datasets pass through source-specific filters before becoming compact, routed JSON files.
flowchart TD
  subgraph Sources[Source data]
    OS["OS Open Names CSV"] -->|CSV rows| OSRead["Read names<br/>convert British National Grid coordinates"]
    Overture["Overture Places GeoParquet"] -->|place records| OvertureRead["Keep named GB places<br/>apply confidence threshold"]
  end
  OSRead -->|eligible OS records| Select["Apply category rules<br/>remove strong cross-source matches"]
  OvertureRead -->|named GB places above threshold| Select
  Select -->|selected records from both sources| Normalize["Normalize names<br/>round coordinates<br/>assign source and category labels"]
  Normalize -->|shared fields and search keys| Encode["Encode rows in manifest field order"]
  Encode -->|compact field arrays| Shard["Split oversized prefixes<br/>page exact-name groups"]
  Shard -->|manifest, routes, and bounded shards| Output["build/data/<br/>published index files"]
```

## The shared index structure

Each source describes places differently. The build maps selected records into common fields so an app can search and filter both without understanding both source schemas. Public field names use lower camel case. A record has one display `name`; source-specific input labels stay inside the builder, not in the returned object. `source` preserves provenance; `category` is the broad filter used to group places, while `subtype` is a more specific source label when available.

| Field | What it contains |
| --- | --- |
| `name` | Display name used for prefix search. |
| `matchedName` | Alternate name matched by the query, when different from the display name. |
| `category` | Broad classification used to filter and rank results. |
| `subtype` | More specific source classification, when available. |
| `locality`, `postcodeDistrict`, `region` | Context used to distinguish similarly named results. |
| `longitude`, `latitude` | WGS 84 coordinates rounded to the precision recorded in the manifest. |
| `bbox` | Optional WGS 84 bounds in `[west, south, east, north]` order. |
| `source` | Original dataset name: `OS Open Names` or `Overture Places`. |
| `sourceId` | Original source identifier, when present; use with `source` to identify a record. |

`index.json` describes the source releases, field order (`schema`), string lookup tables, filter labels, attribution, and prefix routes. To keep the 5-million-record index small enough for static hosting, shard rows store integers for repeated categories, subtypes, places, regions, postcode districts, and sources. The client expands those indexes back to ordinary strings, so consuming apps never handle numeric dictionary ids.

Records are stored as compact arrays in JSON files named for their normalized name prefix. The client follows `routes` to find a leaf shard. Large prefixes split into longer prefixes to keep files small. Exact-name groups that cannot split further use numbered overflow shards, listed in `overflow`; `truncated` remains for older clients that can read only the first shard. Use the current client's `searchPage` method to access all overflow records.

OS `NAME2` and Overture common and unscoped name-rule values are indexed as alternate names. Matching an alternate returns the primary `name` and a `matchedName`; the current client suppresses duplicate matches for the same record. Older clients may show the alternate as `name` and may return more than one matching name for a place.

For example, the record fields are written in this order:

```text
name, category, subtype, locality, postcodeDistrict,
region, longitude, latitude, bbox, source, sourceId,
canonicalName, alternateNames
```

`bbox` is optional and follows the coordinate order used by [RFC 7946](https://www.rfc-editor.org/rfc/rfc7946#section-5). Overture Places records are points, so their bbox is only the envelope around that point, not the footprint of a park, road, or city. The OS CSV input supplies representative coordinates but no bounds, so OS records have no bbox in this index. For maps, use a meaningful bbox with `fitBounds`; when it is absent or nearly a point, center on `longitude`/`latitude` and choose a useful application zoom instead.

This shared structure is the product's main purpose: one small index and one client instead of separate source integrations. The default build keeps categories from both sources. To avoid discarding unique places, it removes an Overture record only when exactly one OS record of a clearly comparable type has the same name (ignoring case and whitespace) within 10 metres, and neither record has another possible match. It keeps the OS record and its matched Overture record's alternate names; Overture-only searches therefore do not include the removed match. Ambiguous or less certain duplicates remain. See [JavaScript client](javascript-client.md) for how apps search the index.

## Build options

Use the source limits for a smaller development build:

```bash
.venv/bin/python -m builders.build_places_index \
  --max-os-records 1000 \
  --max-overture-records 1000 \
  --output build/sample-data
```

Record limits reduce the rows written, but the builder still needs to discover/download its sources. For local Overture input, pass `--overture-input` with a Parquet file, glob, or URL. Other combined-builder options are:

- `--os-download-url` and `--os-cache` select the OS download endpoint and local archive cache.
- `--overture-release` and `--overture-stac-catalog` select the Overture release or catalog.
- `--minimum-confidence` sets the lowest accepted reported Overture confidence score; the default is `0.8`. Records without a confidence score are retained.
- `--memory-limit` sets DuckDB's memory limit.
- `--include-os-category` / `--exclude-os-category` select OS categories; repeat either flag to name multiple categories.
- `--include-overture-category` / `--exclude-overture-category` do the same for Overture basic categories.
- `--keep-duplicates` keeps both records even when there is a strong cross-source match.
- `--output` chooses the destination directory. The builder replaces this directory when it writes a successful build.

If the same category appears in both an include and an exclude option, the exclusion wins. OS categories must be listed in the builder's category catalog. Overture's category catalog changes between releases, so known categories get display labels while new categories are accepted by default.

The `postcodeDistrict` field adds context; it is separate from the `postcode` filter category, which refers to postcode records.

## Category reference

Categories are source-specific identifiers, not a single cross-source taxonomy. The OS catalog supports:

| Identifier | Label |
| --- | --- |
| `hydrography` | Water features |
| `landcover` | Land cover |
| `landform` | Landforms |
| `other` | Other named features |
| `populatedPlace` | Settlements and localities |
| `postcode` | Postcodes |
| `transportNetwork` | Roads and transport |

An index lists a category only if it contains records in that category. Overture uses its own basic categories, such as `cafe` or `restaurant`; its catalog can change between releases and is not exhaustively hard-coded here. See [Overture's Places guide](https://docs.overturemaps.org/guides/places/) for its taxonomy. The configured defaults and comparable types used for deduplication are in [the builder configuration](https://github.com/Geovation/gb-name-index/blob/main/builders/config.py).

For the complete set in the index being searched, read `categoriesBySource` from the client manifest or browse **Refine results** in the harness:

```js
const manifest = await index.metadata();
console.log(manifest.categoriesBySource);
console.log(manifest.categoryLabelsBySource);
```

Use the identifiers, not the display labels, in `categories` and `categoryPriority` options. A category filter applies to all selected sources; combine it with `sources` when a source-specific result is required.

## Other builder entry points

- `builders/build_os_open_names_index.py` builds an OS-only index. Run it with `python -m builders.build_os_open_names_index`; `--download-url`, `--cache`, `--max-records`, and `--output` control the build.
- `builders/build_overture_places_index.py` builds an Overture-only index. Run it with `python -m builders.build_overture_places_index`; `--input`, `--release`, `--country`, `--bbox`, `--minimum-confidence`, `--max-records`, `--memory-limit`, and `--output` control the build.
- `builders/config.py` contains the output schema, source names, shard limits, category labels/defaults, and comparable types for deduplication.
- `builders/data/gb-boundary.geojson` is derived from the public-domain [Natural Earth 1:10m map subunits](https://github.com/nvkelso/natural-earth-vector/blob/117488dc884bad03366ff727eca013e434615127/geojson/ne_10m_admin_0_map_subunits.geojson), selecting England, Scotland, and Wales.

The combined builder is the production path. The source-specific entry points are useful for inspecting or testing one source at a time.