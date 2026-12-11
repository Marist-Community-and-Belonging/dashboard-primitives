let tableLayout = {};

function tableText(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

async function loadTableLayout() {
  const response = await fetch("/api/v1/dashboard-layout", { cache: "no-store", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Layout request failed with ${response.status}`);
  const layout = await response.json();
  tableLayout = layout.tables || {};
  applyTableLabels(tableLayout);
  if (response.headers.get("X-Dashboard-Layout-Live") === "true") watchTableLayout(layout);
  return layout;
}

function applyTableLabels(tables) {
  Object.entries(tables).forEach(([name, config]) => {
    const body = document.querySelector(`[data-layout-table="${name}"]`);
    if (!body) return;
    if (config.title) body.closest("details").querySelector("summary").textContent = config.title;
    if (config.caption) body.closest("table").querySelector("caption").textContent = config.caption;
  });
}

function watchTableLayout(layout) {
  const current = JSON.stringify(layout);
  const check = async () => {
    try {
      if (!document.hidden) {
        const response = await fetch("/api/v1/dashboard-layout", { cache: "no-store", headers: { Accept: "application/json" } });
        if (response.ok && JSON.stringify(await response.json()) !== current) {
          window.location.reload();
          return;
        }
      }
    } catch (_) {
      // Keep the current dashboard during transient connection failures.
    }
    window.setTimeout(check, 5000);
  };
  window.setTimeout(check, 5000);
}

function tableItems(name, items, key) {
  const config = tableLayout[name];
  if (!config) return items;
  return config.measures.map((measure) => {
    const item = items.find((item) => item[key] === measure.metric);
    return { ...item, display_name: measure.title || item.display_name };
  });
}
