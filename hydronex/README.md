# HydroNex — Public River-Water Monitoring

HydroNex displays publicly accessible river-water observations published by CPCB RTWQMS. It shows station coverage, source values, measurement timestamps, retrieval freshness, and trends from snapshots recorded by this service. This is environmental river monitoring—not drinking-water certification, pipeline telemetry, SCADA, leak detection, or a HydroNex sensor network. No simulated values are used by the dashboard.

## Hackathon submission

HydroNex is a source-attributed public river-water monitoring dashboard. It presents CPCB observations, coverage gaps, measurement age, stored trends, and raw pH flags without treating the readings as a safety rating.

## Live demo

Deployed URL: **[Add the deployed URL here]**. No live deployment has been created for this submission.

## Dashboard screenshots

These are local captures of the dashboard backed by the CPCB public response. The trend view is honestly empty on a first run: the live feed returned one timestamp per station/parameter, and the chart requires two distinct stored measurements. The error image shows the UI when its API request fails; it contains no sample readings.

![CPCB source attribution and live dashboard](./dashboard-cpcb.png)

![Raw pH summary for ten stations in one covered territory](./dashboard-measurements.png)

![Trend chart first-run empty state](./dashboard-trend-empty.png)

![Dashboard API error state](./dashboard-error.png)

## Run locally

### With Docker Compose

From this directory:

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The API is at [http://localhost:8000](http://localhost:8000), with interactive docs at `/docs`. Compose defaults to a persistent local SQLite database. Set `DATABASE_URL` in the environment to use PostgreSQL instead.

### Without Docker

Start the backend in one terminal:

```powershell
cd backend
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload --port 8000
```

Then start the frontend from the project directory:

```powershell
npm ci
npm run dev
```

The Vite app defaults to `http://localhost:8000` for its API. Set `VITE_API_BASE_URL` in `.env` if the backend is elsewhere. SQLite is used locally and is not seeded with demo data.

On backend startup, HydroNex attempts to fetch and store one current CPCB snapshot. It then attempts another refresh every `PUBLIC_DATA_CACHE_SECONDS`, without waiting for a dashboard visit. If CPCB is unavailable, the attempt is logged and no observations are invented; the next scheduled attempt can build history when the source responds again.

## Dashboard and source limits

- The map plots only station coordinates supplied by CPCB. Territory options with no feed remain visible and show a no-data explanation.
- Territory names come from the backend's single canonical Indian states and union territories list. Covered territories are listed first; the rest remain visible as “no feed”.
- pH, dissolved oxygen, and turbidity summaries are raw published values, not a safety score.
- A raw pH flag calls out the latest source value outside 6.5–8.5. It is not a safety rating.
- The trend chart reads stored observations. Each successful `GET /public-monitoring` snapshot is recorded; duplicate `(station, parameter, observation timestamp)` values are ignored. It will show an empty state until two distinct source timestamps exist.
- Measurement age and source retrieval time are separate. A stale label is retained when the measurement exceeds `PUBLIC_DATA_STALE_AFTER_SECONDS`; source update cadence is not guaranteed.
- The Contact form records inquiries in the backend database. It does not send email.

## Data source and limits

Source: [Central Pollution Control Board (CPCB) Real-Time Water Quality Monitoring System (RTWQMS)](https://rtwqms.cpcb.gov.in/). HydroNex currently reads publicly accessible CPCB JSON endpoints. These endpoints are **not an officially documented API**; their availability, schema, cadence, and stability are not guaranteed. Check CPCB's applicable reuse terms before commercial use. Public visibility is not itself a license.

The map uses standard [OpenStreetMap](https://www.openstreetmap.org/) tiles. Attribution to [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) is visible on the map. Tile availability and use are subject to the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

## Quality checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Backend tests:

```powershell
cd backend
py -m pytest
```

## Deploy checklist

Configure these environment variables in the corresponding host:

| Variable | Where | Notes |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Frontend build | Public backend base URL, without a trailing slash. |
| `DATABASE_URL` | Backend | PostgreSQL URL using `postgresql+psycopg://`; the retained initial migration requires PostGIS. |
| `FRONTEND_ORIGINS` | Backend | Comma-separated exact browser origins, e.g. `https://hydronex.vercel.app`. |
| `PUBLIC_DATA_CACHE_SECONDS` | Backend | Positive cache duration in seconds (default `300`). |
| `PUBLIC_DATA_STALE_AFTER_SECONDS` | Backend | Positive age threshold in seconds (default `3600`). |
| `PUBLIC_MONITORING_MAX_OBSERVATIONS` | Backend | Positive limit for returned observations (default `2000`). |

`PUBLIC_DATA_STALE_AFTER_SECONDS` controls the measurement-age label. It is not a request timeout or a promise that CPCB publishes on that schedule.

### Example: Vercel frontend + Render backend

1. Provision a managed PostgreSQL database on a provider that supports PostGIS and copy its private connection URL. Do not expose database credentials in frontend settings.
2. Create a Render Docker web service from the repository. Set its root directory to `hydronex/backend` and use the included `Dockerfile`. The container runs Alembic migrations before starting FastAPI.
3. Set the backend variables above. Use the database URL with the `postgresql+psycopg://` scheme; set `FRONTEND_ORIGINS` to the final Vercel origin. Set the cache, stale threshold, and observation limit to positive integer values.
4. Create a Vercel project with root directory `hydronex`, build command `npm run build`, and output directory `dist`. The included `vercel.json` rewrites SPA routes to `index.html`. Set `VITE_API_BASE_URL` to the HTTPS Render service URL, then redeploy so Vite embeds it in the frontend bundle.
5. After both services are deployed, call the backend `/health`, `/public-monitoring`, and `/public-monitoring/history` endpoints; confirm the browser dashboard loads and that the browser origin is allowed by `FRONTEND_ORIGINS`.
6. Review CPCB reuse terms before public or commercial reuse. Free-tier limits and availability change; check current host plans. No deployment or account creation is performed by this project.

## Attribution

CPCB RTWQMS is the source of the river-water observations. Map tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). HydroNex is not an official CPCB product.

For API configuration and endpoint details, see [backend/README.md](./backend/README.md).
