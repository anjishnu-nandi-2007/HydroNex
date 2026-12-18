# HydroNex FastAPI backend

The backend fetches public CPCB RTWQMS station observations for the river-water dashboard. It preserves source measurement time separately from retrieval time, stores successful snapshots for history, and never falls back to simulated readings.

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
- `GET /public-monitoring/territories` returns the canonical list of Indian states and union territories used by the frontend selector.
- `GET /public-monitoring?territory=Bihar` returns the current CPCB response. Omit `territory` for all India.
- The startup fetch, each scheduled refresh, and each successful request store observations in `public_observation_history`. Duplicate station/parameter/measurement-time combinations are ignored.
- `GET /public-monitoring/history?station_id=...&parameter_code=...&days=90` returns ascending stored observations. `days` is 1–3650.
- `PUBLIC_DATA_CACHE_SECONDS` controls the in-process source cache and scheduled refresh interval (default 300 seconds).
- `PUBLIC_DATA_STALE_AFTER_SECONDS` sets the measurement freshness threshold (default 3600 seconds).
- `PUBLIC_MONITORING_MAX_OBSERVATIONS` bounds the snapshot response (default 2000).
- `POST /inquiries` validates and stores contact messages in `public_inquiries`. It does not send email.

Only these active endpoints are exposed. The old pipeline, station, quality, ingestion, leakage-event, incident, and summary routes have been removed. Historical migrations and legacy table mappings are retained for deployed database compatibility; the application no longer queries or creates those legacy tables.

The dashboard data is river-water monitoring, not drinking-water certification, pipeline or SCADA telemetry, or leak detection. CPCB endpoints used here are publicly accessible but not an officially documented API; schema, availability, and update cadence are not guaranteed. Check applicable reuse terms before commercial use.

## Database and configuration

SQLite is used for local development. Set `DATABASE_URL` to a PostgreSQL connection string beginning with `postgresql+psycopg://` to use PostgreSQL; the existing initial migration enables PostGIS. Docker startup applies Alembic migrations for PostgreSQL and relies on SQLAlchemy table creation for SQLite.

Configuration variables:

- `DATABASE_URL`
- `FRONTEND_ORIGINS`
- `PUBLIC_DATA_CACHE_SECONDS`
- `PUBLIC_DATA_STALE_AFTER_SECONDS`
- `PUBLIC_MONITORING_MAX_OBSERVATIONS`

Run backend tests from this directory:

```powershell
py -m pytest
```
