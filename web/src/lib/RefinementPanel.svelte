<script>
  import { ArrowDown, ArrowUp } from "@lucide/svelte";
  import { selectedCategoryLabel } from "./utils.js";

  /** Filter choices and callbacks; the parent app owns their selected values. */
  export let availableSources = [];
  export let selectedSources = [];
  export let categoriesBySource = {};
  export let categoryLabelsBySource = {};
  export let selectedCategories = [];
  export let onSourceChange = () => {};
  export let onCategoryChange = () => {};
  export let onSourceMove = () => {};
  export let onCategoryMove = () => {};

  let categoryQuery = "";

  $: orderedSources = [
    ...selectedSources,
    ...availableSources.filter((source) => !selectedSources.includes(source)),
  ];
  $: availableCategories = [...new Set(selectedSources.flatMap((source) => categoriesBySource[source] ?? []))];
  $: categoryChoices = [
    ...selectedCategories.filter((category) => availableCategories.includes(category)),
    ...availableCategories.filter((category) => !selectedCategories.includes(category)).sort((left, right) =>
      selectedCategoryLabel(left, selectedSources, categoriesBySource, categoryLabelsBySource)
        .localeCompare(selectedCategoryLabel(right, selectedSources, categoriesBySource, categoryLabelsBySource))
    ),
  ].map((category) => ({
    category,
    label: selectedCategoryLabel(category, selectedSources, categoriesBySource, categoryLabelsBySource),
    sources: selectedSources.filter((source) => categoriesBySource[source]?.includes(category)).join(", "),
    selectedIndex: selectedCategories.indexOf(category),
  })).filter((choice) =>
    `${choice.label} ${choice.category} ${choice.sources}`.toLowerCase().includes(categoryQuery.trim().toLowerCase())
  );
</script>

<details class="refinements">
  <summary>Refine results</summary>
  
  <section class="refinement-group" aria-labelledby="source-heading">
    <h2 id="source-heading">Sources</h2>
    <p class="refinement-help">Choose datasets to search. OS Open Names covers settlements, roads and geographic features; Overture Places adds businesses, services and amenities.</p>
    <p class="refinement-help">Use the arrows to put preferred sources first among loaded results. Exact-name matches come first regardless of source.</p>
    <ol class="priority-list" aria-label="Sources and priority">
      {#each orderedSources as source (source)}
        {@const index = selectedSources.indexOf(source)}
        <li>
          <label class="choice">
            <input type="checkbox" checked={index !== -1} onchange={() => onSourceChange(source)} />
            <span>{source}</span>
          </label>
          <button class="priority-button" type="button" title={`Move ${source} up`} aria-label={`Move ${source} up`} disabled={index <= 0} onclick={() => onSourceMove(index, -1)}><ArrowUp size={15} /></button>
          <button class="priority-button" type="button" title={`Move ${source} down`} aria-label={`Move ${source} down`} disabled={index === -1 || index === selectedSources.length - 1} onclick={() => onSourceMove(index, 1)}><ArrowDown size={15} /></button>
        </li>
      {/each}
    </ol>
  </section>

  <section class="refinement-group" aria-labelledby="category-heading">
    <h2 id="category-heading">Categories</h2>
    <p class="refinement-help">Select categories to narrow results, then use the arrows to prioritize them within each source. With none selected, all categories are included. Shared categories apply to every selected source that has them.</p>
    <p class="refinement-help">Priority applies to loaded results; filtering this list does not change it.</p>
    <input class="category-filter" type="search" bind:value={categoryQuery} placeholder="Filter categories" aria-label="Filter categories" />
    <div class="category-choices">
      <ol class="priority-list" aria-label="Categories and priority">
        {#each categoryChoices as choice (choice.category)}
          <li>
            <label class="choice">
              <input type="checkbox" checked={choice.selectedIndex !== -1} onchange={() => onCategoryChange(choice.category)} />
              <span>{choice.label}<small class="choice-source">{choice.sources}</small></span>
            </label>
            <button class="priority-button" type="button" title={`Move ${choice.label} up`} aria-label={`Move ${choice.label} up`} disabled={choice.selectedIndex <= 0} onclick={() => onCategoryMove(choice.selectedIndex, -1)}><ArrowUp size={15} /></button>
            <button class="priority-button" type="button" title={`Move ${choice.label} down`} aria-label={`Move ${choice.label} down`} disabled={choice.selectedIndex === -1 || choice.selectedIndex === selectedCategories.length - 1} onclick={() => onCategoryMove(choice.selectedIndex, 1)}><ArrowDown size={15} /></button>
          </li>
        {/each}
      </ol>
      {#if !categoryChoices.length}
        <p class="refinement-help">{selectedSources.length ? "No categories match this filter." : "Choose a source to see its categories."}</p>
      {/if}
    </div>
  </section>
</details>
