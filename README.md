# HydroNex

HydroNex is a dashboard for publicly accessible river-water observations published by CPCB RTWQMS. It surfaces station coverage, source values, measurement timestamps, retrieval freshness, and trends from snapshots recorded by the service. It does not certify drinking water, and it does not use simulated readings.

The application lives in [`hydronex/`](hydronex/). See the [full project README](hydronex/README.md) for dashboard details, data-source limitations, setup, quality checks, and deployment instructions.

## Run locally

```bash
cd hydronex
docker compose up --build
```

Then open [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:8000](http://localhost:8000).

## Dashboard screenshots

![CPCB source attribution and live dashboard](hydronex/dashboard-cpcb.png)

![Dashboard measurements](hydronex/dashboard-measurements.png)
