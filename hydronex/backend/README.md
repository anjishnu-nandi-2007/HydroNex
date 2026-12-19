# HydroNex FastAPI backend

The backend fetches public CPCB RTWQMS station observations for the live river-water dashboard. For a selected territory with no CPCB observations, a separate endpoint can provide historical CPCB/CWC manual surface-water measurements distributed by NWDP. It preserves measurement time separately from retrieval time and never falls back to simulated readings.

## Run locally

Requires Python 3.11+. On startup, the application attempts one CPCB snapshot fetch and stores its observations before serving requests. A background task then attempts another fetch every `PUBLIC_DATA_CACHE_SECONDS` seconds; this lets history grow without a user opening the dashboard. Failed fetches are logged and do not create substitute values.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload --port 8000
```

For the default local SQLite database, SQLAlchemy creates the two active application tables on startup. For a PostgreSQL deployment, run `alembic upgrade head` before starting the API. The app does not seed demo data. API docs are available at `http://localhost:8000/docs`.

## Active API

- `GET /health` checks the database connection.
- `/health` also reports the last-known CPCB connection state, retrieval time, and error. The overall status is `degraded` when no successful source snapshot is available or the cache is stale.
- `GET /public-monitoring/territories` returns the canonical list of Indian states and union territories used by the frontend selector.
- `GET /public-monitoring?territory=Bihar` returns the current CPCB response. Omit `territory` for all India.
- `GET /public-monitoring/historical?territory=Kerala` returns dated manual CPCB/CWC surface-water measurements only when the selected territory has no CPCB observations. If CPCB coverage cannot be verified, the request fails closed; if CPCB has any observations, the request returns `409`. Historical responses include a measurement-age label, source URL, `historical: true`, and a separate retrieval time.
- `GET /public-monitoring/historical/territories` returns territories with a CSV resource listed in the historical NWDP catalogs; this catalog coverage does not guarantee every resource has usable rows.
- The historical endpoint accepts `parameter`, `city` (matched against the CSV's `District` column), `min_age_months`, and `max_age_months`. Filters are applied before the response limit; the result includes available filter values and the count of all matching cached observations. The source cache retains at most 100,000 observations per territory and reports `source_truncated` if that processing limit is reached.
- Historical data comes from NWDP CPCB/CWC physical, chemical, and biological CSV datasets. The provider prefers the newest period with usable measurements, excludes station names explicitly identifying groundwater wells, and does not combine these records with CPCB live totals or stored trends. CSV `Data Acquisition Time` values without a timezone are interpreted as India Standard Time.
- `HISTORICAL_DATA_CACHE_SECONDS` controls the NWDP historical catalog/data cache (default 21600 seconds). The live and historical responses are each capped by `PUBLIC_MONITORING_MAX_OBSERVATIONS` (default 2000).
- The startup fetch, each scheduled refresh, and each successful request store observations in `public_observation_history`. Duplicate station/parameter/measurement-time combinations are ignored.
- `GET /public-monitoring/history?station_id=...&parameter_code=...&days=90` returns ascending stored observations. `days` is 1–3650.
- `PUBLIC_DATA_CACHE_SECONDS` controls the in-process source cache and scheduled refresh interval (default 300 seconds).
- `PUBLIC_DATA_STALE_AFTER_SECONDS` sets the measurement freshness threshold (default 3600 seconds).
- `PUBLIC_MONITORING_MAX_OBSERVATIONS` bounds the snapshot response (default 2000).
- `POST /inquiries` validates and stores contact messages in `public_inquiries`. It does not send email, and limits each client address to five submissions per 15 minutes.
- Inquiry records are automatically deleted after `INQUIRY_RETENTION_DAYS` days (default 90); cleanup runs at startup and daily. Do not collect sensitive information in public inquiries.

Only these active endpoints are exposed. The old pipeline, station, quality, ingestion, leakage-event, incident, and summary routes have been removed. Historical migrations and legacy table mappings are retained for deployed database compatibility; the application no longer queries or creates those legacy tables.

The dashboard data is river-water monitoring, not drinking-water certification, pipeline or SCADA telemetry, or leak detection. CPCB endpoints used for live observations are publicly accessible but not an officially documented API; schema, availability, and update cadence are not guaranteed. NWDP labels the manual datasets “Other (Open)”; verify applicable reuse terms before redistribution or commercial use. WQMIS aggregates are not individual water-quality measurements, and India-WRIS water-level/discharge series are not water-quality readings, so neither is used in this fallback. No private data feed is configured.

## Database and configuration

SQLite is used for local development. Set `DATABASE_URL` to a PostgreSQL connection string beginning with `postgresql+psycopg://` to use PostgreSQL; the existing initial migration enables PostGIS. Docker startup applies Alembic migrations for PostgreSQL and relies on SQLAlchemy table creation for SQLite.

Configuration variables:

- `DATABASE_URL`
- `FRONTEND_ORIGINS`
- `PUBLIC_DATA_CACHE_SECONDS`
- `PUBLIC_DATA_STALE_AFTER_SECONDS`
- `PUBLIC_MONITORING_MAX_OBSERVATIONS`
- `HISTORICAL_DATA_CACHE_SECONDS`
- `INQUIRY_RETENTION_DAYS`

The inquiry rate limit is held in process memory and uses the direct client address. For multi-worker deployments or deployments behind a reverse proxy, also configure rate limiting at the trusted edge; do not rely on untrusted forwarded-address headers.

For source incidents, poll `/health` and alert on `status: "degraded"`; inspect `public_source.last_error` and backend logs for the CPCB failure or changed response shape. The provider retains the last successful snapshot when possible and retries on its normal refresh schedule. Once CPCB responds with the expected format again, the next successful refresh clears the degraded state. The health endpoint does not itself send alerts or trigger source requests.

Run backend tests from this directory:

```powershell
py -m pytest
```
