---
layout: default
title: JavaScript client
description: Install and use the JavaScript client to search the index, filter results, and handle errors.
nav_title: Client
nav_order: 3
published: true
---

# JavaScript Client

The client gives an app immediate access to the combined OS and Overture data without a search service to build or operate. It fetches the manifest once, finds the relevant shard, and returns matching records. The public lookup has no API key or usage fee, and the consuming app does not need to host the data or run a backend. It does need an internet connection; browser ESM imports also need cross-origin modules allowed by the app's content security policy.

## Install the client

Install the current version directly from the public GitHub repository:

```bash
npm install @geovation/gb-name-index@github:Geovation/gb-name-index#main
```

Import the client using its package name:

```js
import { search, dataAttribution } from "@geovation/gb-name-index";

const places = await search("Baker Street");
```

For a reproducible installation, replace `main` with a release tag that includes the features you need. npm clones the source and runs the package's `prepare` build to create the bundles. Git must be available to npm. The package is not published to the npm registry.

## Use the latest client without installing

For browser apps, import the latest ESM bundle from GitHub Pages:

```js
import { search, dataAttribution } from "https://geovation.github.io/gb-name-index/client/index.js";

const places = await search("Baker Street");
```

For a versioned bundle without the GitHub npm dependency, download `gb-name-index-client-vX.Y.Z.zip` from [GitHub Releases](https://github.com/Geovation/gb-name-index/releases). It contains `index.js` (ESM), `index.cjs` (CommonJS), `index.global.js` (browser global), `LICENSE`, and `ATTRIBUTION.md`.

```js
import { createNameIndex } from "./gb-name-index-client/index.js";

const index = createNameIndex({ baseUrl: "https://example.org/gb-name-index/data" });
const places = await index.search("Baker Street");
```

For CommonJS, require the extracted file:

```js
const { search } = require("./gb-name-index-client/index.cjs");
```

For a browser page that uses script tags, load the global bundle and call `NameIndex.search()`:

```html
<script src="https://geovation.github.io/gb-name-index/client/index.global.js"></script>
<script>
  NameIndex.search("Baker Street").then((places) => console.log(places));
</script>
```

The default client uses the public GitHub Pages data directory. `baseUrl` should point to a directory containing `index.json` and its shard files. A custom `fetch` option is useful in tests or runtimes without a global `fetch`.

## Search behavior

`search(query, options)` matches names that start with the query. Current indexes lowercase and decompose accents, expand `ß` to `ss`, and remove other non-alphanumeric characters; older indexes retain their original normalization. Queries shorter than the manifest's minimum length return no results. A search result is an array of decoded records with a `moreAvailable` property.

Records are plain objects with lower-camel-case keys. Each record has a display `name`. When a search matches an alternate name instead, `name` remains the source's primary name and `matchedName` contains the name that matched. Optional fields with no value are omitted. The downloaded shard uses integer indexes for repeated strings to stay small; the client resolves those indexes through the manifest and returns normal strings:

```js
{
  name: "Sample Park",
  category: "park",
  locality: "Sampleton",
  region: "Example County",
  longitude: -0.11,
  latitude: 51.49,
  bbox: [-0.11002, 51.48998, -0.10998, 51.49002],
  source: "Overture Places"
}
```

`bbox` is optional and uses `[west, south, east, north]` order. Overture Places records are points, so this is the envelope around the point geometry, not a road, park, or city boundary. OS records in this index have representative coordinates but no bounds. Use `bbox` with a map's fit-to-bounds function only when it is useful; for point-like or missing bounds, center on `longitude` and `latitude` and choose an application zoom.

Options:

- `sources`: only return records from these source names.
- `categories`: only return records in these broad categories.
- `sourcePriority`: order preferred sources in the returned list.
- `categoryPriority`: order preferred categories within a source.
- `previewLimit`: target result count when the query ends at a branch that has several child shards. The default is 20.
- `maxShards`: maximum child shards inspected for a branch preview. The default is 12.
- `signal`: cancel in-flight fetches with an `AbortSignal`.

Exact name matches sort first, then source priority, category priority, and stable display fields. Values missing from a priority list sort after listed values. If a filter is omitted, the client does not filter on it. Rankings apply to the records collected, not to unvisited shards.

## Load more results

Use `searchPage` for a strict result limit and continuation. The existing `search` method remains available for applications using the array API.

```js
import { createNameIndex } from "@geovation/gb-name-index";

const index = createNameIndex();
const options = { limit: 12, categories: ["transportNetwork"] };
const first = await index.searchPage("London", options);
const next = first.nextCursor
  ? await index.searchPage("London", { ...options, cursor: first.nextCursor })
  : null;
```

Each page has `results`, `nextCursor`, `moreAvailable`, and `incomplete`. Pass the same query, filters, and priorities with the cursor. Cursors are for the same client and index version; restart the search after changing them. Results are ranked within each page, not globally across unvisited shards.

`limit` defaults to 20 and can be 1–100. `maxShards` defaults to 12 and can be 1–100. A page may be empty yet have a `nextCursor` when the shard budget is exhausted before a filtered match is found. `moreAvailable` is conservative: later shards may have no matching results. If an older index permanently truncated a name group, `incomplete` is true even after its available pages are exhausted.

```mermaid
%% caption: The client caches metadata, fetches the query's leaf or a bounded branch preview, then returns ranked records.
sequenceDiagram
  participant App as Calling application
  participant Client as JavaScript client
  participant Cache as Per-client cache
  participant Pages as GitHub Pages data
  App->>Client: Search query and active filters
  Client->>Cache: Check for cached manifest request
  alt First request or cache cleared
    Client->>Pages: GET /data/index.json (manifest)
    Pages-->>Client: Schema, routes, sources, and categories
    Client->>Cache: Cache manifest request
  else Manifest already loaded
    Cache-->>Client: Return cached manifest
  end
  Client->>Client: Normalize query and choose matching route
  alt Query resolves to one leaf
    Client->>Pages: GET the matching leaf shard
    Pages-->>Client: Compact rows for the query prefix
  else Query ends at a branch
    loop Until preview limit is reached
      Client->>Pages: GET the next child shard
      Pages-->>Client: Compact rows for the child prefix
    end
  end
  Client->>Client: Decode records, apply filters, and rank matches
  Client-->>App: Matching records and moreAvailable status
```

When a query identifies one leaf shard, the client reads that shard. If the query ends at a routing branch, it visits the exact-name shard first, then other child shards in a stable order, and returns a preview. Filters are applied before deciding whether the preview target has been met. `search` may return more than its target from a single shard and does not read overflow shards; use `searchPage` to page through those records.

## Client methods

- `createNameIndex(options)` creates a client with its own cached manifest and shard requests.
- `search(query, options)` returns matching records. A missing unrouted root shard is treated as an empty result; missing shards declared by a route and other failed HTTP responses reject the promise.
- `searchPage(query, options)` returns a bounded page and continuation cursor. A missing shard explicitly listed by a route or overflow entry rejects rather than appearing as an empty result.
- `metadata()` returns the cached manifest. Use it to build source and category filter controls.
- `clearCache()` drops cached manifest and shard data so the next call fetches fresh files. Concurrent callers have independent cancellation; completed requests are cached.
- `normalize(value)` exposes the same name normalization used for prefix matching.

The module also exports a ready-to-use `nameIndex`, its `search` method, and `dataAttribution`. Display the data attribution in the consuming product; see [Attribution](attribution.md).