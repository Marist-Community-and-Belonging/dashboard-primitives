const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const data = (name, year) => JSON.parse(readFileSync(join(__dirname, "web/data", `${name}-${year}.json`), "utf8"));

function overview() {
  const elements = new Map();
  const charts = [];
  const select = (selector) => {
    const table = selector.match(/^\[data-layout-table="(.*)"\]$/)?.[1];
    if (table) {
      if (table !== "values" && table !== "history") return null;
      return { closest: (tag) => ({ querySelector: () => select(`#overview-${table}-${tag === "details" ? "summary" : "caption"}`) }) };
    }
    if (!elements.has(selector)) elements.set(selector, { innerHTML: "", replaceChildren() { charts.length = 0; } });
    return elements.get(selector);
  };
  const context = vm.createContext({
    document: { querySelector: select },
    dataTooltip() {},
    fetch: () => new Promise(() => {}),
    setupCollectionYearSelector: () => new Promise(() => {}),
    renderTrendChart: (_container, options) => charts.push(options),
  });
  vm.runInContext(readFileSync(join(__dirname, "web/assets/tables.js"), "utf8"), context);
  vm.runInContext(readFileSync(join(__dirname, "web/assets/dashboard.js"), "utf8"), context);
  vm.runInContext(`dashboardState.layout = { elements: [
    { type: "trend", metric: "undergraduate_enrollment", title: "Undergraduate enrollment" },
    { type: "trend", metric: "acceptance_rate", title: "Acceptance rate" },
  ] }`, context);
  return { context, elements, charts };
}

test("merged profile preserves selected-year values across collections and clears unavailable data", () => {
  const { context, elements } = overview();
  for (const year of [2019, 2020, 2021, 2022, 2023]) {
    context.dataset = data("overview", year);
    context.related = {
      diversity: data("diversity-access", year),
      success: data("success-equity", year),
      affordability: data("affordability-resources", year),
    };
    vm.runInContext("renderMaristValues(dataset, related)", context);
    const html = elements.get("#overview-values-body").innerHTML;
    assert.equal((html.match(/<tr>/g) || []).length, 20);
    const lowest = context.related.affordability.income_bands[0];
    assert.ok(html.includes(`Net price, income ${lowest.display_name}`));
    assert.ok(html.includes(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(lowest.marist)));
    for (const outcome of context.related.success.outcomes) {
      assert.ok(html.includes(outcome.display_name));
      assert.ok(html.includes(outcome.cohort_year || outcome.data_year));
    }
    const composition = context.related.diversity.groups.find((group) => group.group === "marist");
    for (const category of context.related.diversity.categories) {
      const value = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(composition.normalized_shares[category.category_id] / 100);
      assert.ok(html.includes(`<th scope="row">${category.display_name}</th><td>${value}</td>`));
    }
  }
  context.related = {};
  vm.runInContext("renderMaristValues(dataset, related)", context);
  const html = elements.get("#overview-values-body").innerHTML;
  assert.ok(html.includes("Unavailable"));
  assert.ok(!html.includes("$25,331"));
  assert.ok(!html.includes("undefined"));
});

test("overview elements follow configured selection, ordering and plain-text labels", () => {
  const { context, charts } = overview();
  context.dataset = data("overview", 2023);
  context.history = [2019, 2023].map((year) => data("overview", year));
  vm.runInContext(`dashboardState.layout = { elements: [
    { type: "metric", metric: "pell_share", title: "<em>Access</em>", description: "Custom description" },
    { type: "metric", metric: "acceptance_rate" },
    { type: "trend", metric: "retention_rate", title: "Retention over time" },
  ] }`, context);
  const metrics = vm.runInContext('overviewElements("metric", dataset)', context);
  assert.deepEqual(Array.from(metrics, (metric) => metric.metric_id), ["pell_share", "acceptance_rate"]);
  assert.equal(metrics[0].display_name, "<em>Access</em>");
  assert.equal(metrics[0].description, "Custom description");
  assert.equal(metrics[1].display_name, context.dataset.metrics[1].display_name);
  const nodes = new Map();
  const article = { classList: { add() {} }, querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {});
    return nodes.get(selector);
  } };
  context.document.createElement = () => article;
  context.metric = metrics[0];
  vm.runInContext("metricCard(metric)", context);
  assert.equal(nodes.get("h3").textContent, "<em>Access</em>");
  assert.ok(!article.innerHTML.includes("<em>"));
  vm.runInContext("dashboardState.history = history; renderOverviewTrends()", context);
  assert.deepEqual(charts.map((chart) => chart.title), ["Retention over time"]);
  assert.equal(charts[0].points[1].marist, context.dataset.metrics.find((metric) => metric.metric_id === "retention_rate").value);
  vm.runInContext("dashboardState.layout.elements = []; renderOverviewTrends()", context);
  assert.equal(charts.length, 0);
});

test("overview keeps all six historical measures and charts enrollment and admissions", () => {
  const { context, elements, charts } = overview();
  context.history = [2019, 2020, 2021, 2022, 2023].map((year) => data("overview", year));
  vm.runInContext("dashboardState.history = history; renderOverviewTrends()", context);
  assert.deepEqual(charts.map((chart) => chart.title), ["Undergraduate enrollment", "Acceptance rate"]);
  assert.equal((elements.get("#overview-history-head").innerHTML.match(/<th /g) || []).length, 7);
  const html = elements.get("#overview-history-body").innerHTML;
  assert.equal((html.match(/<tr>/g) || []).length, 5);
  assert.equal((html.match(/<td>/g) || []).length, 30);
  for (const dataset of context.history) assert.ok(html.includes(dataset.release.collection_year));
});

test("summary configuration controls order and labels while preserving values and unavailable states", () => {
  const { context } = overview();
  const snapshot = { replaceChildren(...children) { this.children = children; } };
  context.document.querySelector = () => snapshot;
  context.document.createElement = () => {
    const nodes = new Map();
    return { querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, {});
      return nodes.get(selector);
    } };
  };
  context.summaries = ["campus", "diversity", "enrollment", "success", "affordability"].map((source) => ({
    type: "summary", source, title: `<em>${source}</em>`, description: `Question about ${source}`, link_label: `Explore ${source}`,
  }));
  vm.runInContext("dashboardState.layout.elements = summaries", context);
  for (const year of [2019, 2023]) {
    context.dataset = data("overview", year);
    context.related = {
      diversity: data("diversity-access", year), success: data("success-equity", year),
      affordability: data("affordability-resources", year), campus: { event_count: 5, days: [{}, {}] },
    };
    vm.runInContext("renderDashboardSnapshot(dataset, related)", context);
    assert.deepEqual(Array.from(snapshot.children, (card) => card.querySelector("h3").textContent), context.summaries.map((summary) => summary.title));
    for (const [index, card] of snapshot.children.entries()) {
      assert.equal(card.querySelector("header p").textContent, context.summaries[index].description);
      assert.equal(card.querySelector("a").textContent, context.summaries[index].link_label);
      assert.ok(!card.innerHTML.includes("<em>"));
      assert.ok(!card.innerHTML.includes("undefined"));
    }
    assert.ok(snapshot.children[0].innerHTML.includes("<dd>5</dd>"));
    assert.ok(snapshot.children[0].innerHTML.includes("<dd>2</dd>"));
    assert.ok(snapshot.children[1].innerHTML.includes(`/diversity-access?year=${encodeURIComponent(context.dataset.release.collection_year)}`));
    context.related = {};
    vm.runInContext("renderDashboardSnapshot(dataset, related)", context);
    assert.ok(snapshot.children[0].innerHTML.includes("Unavailable"));
    assert.ok(!snapshot.children[0].innerHTML.includes("<dd>0</dd>"));
    assert.ok(snapshot.children[1].innerHTML.includes("Composition data unavailable"));
  }
  vm.runInContext('dashboardState.layout.elements = [summaries[2]]; renderDashboardSnapshot(dataset, related)', context);
  assert.equal(snapshot.children.length, 1);
  vm.runInContext('dashboardState.layout.elements = []; renderDashboardSnapshot(dataset, related)', context);
  assert.equal(snapshot.children.length, 0);
});

test("section labels are plain text and update expanded and collapsed accessible names", () => {
  const { context } = overview();
  const nodes = new Map();
  context.document.getElementById = (id) => nodes.get(id);
  const button = {
    attributes: { "aria-expanded": "true" },
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = value; },
  };
  const section = { dataset: {}, querySelector: () => button };
  nodes.set("snapshot-heading", { textContent: "Original", closest: () => section });
  nodes.set("snapshot-heading-description", { textContent: "Original description" });
  vm.runInContext('dashboardState.layout.sections = { snapshot: { title: "<em>Summary</em>", description: "New description" } }; applyOverviewSections()', context);
  assert.equal(nodes.get("snapshot-heading").textContent, "<em>Summary</em>");
  assert.equal(nodes.get("snapshot-heading-description").textContent, "New description");
  assert.equal(button.attributes["aria-label"], "Collapse section: <em>Summary</em>");
  button.attributes["aria-expanded"] = "false";
  section.dataset.collapseOpen = "Explore all measures";
  vm.runInContext('dashboardState.layout.sections = { snapshot: { title: "Measures" } }; applyOverviewSections()', context);
  assert.equal(button.attributes["aria-label"], "Explore all measures: Measures");
  assert.equal(nodes.get("snapshot-heading-description").textContent, "New description");
  vm.runInContext('delete dashboardState.layout.sections; applyOverviewSections()', context);
  assert.equal(nodes.get("snapshot-heading").textContent, "Measures");
});

test("configured tables select and reorder measures across collections without changing data or units", () => {
  const { context, elements } = overview();
  context.tables = {
    values: { title: "Selected values", caption: "Values and reporting periods", measures: [
      { source: "income", metric: "income_over_110", title: "<em>Higher income</em>", area: "Cost & aid" },
      { source: "overview", metric: "retention_rate", title: "Returning students" },
      { source: "race", metric: "black" },
      { source: "composition", metric: "men_share" },
      { source: "outcomes", metric: "pell_six_year_graduation" },
    ] },
    history: { title: "Access and cost history", caption: "Selected measures over time", measures: [
      { source: "overview", metric: "pell_share", title: "Pell <share>" },
      { source: "overview", metric: "average_net_price" },
    ] },
  };
  vm.runInContext("dashboardState.layout.tables = tables; applyTableLabels(tables)", context);
  assert.equal(elements.get("#overview-values-summary").textContent, "Selected values");
  assert.equal(elements.get("#overview-values-caption").textContent, "Values and reporting periods");
  assert.equal(elements.get("#overview-history-summary").textContent, "Access and cost history");
  assert.equal(elements.get("#overview-history-caption").textContent, "Selected measures over time");
  for (const year of [2019, 2020, 2021, 2022, 2023]) {
    context.dataset = data("overview", year);
    context.related = {
      diversity: data("diversity-access", year), success: data("success-equity", year),
      affordability: data("affordability-resources", year),
    };
    vm.runInContext("renderMaristValues(dataset, related)", context);
    const html = elements.get("#overview-values-body").innerHTML;
    const rows = html.match(/<tr>.*?<\/tr>/g);
    assert.equal(rows.length, 5);
    assert.ok(rows[0].includes("Cost &amp; aid"));
    assert.ok(rows[0].includes("&lt;em&gt;Higher income&lt;/em&gt;"));
    const price = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(context.related.affordability.income_bands.at(-1).marist);
    assert.ok(rows[0].includes(price));
    assert.ok(rows[1].includes("Returning students"));
    assert.ok(rows[1].includes(context.dataset.metrics.find((metric) => metric.metric_id === "retention_rate").data_year));
    assert.ok(rows[2].includes("Black or African American"));
    assert.ok(rows[3].includes('scope="row">Men</th>'));
    const outcome = context.related.success.outcomes.find((outcome) => outcome.metric_id === "pell_six_year_graduation");
    assert.ok(rows[4].includes(outcome.cohort_year));
    assert.ok(!html.includes("undefined"));
    assert.ok(!html.includes("<em>"));
  }
  context.history = [2019, 2020, 2021, 2022, 2023].map((year) => data("overview", year));
  vm.runInContext("dashboardState.history = history; renderOverviewTrends()", context);
  const head = elements.get("#overview-history-head").innerHTML;
  assert.equal((head.match(/<th /g) || []).length, 3);
  assert.ok(head.indexOf("Pell &lt;share&gt;") < head.indexOf("Average net price"));
  const body = elements.get("#overview-history-body").innerHTML;
  assert.equal((body.match(/<tr>/g) || []).length, 5);
  assert.equal((body.match(/<td>/g) || []).length, 10);
  const firstMetric = context.history[0].metrics.find((metric) => metric.metric_id === "pell_share");
  const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(firstMetric.value / 100);
  assert.ok(body.includes(`<th scope="row">2019–20</th><td>${share}</td>`));
  context.related = {};
  vm.runInContext("renderMaristValues(dataset, related)", context);
  const missing = elements.get("#overview-values-body").innerHTML;
  assert.equal((missing.match(/<tr>/g) || []).length, 5);
  assert.ok(missing.includes("Unavailable"));
  assert.ok(!missing.includes("undefined"));
  const previousPrice = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(data("affordability-resources", 2023).income_bands.at(-1).marist);
  assert.ok(!missing.includes(previousPrice));
});

test("configured table values distinguish zero from unavailable", () => {
  const { context, elements } = overview();
  context.dataset = data("overview", 2023);
  vm.runInContext('dashboardState.layout.tables = { values: { measures: [{ source: "overview", metric: "pell_share" }] } }', context);
  const metric = context.dataset.metrics.find((metric) => metric.metric_id === "pell_share");
  metric.value = 0;
  vm.runInContext("renderMaristValues(dataset, {})", context);
  assert.ok(elements.get("#overview-values-body").innerHTML.includes("<td>0%</td>"));
  metric.value = null;
  vm.runInContext("renderMaristValues(dataset, {})", context);
  assert.ok(elements.get("#overview-values-body").innerHTML.includes("<td>Unavailable</td>"));
});

test("overview table labels ignore topic-page tables in the shared YAML layout", () => {
  const { context, elements } = overview();
  context.tables = Object.fromEntries([
    "values", "history", "diversity_composition", "diversity_institutions",
    "success_outcomes", "success_equity", "affordability_income",
  ].map((name) => [name, { title: `${name} title`, caption: `${name} caption`, measures: [] }]));
  vm.runInContext("applyTableLabels(tables)", context);
  assert.equal(elements.get("#overview-values-summary").textContent, "values title");
  assert.equal(elements.get("#overview-values-caption").textContent, "values caption");
  assert.equal(elements.get("#overview-history-summary").textContent, "history title");
  assert.equal(elements.get("#overview-history-caption").textContent, "history caption");
});

test("versioned browser scripts match their contents", () => {
  const web = join(__dirname, "web");
  for (const page of readdirSync(web).filter((name) => name.endsWith(".html"))) {
    const html = readFileSync(join(web, page), "utf8");
    for (const [, script, version] of html.matchAll(/src="\/assets\/([^"?]+)\?v=([a-f0-9]+)"/g)) {
      const actual = createHash("sha256").update(readFileSync(join(web, "assets", script))).digest("hex").slice(0, 8);
      assert.equal(version, actual, `${page}: update the cache version for ${script}`);
    }
  }
});
