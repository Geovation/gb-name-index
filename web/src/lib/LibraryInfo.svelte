<!-- Static library-usage reference displayed below the interactive search harness. -->
<script>
  import { clientExample } from "./utils.js";

  export let selectedSources = [];
  export let selectedCategories = [];
  export let baseUrl;

  const clientBundleSize = __CLIENT_BUNDLE_SIZE__;
  let copyStatus = "";

  $: example = clientExample(selectedSources, selectedCategories, baseUrl);

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(example);
      copyStatus = "Example copied.";
    } catch {
      copyStatus = "Could not copy automatically. Select and copy the example below.";
    }
  }
</script>

<section class="library" id="use-client" aria-label="JavaScript library">
  <p class="eyebrow">Use the client</p>
  {#if clientBundleSize}
    <p>The client file is {clientBundleSize.gzipped} gzipped ({clientBundleSize.original} before compression).</p>
  {/if}
  <p>Search time starts after the typing pause and includes loading data and filtering results. It depends on your connection and which data is already cached.</p>
  <p>Install the current client from GitHub with npm. No registry account is needed:</p>
  <pre><code>npm install @geovation/gb-name-index@github:Geovation/gb-name-index#main</code></pre>
  <h2>Your autocomplete settings</h2>
  <p>Choose and reorder sources or categories in <strong>Refine results</strong>, then copy this example. With no categories selected, all categories are included.</p>
  <p>The example uses this harness's index URL; change it if you host a different index.</p>
  {#if !selectedSources.length}
    <p>Select at least one source to get matching results.</p>
  {/if}
  <button type="button" class="copy-example" onclick={copyExample}>Copy JavaScript</button>
  <span class="copy-status" aria-live="polite">{copyStatus}</span>
  <pre><code>{example}</code></pre>
  <p>The example uses <code>searchPage</code>. For repeatable installs, replace <code>main</code> with a release tag that includes it. The public index needs no API key, service fee, backend, or hosting.</p>
  <p class="eyebrow">Sample response</p>
  <p>Each result is a plain record. Empty fields are omitted, and optional <code>bbox</code> bounds are returned in west, south, east, north order.</p>
  <pre><code>&#123;
  "name": "Sample Park",
  "category": "park",
  "locality": "Sampleton",
  "region": "Example County",
  "longitude": -0.11,
  "latitude": 51.49,
  "bbox": [-0.11002, 51.48998, -0.10998, 51.49002],
  "source": "Sample: Overture Places"
&#125;</code></pre>
  <p><a href="../">Project documentation</a> · <a href="https://github.com/Geovation/gb-name-index/blob/main/docs/javascript-client.md">Client guide</a></p>
</section>
