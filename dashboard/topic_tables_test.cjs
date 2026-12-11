const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const data = (name, year) => JSON.parse(readFileSync(join(__dirname, "web/data", `${name}-${year}.json`), "utf8"));

function topic(page) {
  const elements = new Map();
  const element = () => ({ innerHTML: "", children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); }, setAttribute(name, value) { this[name] = value; } });
  const context = vm.createContext({
    document: {
      createElement: element,
      querySelector(selector) {
        if (selector.startsWith("[data-layout-table")) return null;
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
    },
    d3: { symbolCircle: "circle", symbolSquare: "square", symbolTriangle: "triangle" },
    dataTooltip() {},
    fetch: () => new Promise(() => {}),
    window: { dashboardLoading: { finish() {} } },
    console: { error() {} },
  });
  for (const script of ["tables", page]) vm.runInContext(readFileSync(join(__dirname, `web/assets/${script}.js`), "utf8"), context);
  return { context, elements };
}

const cases = [
  { page: "diversity-access", name: "diversity_composition", render: "renderCompositionTable(dataset)", body: "composition", head: "composition", source: "race", metrics: ["nonresident", "black"], rows: 3, defaults: 3, defaultColumns: 10, columns: 3 },
  { page: "diversity-access", name: "diversity_institutions", render: "renderInstitutionTable(dataset.institutions)", body: "scatter", head: "scatter", source: "institutions", metrics: ["enrollment", "group"], rows: 19, defaults: 19, defaultColumns: 5, columns: 3 },
  { page: "success-equity", name: "success_outcomes", render: "renderOutcomeTable(dataset)", body: "outcome", source: "outcomes", metrics: ["pell_six_year_graduation", "retention"], rows: 2, defaults: 4, columns: 9 },
  { page: "success-equity", name: "success_equity", render: "renderEquityTable(dataset)", body: "equity", source: "subgroups", metrics: ["pell", "women"], rows: 2, defaults: 14, columns: 7 },
  { page: "affordability-resources", name: "affordability_income", render: "renderIncomeTable(dataset)", body: "income", source: "income", metrics: ["income_over_110", "income_0_30"], rows: 2, defaults: 5, columns: 6 },
];

for (const config of cases) test(`${config.name} preserves defaults and renders configured selection across years`, () => {
  const { context, elements } = topic(config.page);
  for (const year of [2019, 2020, 2021, 2022, 2023]) {
    context.dataset = data(config.page, year);
    const before = JSON.stringify(context.dataset);
    vm.runInContext("tableLayout = {}", context);
    vm.runInContext(config.render, context);
    assert.equal(elements.get(`#${config.body}-table-body`).children.length, config.defaults);
    if (config.head) assert.equal((elements.get(`#${config.head}-table-head`).innerHTML.match(/<th /g) || []).length, config.defaultColumns);
    context.config = { [config.name]: { measures: config.metrics.map((metric, index) => ({ source: config.source, metric, title: index === 0 ? "<em>Selected & first</em>" : "Second measure" })) } };
    vm.runInContext("tableLayout = config", context);
    vm.runInContext(config.render, context);
    const rows = elements.get(`#${config.body}-table-body`).children;
    assert.equal(rows.length, config.rows);
    for (const row of rows) {
      assert.equal((row.innerHTML.match(/<t[hd][ >]/g) || []).length, config.columns);
      assert.ok(!row.innerHTML.includes("undefined"));
      assert.ok(!row.innerHTML.includes("<em>"));
    }
    const labels = config.head ? elements.get(`#${config.head}-table-head`).innerHTML : rows.map((row) => row.innerHTML).join("");
    assert.ok(labels.indexOf("&lt;em&gt;Selected &amp; first&lt;/em&gt;") < labels.indexOf("Second measure"));
    assert.equal(JSON.stringify(context.dataset), before, "table selection must not mutate chart/export data");
    if (config.source === "income") {
      const expected = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(context.dataset.income_bands.at(-1).marist);
      assert.ok(rows[0].innerHTML.includes(expected));
    } else if (config.source === "outcomes") {
      const outcome = context.dataset.outcomes.find((item) => item.metric_id === config.metrics[0]);
      assert.ok(rows[0].innerHTML.includes(outcome.cohort_year));
    }
  }
});

test("topic tables distinguish zero, missing values, and negative percentage-point gaps", () => {
  for (const config of cases) {
    const { context, elements } = topic(config.page);
    context.dataset = data(config.page, 2023);
    let record, field, expected;
    if (config.source === "race") {
      record = context.dataset.groups[0].reported_shares; field = "nonresident"; expected = "0%";
    } else if (config.source === "institutions") {
      record = context.dataset.institutions[0]; field = "enrollment"; expected = "0";
    } else if (config.source === "income") {
      record = context.dataset.income_bands.at(-1); field = "marist"; expected = "$0";
    } else {
      record = config.source === "outcomes" ? context.dataset.outcomes.find((item) => item.metric_id === config.metrics[0]) : context.dataset.subgroups.find((item) => item.subgroup_id === "pell");
      field = "value"; expected = "0%";
      if (config.source === "subgroups") record.gap = -5;
    }
    context.config = { [config.name]: { measures: [{ source: config.source, metric: config.metrics[0] }] } };
    vm.runInContext("tableLayout = config", context);
    record[field] = 0;
    vm.runInContext(config.render, context);
    assert.ok(elements.get(`#${config.body}-table-body`).children[0].innerHTML.includes(`<td>${expected}</td>`));
    if (config.source === "subgroups") assert.ok(elements.get(`#${config.body}-table-body`).children[0].innerHTML.includes("−5 pts"));
    record[field] = null;
    vm.runInContext(config.render, context);
    assert.ok(elements.get(`#${config.body}-table-body`).children[0].innerHTML.includes("<td>Unavailable</td>"));
  }
});

test("layout loader applies plain-text table labels and reports failures", async () => {
  const { context } = topic("success-equity");
  const summary = { textContent: "Original" }, caption = { textContent: "Original caption" };
  context.document.querySelector = (selector) => selector.includes('"success_outcomes"') ? { closest: (tag) => ({ querySelector: () => tag === "details" ? summary : caption }) } : null;
  const layout = { tables: { success_outcomes: { title: "<b>Outcomes</b>", caption: "Comparison & periods", measures: [] }, affordability_income: { title: "Other page" } } };
  context.fetch = async (url) => {
    assert.equal(url, "/api/v1/dashboard-layout");
    return { ok: true, headers: { get: () => null }, json: async () => layout };
  };
  await vm.runInContext("loadTableLayout()", context);
  assert.equal(summary.textContent, "<b>Outcomes</b>");
  assert.equal(caption.textContent, "Comparison & periods");
  context.fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(vm.runInContext("loadTableLayout()", context), /Layout request failed with 503/);
});

test("topic startup makes configuration failures visible and finishes loading", async () => {
  for (const page of ["diversity-access", "success-equity", "affordability-resources"]) {
    const { context, elements } = topic(page);
    let finished = false;
    context.window.dashboardLoading.finish = () => { finished = true; };
    context.fetch = async () => ({ ok: false, status: 503 });
    await vm.runInContext(page === "affordability-resources" ? "loadAffordabilityPage()" : "loadPage()", context);
    assert.equal(elements.get("#data-status").role, "alert");
    assert.ok(elements.get("#data-status").textContent.includes("could not be loaded"));
    assert.equal(finished, true);
  }
});

test("live layout polling refreshes only when layout changes and tolerates outages", async () => {
  const { context } = topic("success-equity");
  const timers = [];
  let reloads = 0, requests = 0;
  context.window.setTimeout = (callback, delay) => {
    assert.equal(delay, 5000);
    timers.push(callback);
  };
  context.window.location = { reload: () => reloads++ };
  const layout = { elements: [{ type: "metric", metric: "pell_share" }] };
  let nextLayout = layout;
  let failure = null;
  context.fetch = async (_url, options) => {
    requests++;
    assert.equal(options.cache, "no-store");
    if (failure) throw failure;
    return { ok: true, headers: { get: () => "true" }, json: async () => nextLayout };
  };
  await vm.runInContext("loadTableLayout()", context);
  assert.equal(timers.length, 1, "live response starts the watcher");
  await timers.shift()();
  assert.equal(reloads, 0, "unchanged layout must not reload");
  failure = new Error("offline");
  await timers.shift()();
  assert.equal(reloads, 0);
  context.document.hidden = true;
  const beforeHidden = requests;
  await timers.shift()();
  assert.equal(requests, beforeHidden, "background tabs should not poll");
  context.document.hidden = false;
  failure = null;
  nextLayout = { elements: [{ type: "metric", metric: "acceptance_rate" }] };
  await timers.shift()();
  assert.equal(reloads, 1);
  assert.equal(timers.length, 0, "changed layout reloads instead of scheduling more checks");
});
