# HydroNex

HydroNex is a public river-water monitoring dashboard. It presents source-attributed observations published by the Central Pollution Control Board (CPCB), along with coverage, measurement freshness, historical trends, and raw parameter values.

**Live dashboard:** [https://hydro-nex.vercel.app](https://hydro-nex.vercel.app)  
**Backend health:** [https://hydronex-thbp.onrender.com/health](https://hydronex-thbp.onrender.com/health)

> HydroNex is an environmental monitoring dashboard. It is not drinking-water certification, pipeline or SCADA telemetry, leak detection, or a HydroNex sensor network. It does not generate simulated readings or water-safety scores.

## What it does

- Displays current river-water observations from the publicly accessible CPCB Real-Time Water Quality Monitoring System (RTWQMS).
- Shows source coverage, station locations supplied by CPCB, measurement age, and source retrieval time.
- Stores successful observations so users can view trends when distinct measurement timestamps are available.
- Shows raw pH, dissolved oxygen, and turbidity values. A pH flag identifies a value outside 6.5–8.5; it is not a safety rating.
- For territories without CPCB live observations, can show separately labeled historical CPCB/CWC manual surface-water measurements distributed through the National Water Data Portal (NWDP).
- Provides a contact form that stores inquiries in the backend. It does not send email.

Historical data is never presented as live, included in CPCB live totals, or mixed into live trends. Historical records display their source, measurement date, and age.

## AWS health monitoring

HydroNex uses AWS for backend health alerts:

1. A scheduled trigger invokes an AWS Lambda function.
2. Lambda requests the Render backend’s `/health` endpoint and checks its `ok` or `degraded` status.
3. DynamoDB stores the last known status, allowing alerts to be sent on status changes instead of on every check.
4. Amazon SNS sends email notifications to subscribed addresses when the backend transitions between healthy and degraded.
5. The Lambda execution role is restricted to the required DynamoDB `GetItem` and `PutItem` actions and SNS `Publish`.

AWS provides monitoring and notifications; the application frontend and API are deployed separately on Vercel and Render. The AWS monitoring resources are managed outside this repository; no AWS infrastructure-as-code or Lambda deployment files are currently included here.

## Architecture

- **Frontend:** React, TypeScript, and Vite; deployed on Vercel.
- **Backend:** FastAPI and SQLAlchemy; deployed as a Docker web service on Render.
- **Database:** SQLite for local development; PostgreSQL for the deployed backend.
- **Monitoring:** Scheduled AWS Lambda, DynamoDB status storage, and SNS email alerts.
- **Map:** Leaflet with OpenStreetMap tiles.

## Run locally

### With Docker Compose

From the `hydronex` project directory:

```bash
docker compose up --build
```

Open the frontend at [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:8000](http://localhost:8000), with interactive API documentation at [http://localhost:8000/docs](http://localhost:8000/docs).

Docker Compose uses a persistent local SQLite database by default.

### Without Docker

Start the backend in one terminal:

```powershell
cd backend
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload --port 8000
```

Start the frontend from the project directory in another terminal:

```powershell
npm ci
npm run dev
```

The frontend defaults to `http://localhost:8000` for its API. To use a different backend URL, set `VITE_API_BASE_URL` in a local `.env` file. SQLite is used locally, and the app does not seed demo data.

On startup, the backend attempts to fetch and store a CPCB snapshot. It then attempts periodic refreshes according to `PUBLIC_DATA_CACHE_SECONDS`. If CPCB is unavailable, the failure is logged and no substitute observations are generated.

## API

The backend provides these main endpoints:

- `GET /health` — Checks database connectivity and reports the last-known CPCB source status.
- `GET /public-monitoring` — Returns current CPCB observations; an optional `territory` query filters results.
- `GET /public-monitoring/territories` — Returns the canonical list of Indian states and union territories.
- `GET /public-monitoring/history` — Returns stored observation history.
- `GET /public-monitoring/historical` — Returns historical manual CPCB/CWC measurements for a territory without CPCB live observations.
- `GET /public-monitoring/historical/territories` — Lists territories with historical dataset resources.
- `POST /inquiries` — Validates and stores a contact inquiry.

See [`backend/README.md`](./backend/README.md) for endpoint details and query parameters.

## Data sources and limitations

### Live data

Live observations come from the [CPCB RTWQMS](https://rtwqms.cpcb.gov.in/). HydroNex reads publicly accessible CPCB JSON endpoints. These endpoints are not an officially documented API; their availability, schema, and update frequency are not guaranteed.

### Historical data

Historical manual surface-water records come from CPCB and Central Water Commission (CWC) datasets distributed through the [National Water Data Portal](https://nwdp.nwic.gov.in/). A measurement’s age is calculated from its data acquisition time, not the file upload time. Obvious groundwater-well station labels are excluded.

NWDP labels these datasets “Other (Open).” Check the applicable reuse terms before redistribution or commercial use; public availability alone does not establish a license.

### Map tiles

The map uses OpenStreetMap tiles and displays attribution to [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Tile use is subject to the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

## Configuration

| Variable | Used by | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Frontend build | Backend base URL, without a trailing slash. |
| `DATABASE_URL` | Backend | Database connection URL. Locally defaults to SQLite; deployed PostgreSQL uses the `postgresql+psycopg://` scheme. |
| `FRONTEND_ORIGINS` | Backend | Comma-separated list of allowed frontend origins. |
| `PUBLIC_DATA_CACHE_SECONDS` | Backend | CPCB cache and refresh interval in seconds; default `300`. |
| `PUBLIC_DATA_STALE_AFTER_SECONDS` | Backend | Measurement age threshold for freshness labels; default `3600`. |
| `PUBLIC_MONITORING_MAX_OBSERVATIONS` | Backend | Maximum observations returned; default `2000`. |
| `HISTORICAL_DATA_CACHE_SECONDS` | Backend | Historical data cache duration in seconds; default `21600`. |
| `INQUIRY_RETENTION_DAYS` | Backend | Inquiry retention period in days; default `90`. |

`PUBLIC_DATA_STALE_AFTER_SECONDS` controls the measurement-age label. It does not set a request timeout or guarantee CPCB publishes on that schedule. Do not commit credentials or database URLs to the repository.

## Deployment

- **Frontend:** Vercel serves the Vite build. The included [`vercel.json`](./vercel.json) rewrites application routes to `index.html`. Set `VITE_API_BASE_URL` to the Render backend URL when building the frontend.
- **Backend:** Render runs the Docker service from `backend/`. Set `DATABASE_URL` to the PostgreSQL connection URL and `FRONTEND_ORIGINS` to the deployed Vercel origin. The Docker startup command runs PostgreSQL migrations before launching FastAPI.
- **AWS alerts:** The scheduled Lambda checks the deployed Render `/health` URL. SNS email subscribers must confirm their subscriptions. The Lambda role should have only the permissions needed for its DynamoDB status table and SNS topic.

Free hosting plans and AWS credits have limits and may change. Check the providers’ current terms and usage before relying on them.

## Quality checks

Run frontend checks from the project directory:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Run backend tests:

```powershell
cd backend
py -m pytest
```

## Screenshots

![CPCB source attribution and live dashboard](./dashboard-cpcb.png)

![Raw pH summary](./dashboard-measurements.png)

![Trend chart empty state when fewer than two distinct measurements are available](./dashboard-trend-empty.png)

![Dashboard API error state](./dashboard-error.png)

## Attribution

CPCB RTWQMS is the source of the live river-water observations. Map tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). HydroNex is not an official CPCB product.
```