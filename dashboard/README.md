# Dashboard service

The Marist IPEDS Benchmark Dashboard is a Go service using Flare to serve a static D3 interface and versioned data endpoints. All browser assets and five final IPEDS collections are embedded in the compiled binary.

The reusable design, chart, interaction, data, accessibility, and LLM implementation specification is documented in [`../docs/dashboard-design-system.md`](../docs/dashboard-design-system.md).

Requires Go 1.25.5 or later. Flare uses fasthttp directly; embedded assets use
Flare’s `StaticFS`. Routes use strict trailing slashes, so API clients should use the
exact endpoint paths listed below.

## Run locally

```sh
go run .
```

Open `http://localhost:8080/`. Set `DASHBOARD_ADDR` to change the listening address.
PDF export also requires [`typst`](https://typst.app/) on `PATH`; its first run
downloads the report template's Typst package dependency.
Request logs use Go's `log/slog` package and include a compact timestamp,
method, path, status, and duration. Interactive terminals color each line by
level; redirected logs remain plain. Set `DASHBOARD_LOG_LEVEL` to `debug`,
`info`, `warn`, or `error`.

## Verify

```sh
node --test *_test.cjs
go test -race -cover ./...
go vet ./...
go build -o bin/dashboard .
```

Frontend tests require Node.js 22 or later and use only built-in modules.
From the repository root, `make test` runs frontend and race-enabled Go tests. Pull requests and dashboard changes run tests, vet, and a build in
GitHub Actions.

## Configure dashboard elements

Edit [`web/dashboard.yaml`](web/dashboard.yaml) to choose the overview's
comparison cards, trend charts, topic summaries, and tables, plus the topic-page
tables described below. No JavaScript changes are needed. For example:

```yaml
sections:
  snapshot:
    title: Marist at a glance
    description: Explore the topics below.
tables:
  values:
    title: View selected Marist values
    caption: Selected-year access and cost measures
    measures:
      - source: overview
        metric: pell_share
        title: Pell recipients
        area: Access
      - source: income
        metric: income_over_110
        title: Net price for families earning over $110,000
  history:
    title: View access over time
    caption: Pell recipient share across final collections
    measures:
      - source: overview
        metric: pell_share
        title: Pell recipients
elements:
  - type: summary
    source: diversity
    title: Diversity and access
    description: Who enrolls at Marist?
    link_label: Explore diversity and access
  - type: metric
    metric: pell_share
    title: Pell recipients
  - type: trend
    metric: retention_rate
    title: Retention over time
    description: Share of first-year students returning the next fall.
```

`metric` creates a comparison card in the measures section; `trend` creates a
chart in the trends section. Entries appear in file order within each section.
Add or remove entries to show or hide elements. The same measure can appear once
as each type. `title` and `description` are optional plain text; omitted labels
come from the selected dataset.

`summary` creates a topic card in the snapshot section. Choose a `source`:
`enrollment`, `diversity`, `success`, `affordability`, or `campus`. Supply a
`title`, `description` (the question above the title), and `link_label`. Reorder
or remove summary entries to change the snapshot. Each source can appear once.
Values, reporting periods, source notes, and destinations stay tied to that
source. Topic links preserve the selected year; campus events show the current
feed. Missing related data remains unavailable.

The optional `sections` map accepts `snapshot`, `measures`, and `trends`, each
with optional `title` and `description` text. Omitted section labels retain the
page defaults. These settings change labels, not section order or visibility;
removing elements leaves their containing section and tables in place.
All configured labels render as plain text, including HTML-like text.

`tables.values.measures` selects and orders the selected-year table's rows.
`tables.history.measures` selects and orders the historical table's measure
columns; collection years remain rows. Both tables accept optional `title`
(the disclosure label) and `caption` (the accessible table description).
Each measure requires `source` and `metric`, with an optional plain-text `title`
to replace the measure label. Values-table measures also accept an optional
`area` label. Units, numeric values, and reporting periods come from the datasets
and cannot be overridden. The two tables are independent of the visible cards
and charts, and do not change exports.

The values table supports these sources and metric IDs:

| Source | Metric IDs |
| --- | --- |
| `overview` | The six overview metric IDs listed below |
| `composition` | `women_share`, `men_share` |
| `race` | `white`, `black`, `hispanic`, `asian`, `pacific_islander`, `american_indian`, `multiracial`, `unknown`, `nonresident` |
| `outcomes` | `retention`, `four_year_graduation`, `six_year_graduation`, `pell_six_year_graduation` |
| `income` | `income_0_30`, `income_30_48`, `income_48_75`, `income_75_110`, `income_over_110` |

The history table supports only `overview`. Each source/metric pair may appear
once per table. Keep at least one measure in each configured table; remove a
table's entire configuration to retain its original default contents. Removing
one measure hides only that row or column. A metric ID must exist in every
embedded collection. Race and ethnicity values remain normalized shares;
outcomes retain their own cohort or data year. Missing related datasets produce
unavailable rows rather than dropping configured measures or showing zero. Add
a `title` when a friendly label is needed even while its source is unavailable;
otherwise the metric ID is used if the dataset's label cannot be loaded.

### Topic-page tables

Add any of these entries under the same `tables` map. Each accepts optional
`title` (disclosure label) and `caption`, plus a nonempty `measures` list. Every
measure has `source`, `metric`, and an optional plain-text `title`. Entries follow
YAML order. Omitting a table's configuration retains its original table.

| Table key | Required source | What the measures select |
| --- | --- | --- |
| `diversity_composition` | `race` | Race/ethnicity columns, using the IDs above |
| `diversity_institutions` | `institutions` | Columns: `group`, `diversity_index`, `graduation_rate`, `enrollment` |
| `success_outcomes` | `outcomes` | Outcome rows, using the IDs above |
| `success_equity` | `subgroups` | Subgroup rows, using the IDs below |
| `affordability_income` | `income` | Income-band rows, using the IDs above |

For example, show Pell and women's graduation outcomes in that order:

```yaml
tables:
  success_equity:
    title: View selected graduation outcomes
    caption: Pell recipients and women compared with institutional groups
    measures:
      - source: subgroups
        metric: pell
        title: Pell Grant recipients
      - source: subgroups
        metric: women
```

Supported subgroup IDs are `men`, `women`, `american_indian`, `asian`,
`pacific_islander`, `black`, `hispanic`, `white`, `multiracial`, `unknown`,
`nonresident`, `pell`, `subsidized_loan`, and `neither`.

Topic tables cannot use `area`. Comparison-group rows and institution names
remain fixed row headings on diversity tables; comparison statistics and cohort
columns remain fixed on outcome tables. The institution table retains the
institutions represented in the scatterplot. Composition tables use reported
shares, and hiding a category does not renormalize the remaining percentages.
Selections do not change charts, definitions, reporting periods, or exports.
Unknown or duplicate measures and measures absent from any collection fail
startup validation. Missing numeric values stay unavailable, never zero.

Available metric IDs:

- `undergraduate_enrollment`
- `acceptance_rate`
- `retention_rate`
- `six_year_graduation_rate`
- `average_net_price`
- `pell_share`

Keep at least one element. The service validates the file at startup and reports
the element number for unknown types, duplicate entries, and metric IDs missing
from any collection. Unknown fields and invalid YAML also prevent startup.
The validated layout is available at `GET /api/v1/dashboard-layout`.

By default, the YAML is embedded with the other web files; edits require
restarting `go run .`, or rebuilding and redeploying the binary. For live YAML
editing, run from the `dashboard` directory:

```sh
DASHBOARD_LAYOUT_FILE=web/dashboard.yaml go run .
```

`DASHBOARD_LAYOUT_FILE` can also point to an absolute path alongside a deployed
binary. The external file must exist and validate at startup. The server checks
it on every layout request. Open dashboard pages check every five seconds while
visible and refresh the whole page when the validated layout changes. The
selected year stays in the URL, and saved section expansion states are retained.
Topic pages use the same live file. Campus Involvement does not use this layout.

Invalid, incomplete, or temporarily missing files leave the last valid layout
active and produce a server warning with the validation error. Save a corrected
file to resume updates. Background tabs check after becoming visible; connection
failures leave the current page in place. Disable live editing by unsetting
`DASHBOARD_LAYOUT_FILE` and restarting. Live reload covers YAML only; JavaScript,
HTML, CSS, and dataset changes still require a restart or rebuild.

Configuration covers the overview's comparison cards, trend charts, topic
summaries, overview and topic-page tables,
and the three overview section labels. Topic-page charts and CSV/PDF exports
retain their existing content. Adding a new data source or chart type still
requires developer work.

For public deployment, terminate HTTPS at a reverse proxy or CDN and enable
gzip or Brotli there. Embedded static assets carry one-hour cache headers.

## Backend layout

- `application.go` loads configuration, pages, and datasets at startup.
- `layout.go` validates YAML; `layout_reload.go` serves the last valid layout
  and reloads the optional external file.
- `pages.go` is the static page registry. Add a route and embedded HTML file
  there to expose another dashboard page.
- `resources.go` owns the reusable year-versioned JSON/CSV collection loader.
- `api.go` registers the versioned HTTP API.
- `middleware.go` owns request logging, recovery, and related HTTP
  behavior.
- `server.go` assembles the router; `main.go` owns process startup and graceful
  shutdown.

Dataset routes use one generic loader, selector, and response implementation.
Adding another dataset requires its schema/export function, one loader
definition in `application.go`, and one route registration in `api.go`.

## Refresh a final IPEDS collection

From the repository root, run:

```sh
python3 scripts/ipeds/refresh.py --year 2024
```

Use the collection start year. The command checks the official NCES Access release page and stops if that collection is not marked final. Once final, it downloads the required official Complete Data File archives, verifies and records checksums, normalizes older raw tables when a derived file is unavailable, updates the release manifest, and regenerates all four public datasets. Rebuild the Go binary afterward so the new collection is embedded.

## Endpoints

- `GET /api/v1/health`
- `GET /api/v1/dashboard-layout`
- `GET /api/v1/overview/releases`
- `GET /api/v1/overview`
- `GET /api/v1/export.csv`
- `GET /api/v1/report.pdf`
- `GET /api/v1/diversity-access`
- `GET /api/v1/diversity-access/export.csv`
- `GET /api/v1/success-equity`
- `GET /api/v1/success-equity/export.csv`
- `GET /api/v1/affordability-resources`
- `GET /api/v1/affordability-resources/export.csv`

Pass a validated collection year to any data or export endpoint with the `year` query parameter. The no-parameter form serves the latest embedded final collection.

The browser changes years in place through these APIs, updates the URL without a page reload, and preserves the selected year across section navigation. Newly rendered cards and charts animate once as they first enter the viewport. Reduced-motion preferences disable the presentation timing.

Overview includes Marist’s selected-year profile values, enrollment and admissions trends, and a historical table of all six headline measures. Detailed composition, outcome, and affordability charts remain on their topic pages. Legacy `/marist-profile` links redirect to Overview and preserve the selected collection.

The public datasets under `web/data/` are generated by the scripts under `../scripts/ipeds/`, including `build_success_equity.py` and `build_affordability_resources.py`. Do not edit them by hand.

Metric definitions and `favorable_direction` rules live in `../data/config/`. The browser adds a small positive tag only when Marist is objectively above the peer median for a higher-is-favorable measure or below it for a lower-is-favorable measure. The tag states the exact difference. Results that do not meet the configured comparison remain visible without a tag.
