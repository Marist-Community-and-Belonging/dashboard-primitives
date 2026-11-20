const formatters = {
  percent: new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, style: "percent" }),
  students: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  usd: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, style: "currency", currency: "USD" }),
};

const dashboardState = { request: 0, history: [], layout: { elements: [] } };
dataTooltip();

function formatValue(value, unit) {
  if (!Number.isFinite(value)) return "Unavailable";
  return unit === "percent" ? formatters.percent.format(value / 100) : formatters[unit].format(value);
}

function formatRange(summary, unit) {
  if (!Number.isFinite(summary.q1) || !Number.isFinite(summary.q3)) return "Unavailable";
  return `${formatValue(summary.q1, unit)}–${formatValue(summary.q3, unit)}`;
}

function titleCase(value) {
  return value.replace(/^./, (letter) => letter.toUpperCase());
}

function overviewElements(type, dataset) {
  return dashboardState.layout.elements.filter((element) => element.type === type).map((element) => {
    const metric = dataset.metrics.find((metric) => metric.metric_id === element.metric);
    return { ...metric, display_name: element.title || metric.display_name, description: element.description || metric.description };
  });
}

function applyOverviewSections() {
  const headings = { snapshot: "snapshot-heading", measures: "headline-heading", trends: "overview-trends-heading" };
  Object.entries(dashboardState.layout.sections || {}).forEach(([id, config]) => {
    const title = document.getElementById(headings[id]);
    const section = title.closest("section");
    if (config.title) title.textContent = config.title;
    if (config.description) document.getElementById(`${headings[id]}-description`).textContent = config.description;
    const button = section.querySelector(".collapse-toggle");
    if (button) {
      const expanded = button.getAttribute("aria-expanded") === "true";
      const label = expanded ? section.dataset.collapseClose || "Collapse section" : section.dataset.collapseOpen || "Expand section";
      button.setAttribute("aria-label", `${label}: ${title.textContent}`);
    }
  });
}

function snapshotCard({ title, description, values, note, href, link_label }) {
  const article = document.createElement("article");
  article.className = "overview-summary";
  article.innerHTML = `<header><p></p><h3></h3></header><dl>${values.map(({ label, value }) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl><p class="overview-summary-note">${note}</p><a href="${href}"></a>`;
  article.querySelector("header p").textContent = description;
  article.querySelector("h3").textContent = title;
  article.querySelector("a").textContent = link_label;
  return article;
}

function renderDashboardSnapshot(dataset, related) {
  const snapshot = document.querySelector("#overview-snapshot");
  const metric = (id) => dataset.metrics.find((candidate) => candidate.metric_id === id);
  const enrollment = metric("undergraduate_enrollment");
  const acceptance = metric("acceptance_rate");
  const retention = metric("retention_rate");
  const graduation = metric("six_year_graduation_rate");
  const pell = metric("pell_share");
  const netPrice = metric("average_net_price");
  const maristComposition = related.diversity?.groups.find((group) => group.group === "marist");
  const underrepresentedShare = maristComposition
    ? ["black", "hispanic", "american_indian", "pacific_islander", "multiracial"].reduce((total, category) => total + (maristComposition.reported_shares[category] || 0), 0)
    : null;
  const pellGraduation = related.success?.outcomes.find((outcome) => outcome.metric_id === "pell_six_year_graduation");
  const lowestIncome = related.affordability?.income_bands[0];
  const campusAvailable = Number.isFinite(related.campus?.event_count);
  const year = encodeURIComponent(dataset.release.collection_year);
  const summaries = {
    enrollment: {
      values: [{ label: "Undergraduates", value: formatValue(enrollment.value, enrollment.unit) }, { label: "Acceptance rate", value: formatValue(acceptance.value, acceptance.unit) }],
      note: `${enrollment.data_year}. Enrollment and admissions are reported directly to IPEDS.`,
      href: "#overview-trends-section",
    },
    diversity: {
      values: [{ label: "Pell recipients", value: formatValue(pell.value, pell.unit) }, { label: "Underrepresented minority", value: Number.isFinite(underrepresentedShare) ? formatValue(underrepresentedShare, "percent") : "Unavailable" }],
      note: maristComposition ? `${related.diversity.data_year}. Underrepresented minority combines Black, Hispanic or Latino, American Indian or Alaska Native, Native Hawaiian or Pacific Islander, and multiracial IPEDS categories.` : "Composition data unavailable for this collection.",
      href: `/diversity-access?year=${year}`,
    },
    success: {
      values: [{ label: "First-year retention", value: formatValue(retention.value, retention.unit) }, { label: "Six-year graduation", value: formatValue(graduation.value, graduation.unit) }, { label: "Pell-recipient graduation", value: pellGraduation ? formatValue(pellGraduation.value, "percent") : "Unavailable" }],
      note: `${graduation.cohort_year}. Graduation rates follow the entering cohort; subgroup rates are descriptive.`,
      href: `/success-equity?year=${year}`,
    },
    affordability: {
      values: [{ label: "Average net price", value: formatValue(netPrice.value, netPrice.unit) }, { label: lowestIncome?.display_name || "Lowest income band", value: lowestIncome ? formatValue(lowestIncome.marist, "usd") : "Unavailable" }],
      note: `${netPrice.data_year}. Income-band values cover students receiving federal student aid (Title IV).`,
      href: `/affordability-resources?year=${year}`,
    },
    campus: {
      values: [{ label: "Listed events", value: campusAvailable ? formatters.students.format(related.campus.event_count) : "Unavailable" }, { label: "Active dates", value: campusAvailable ? formatters.students.format(related.campus.days.length) : "Unavailable" }],
      note: campusAvailable ? "Current public CampusGroups feed. Event data are separate from IPEDS and may change throughout the day." : "Current event feed unavailable. Missing events are not shown as zero.",
      href: "/campus-involvement",
    },
  };
  snapshot.replaceChildren(...dashboardState.layout.elements.filter((element) => element.type === "summary")
    .map((element) => snapshotCard({ ...summaries[element.source], ...element })));
}

function tableText(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function applyOverviewTables() {
  Object.entries(dashboardState.layout.tables || {}).forEach(([name, config]) => {
    if (config.title) document.querySelector(`#overview-${name}-summary`).textContent = config.title;
    if (config.caption) document.querySelector(`#overview-${name}-caption`).textContent = config.caption;
  });
}

function renderMaristValues(dataset, related) {
  const rows = [];
  const add = (source, metric, area, name, value, unit, period) => rows.push({ source, metric, area, name, value, unit, period });
  const enrollment = dataset.metrics.find((metric) => metric.metric_id === "undergraduate_enrollment");
  const addOverview = (area, metric) => add("overview", metric.metric_id, area, metric.display_name, metric.value, metric.unit, metric.data_year);
  dataset.metrics.filter((metric) => ["undergraduate_enrollment", "acceptance_rate"].includes(metric.metric_id))
    .forEach((metric) => addOverview("Enrollment and admissions", metric));
  const composition = related.diversity?.groups.find((group) => group.group === "marist");
  add("composition", "women_share", "Student composition", "Women", composition?.women_share, "percent", enrollment.data_year);
  add("composition", "men_share", "Student composition", "Men", composition?.men_share, "percent", enrollment.data_year);
  if (related.diversity) {
    related.diversity.categories.forEach((category) => add("race", category.category_id, "Race and ethnicity", category.display_name, composition?.normalized_shares[category.category_id], "percent", related.diversity.data_year));
  } else {
    add("race", "", "Race and ethnicity", "Undergraduate composition", null, "percent", enrollment.data_year);
  }
  if (related.success) {
    related.success.outcomes.forEach((outcome) => add("outcomes", outcome.metric_id, "Student outcomes", outcome.display_name, outcome.value, "percent", outcome.cohort_year || outcome.data_year));
  } else {
    add("outcomes", "", "Student outcomes", "Outcome data", null, "percent", null);
  }
  dataset.metrics.filter((metric) => ["average_net_price", "pell_share"].includes(metric.metric_id))
    .forEach((metric) => addOverview("Affordability and access", metric));
  const addIncome = (band) => add("income", band?.band_id, "Affordability and access", `Net price, income ${band?.display_name || "Lowest income band"}`, band?.marist, "usd", related.affordability?.headlines[0]?.data_year);
  addIncome(related.affordability?.income_bands[0]);
  const defaultRows = rows.slice();
  dataset.metrics.filter((metric) => !rows.some((row) => row.source === "overview" && row.metric === metric.metric_id))
    .forEach((metric) => addOverview("Student outcomes", metric));
  related.affordability?.income_bands.slice(1).forEach(addIncome);
  const configured = dashboardState.layout.tables?.values;
  const displayed = configured ? configured.measures.map((measure) => {
    const row = rows.find((row) => row.source === measure.source && row.metric === measure.metric);
    const sourceRow = rows.find((row) => row.source === measure.source);
    return { ...row, area: measure.area || row?.area || sourceRow?.area, name: measure.title || row?.name || measure.metric };
  }) : defaultRows;
  document.querySelector("#overview-values-body").innerHTML = displayed.map((row) => `<tr><td>${tableText(row.area)}</td><th scope="row">${tableText(row.name)}</th><td>${tableText(formatValue(row.value, row.unit))}</td><td>${tableText(row.period || "Unavailable")}</td></tr>`).join("");
}

function renderOverviewTrends() {
  const container = document.querySelector("#overview-trends");
  if (!dashboardState.history.length) return;
  container.replaceChildren();
  overviewElements("trend", dashboardState.history.at(-1)).forEach((config) => {
    const metrics = dashboardState.history.map((dataset) => dataset.metrics.find((metric) => metric.metric_id === config.metric_id));
    if (metrics.some((metric) => !metric)) return;
    renderTrendChart(container, {
      title: config.display_name,
      description: config.description,
      unit: metrics[0].unit,
      points: dashboardState.history.map((dataset, index) => ({
        year: dataset.release.collection_year,
        marist: metrics[index].value,
        peer: metrics[index].peer.median,
        aspirant: metrics[index].aspirant.median,
      })),
    });
  });
  const latestMetrics = dashboardState.history.at(-1).metrics;
  const configured = dashboardState.layout.tables?.history;
  const metrics = configured ? configured.measures.map((measure) => ({
    ...latestMetrics.find((metric) => metric.metric_id === measure.metric),
    display_name: measure.title || latestMetrics.find((metric) => metric.metric_id === measure.metric).display_name,
  })) : latestMetrics;
  document.querySelector("#overview-history-head").innerHTML = `<tr><th scope="col">Collection</th>${metrics.map((metric) => `<th scope="col">${tableText(metric.display_name)}</th>`).join("")}</tr>`;
  document.querySelector("#overview-history-body").innerHTML = dashboardState.history.map((dataset) => `<tr><th scope="row">${tableText(dataset.release.collection_year)}</th>${metrics.map(({ metric_id }) => {
    const metric = dataset.metrics.find((item) => item.metric_id === metric_id);
    return `<td>${tableText(formatValue(metric?.value, metric?.unit))}</td>`;
  }).join("")}</tr>`).join("");
}

function metricCard(metric) {
  const article = document.createElement("article");
  article.className = "metric";
  if (!Number.isFinite(metric.value)) article.classList.add("metric-unavailable");
  article.innerHTML = `
    <header class="metric-header">
      <div><h3></h3><p class="metric-interpretation"></p></div>
    </header>
    <div class="metric-result">
      <p class="metric-value">${formatValue(metric.value, metric.unit)}</p>
      <p class="metric-year">${metric.data_year}${metric.cohort_year ? `<br>${metric.cohort_year}` : ""}</p>
    </div>
    <div class="bullet-chart"></div>
    <dl class="comparison-values">
      <div><dt>Peer median · ${metric.peer.count} institutions</dt><dd>${formatValue(metric.peer.median, metric.unit)}</dd></div>
      <div><dt>Peer mean</dt><dd>${formatValue(metric.peer.mean, metric.unit)}</dd></div>
      <div><dt>Aspirant median · ${metric.aspirant.count} institutions</dt><dd>${formatValue(metric.aspirant.median, metric.unit)}</dd></div>
      <div><dt>Aspirant mean</dt><dd>${formatValue(metric.aspirant.mean, metric.unit)}</dd></div>
    </dl>
    <details class="metric-details"><summary>Definition and source</summary><p>${metric.interpretation} Status: ${Number.isFinite(metric.value) ? "reported" : titleCase(metric.status_flag || "unavailable")}. Source: ${metric.source_component}, variable ${metric.source_variable}.</p></details>`;
  article.querySelector("h3").textContent = metric.display_name;
  article.querySelector(".metric-interpretation").textContent = metric.description;
  return article;
}

function renderBullet(container, metric) {
  const values = metric.institutions.map((institution) => institution.value).filter(Number.isFinite);
  if (values.length === 0) {
    container.classList.add("chart-unavailable");
    container.textContent = "Chart unavailable for this collection year.";
    return;
  }

  const domain = metric.unit === "percent" ? [0, 100] : d3.extent(values);
  if (domain[0] === domain[1]) domain[1] = domain[0] + 1;
  const width = 560;
  const height = 108;
  const scale = d3.scaleLinear().domain(domain).nice().range([8, width - 8]);
  const svg = d3.select(container)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "group")
    .attr("aria-label", `${metric.display_name} comparison chart`);

  svg.append("line").attr("x1", 8).attr("x2", width - 8).attr("y1", 44).attr("y2", 44).attr("stroke", "#d8dade");
  svg.append("text").attr("class", "bullet-scale-label").attr("x", 8).attr("y", 102).text(formatValue(domain[0], metric.unit));
  svg.append("text").attr("class", "bullet-scale-label").attr("x", width - 8).attr("y", 102).attr("text-anchor", "end").text(formatValue(domain[1], metric.unit));
  function interactiveMark(selection, label) {
    selection
      .attr("class", "chart-mark")
      .attr("tabindex", 0)
      .attr("role", "img")
      .attr("aria-label", label)
      .on("pointerenter", function (event) {
        svg.selectAll(".chart-mark").classed("is-active", false);
        d3.select(this).classed("is-active", true);
        showDataTooltip(label, event.clientX, event.clientY);
      })
      .on("pointermove", function (event) {
        positionDataTooltip(event.clientX, event.clientY);
      })
      .on("pointerleave", function () {
        if (document.activeElement === this) return;
        d3.select(this).classed("is-active", false);
        hideDataTooltip();
      })
      .on("focus", function () {
        svg.selectAll(".chart-mark").classed("is-active", false);
        d3.select(this).classed("is-active", true);
        showDataTooltipForElement(this, label);
      })
      .on("blur", function () {
        d3.select(this).classed("is-active", false);
        hideDataTooltip();
      });
  }

  if (Number.isFinite(metric.peer.q1) && Number.isFinite(metric.peer.q3)) {
    const peerLabel = `Peer middle 50%: ${formatRange(metric.peer, metric.unit)}; peer median ${formatValue(metric.peer.median, metric.unit)}; peer mean ${formatValue(metric.peer.mean, metric.unit)}.`;
    const peer = svg.append("g");
    peer.append("rect").attr("x", scale(metric.peer.q1)).attr("y", 12).attr("width", Math.max(3, scale(metric.peer.q3) - scale(metric.peer.q1))).attr("height", 10).attr("fill", "#858890");
    peer.append("line").attr("x1", scale(metric.peer.median)).attr("x2", scale(metric.peer.median)).attr("y1", 8).attr("y2", 26).attr("stroke", "#52555d").attr("stroke-width", 2);
    peer.append("line").attr("x1", scale(metric.peer.mean)).attr("x2", scale(metric.peer.mean)).attr("y1", 11).attr("y2", 23).attr("stroke", "#52555d").attr("stroke-width", 2).attr("stroke-dasharray", "3 2");
    interactiveMark(peer, peerLabel);
  }

  if (Number.isFinite(metric.value)) {
    const maristLabel = `Marist: ${formatValue(metric.value, metric.unit)}.`;
    const marist = svg.append("g");
    marist.append("circle").attr("cx", scale(metric.value)).attr("cy", 44).attr("r", 6).attr("fill", "#c91235").attr("stroke", "white").attr("stroke-width", 2);
    interactiveMark(marist, maristLabel);
  }

  if (Number.isFinite(metric.aspirant.q1) && Number.isFinite(metric.aspirant.q3)) {
    const aspirantLabel = `Aspirant middle 50%: ${formatRange(metric.aspirant, metric.unit)}; aspirant median ${formatValue(metric.aspirant.median, metric.unit)}; aspirant mean ${formatValue(metric.aspirant.mean, metric.unit)}.`;
    const aspirant = svg.append("g");
    aspirant.append("rect").attr("x", scale(metric.aspirant.q1)).attr("y", 66).attr("width", Math.max(3, scale(metric.aspirant.q3) - scale(metric.aspirant.q1))).attr("height", 10).attr("fill", "#dbe9ff").attr("stroke", "#3c8cff");
    aspirant.append("line").attr("x1", scale(metric.aspirant.median)).attr("x2", scale(metric.aspirant.median)).attr("y1", 62).attr("y2", 80).attr("stroke", "#236bc8").attr("stroke-width", 2);
    aspirant.append("line").attr("x1", scale(metric.aspirant.mean)).attr("x2", scale(metric.aspirant.mean)).attr("y1", 65).attr("y2", 77).attr("stroke", "#236bc8").attr("stroke-width", 2).attr("stroke-dasharray", "3 2");
    interactiveMark(aspirant, aspirantLabel);
  }
}

function renderDataset(dataset, related) {
  document.querySelector("#collection-year").textContent = dataset.release.collection_year;
  document.querySelector("#institution-count").textContent = dataset.institution_count;
  document.querySelector("#release-type").textContent = titleCase(dataset.release.release_type);
  document.querySelector("#active-release").textContent = titleCase(dataset.release.release_type);
  document.querySelector("#active-filter").textContent = `Showing ${dataset.release.collection_year} ${dataset.release.release_type} data`;
  document.querySelector("#data-status").innerHTML = `<strong>Verified final IPEDS data.</strong> Retrieved ${dataset.release.retrieved_at}.`;
  document.querySelector("#data-provenance").textContent = `${dataset.release.source}. Retrieved ${dataset.release.retrieved_at}. Peer summaries use ${dataset.metrics[0].peer.count} institutions; aspirant summaries use ${dataset.metrics[0].aspirant.count}. Marist is excluded from both groups. The median is the middle institution after sorting. The mean is the arithmetic average and is more sensitive to skew and extreme values, so the median remains the default.`;
  renderDashboardSnapshot(dataset, related);
  renderMaristValues(dataset, related);

  const grid = document.querySelector("#metric-grid");
  grid.replaceChildren();
  overviewElements("metric", dataset).forEach((metric) => {
    const card = metricCard(metric);
    grid.append(card);
    renderBullet(card.querySelector(".bullet-chart"), metric);
  });

  const query = new URLSearchParams({ year: dataset.release.collection_year });
  document.querySelector("#export-csv").href = `/api/v1/export.csv?${query}`;
  document.querySelector("#report-pdf").href = `/api/v1/report.pdf?${query}`;
  prepareScrollReveals(grid);
  renderOverviewTrends();
}

async function loadYear(year) {
  const status = document.querySelector("#data-status");
  status.setAttribute("role", "status");
  const request = ++dashboardState.request;
  status.textContent = `Loading ${year} IPEDS comparison data…`;
  try {
    const query = new URLSearchParams({ year });
    const response = await fetch(`/api/v1/overview?${query}`, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Request failed with ${response.status}`);
    const dataset = await response.json();
    const optionalDataset = async (endpoint) => {
      try {
        const optionalResponse = await fetch(`${endpoint}?${query}`, { headers: { Accept: "application/json" } });
        return optionalResponse.ok ? optionalResponse.json() : null;
      } catch (_) {
        return null;
      }
    };
    const [diversity, success, affordability, campus] = await Promise.all([
      optionalDataset("/api/v1/diversity-access"),
      optionalDataset("/api/v1/success-equity"),
      optionalDataset("/api/v1/affordability-resources"),
      optionalDataset("/api/v1/campus-involvement/events"),
    ]);
    if (request !== dashboardState.request) return null;
    renderDataset(dataset, { diversity, success, affordability, campus });
    return dataset;
  } catch (error) {
    if (request !== dashboardState.request) return;
    status.textContent = "The comparison dataset is temporarily unavailable. Please try again later.";
    status.setAttribute("role", "alert");
    console.error(error);
    throw error;
  }
}

async function loadDashboard() {
  const status = document.querySelector("#data-status");
  try {
    const layoutResponse = await fetch("/api/v1/dashboard-layout", { headers: { Accept: "application/json" } });
    if (!layoutResponse.ok) throw new Error(`Layout request failed with ${layoutResponse.status}`);
    dashboardState.layout = await layoutResponse.json();
    applyOverviewSections();
    applyOverviewTables();
    const catalog = await setupCollectionYearSelector(loadYear);
    const selectedDataset = await loadYear(catalog.selectedYear);
    dashboardState.history = await fetchDatasetHistory("/api/v1/overview", catalog.releases, selectedDataset);
    renderOverviewTrends();
  } catch (error) {
    status.textContent = "The dashboard could not be loaded. Please try again later.";
    status.setAttribute("role", "alert");
    console.error(error);
  } finally {
    window.dashboardLoading?.finish();
  }
}

loadDashboard();
