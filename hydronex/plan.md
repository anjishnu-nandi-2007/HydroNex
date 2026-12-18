# HydroNex product status

## Current product

HydroNex is a source-attributed dashboard for public CPCB RTWQMS river-water observations. The React/Vite frontend displays the latest source values, verified station coordinates, territory coverage, measurement freshness, raw parameter summaries, stored measurement trends, and raw pH flags. The FastAPI backend serves public observations, the canonical territory list, observation history, and contact inquiries.

The product does not represent river observations as drinking-water certification, pipeline or SCADA telemetry, leak detection, or a HydroNex sensor network. It does not generate simulated data or safety scores.

## History collection

At application startup, the backend attempts one CPCB snapshot and stores actual observations. It then runs a background refresh every `PUBLIC_DATA_CACHE_SECONDS`; successful snapshots are deduplicated by station, parameter, and source measurement time. The trend chart remains empty until at least two distinct source timestamps exist.

If CPCB is unavailable, the refresh failure is logged and no substitute values are created. The dashboard continues to show source retrieval time, measurement age, freshness, and any source error.

## Active API

- `GET /health`
- `GET /public-monitoring`
- `GET /public-monitoring/territories`
- `GET /public-monitoring/history`
- `POST /inquiries`

The previous prototype routes for pipeline, station, quality, ingestion, leakage-event, incident, and dashboard-summary data have been removed. Keep legacy database migrations and table mappings for deployments that may already have applied them, but do not use those tables in the active application.

## Source and coverage constraints

- CPCB RTWQMS is the source of river-water observations. Its publicly accessible JSON endpoints are not an officially documented API, and reuse terms must be checked before commercial use.
- Coverage is limited to territories represented in the feed. Territories without source stations remain selectable and are labeled “no feed”.
- pH, dissolved oxygen, turbidity, and pH range flags are raw source values, not safety ratings.
- OpenStreetMap tile attribution remains visible on the map.
- Contact inquiries are stored in the application database; no email is sent.

## Local verification

Run frontend checks from the project root: `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Run backend tests from `backend/` with `py -m pytest`. `README.md` documents local startup and deployment configuration. No external service or deployment is provisioned by this project.
