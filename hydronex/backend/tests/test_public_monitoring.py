from datetime import UTC, datetime, timedelta
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import Settings
from app.main import create_app
from app.models import PublicObservationHistory
from app.public_monitoring import (
    CPCB_OBSERVATIONS_URL,
    CPCB_STATIONS_URL,
    CpcbPublicData,
    INDIAN_TERRITORIES,
    PublicDataError,
)

STATION = {
    "station_id": "1001",
    "station_no": "BH01",
    "station_name": "River Ganga test station",
    "station_latitude": "25.6",
    "station_longitude": "85.1",
    "territory_name": "Bihar",
}
OBSERVATION = {
    "ts_id": 88,
    "timestamp": datetime.now(UTC).isoformat(),
    "ts_value": 7.4,
    "station_latitude": 25.6,
    "station_longitude": 85.1,
    "stationparameter_longname": "pH",
    "stationparameter_name": "pH",
    "stationparameter_no": "pH",
    "station_id": "1001",
    "station_no": "BH01",
    "station_name": "River Ganga test station",
    "ts_unitsymbol": "---",
    "territory_name": "Bihar",
}


def _client(handler):
    transport = httpx.MockTransport(handler)
    return httpx.Client(transport=transport)


def test_provider_preserves_measurement_and_retrieval_timestamps():
    def handler(request):
        if request.url == httpx.URL(CPCB_STATIONS_URL):
            return httpx.Response(200, json=[STATION])
        if request.url == httpx.URL(CPCB_OBSERVATIONS_URL):
            return httpx.Response(200, json=[OBSERVATION])
        return httpx.Response(404)

    provider = CpcbPublicData(client=_client(handler))
    result = provider.get_data("Bihar")

    observation = result["stations"][0]["observations"][0]
    assert observation["observed_at"] == datetime.fromisoformat(OBSERVATION["timestamp"])
    assert result["source"]["retrieved_at"] != observation["observed_at"]
    assert result["stations"][0]["latitude"] == 25.6
    assert result["coverage"]["station_count"] == 1
    assert result["coverage"]["observation_count"] == 1
    assert result["coverage"]["covered_territories"] == ["Bihar"]


def test_provider_marks_old_source_observation_stale():
    old_observation = {
        **OBSERVATION,
        "timestamp": (datetime.now(UTC) - timedelta(hours=2)).isoformat(),
    }

    def handler(request):
        payload = [STATION] if request.url == httpx.URL(CPCB_STATIONS_URL) else [old_observation]
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(stale_after_seconds=3600, client=_client(handler))
    result = provider.get_data("Bihar")

    assert result["coverage"]["freshness"] == "stale"
    assert result["stations"][0]["observations"][0]["freshness"] == "stale"


def test_provider_retries_transport_errors_and_server_errors_but_not_client_errors():
    attempts = {CPCB_STATIONS_URL: 0, CPCB_OBSERVATIONS_URL: 0}

    def handler(request):
        url = str(request.url)
        attempts[url] += 1
        if url == CPCB_STATIONS_URL and attempts[url] == 1:
            return httpx.Response(503)
        if url == CPCB_OBSERVATIONS_URL and attempts[url] == 1:
            raise httpx.ConnectError("temporary network error", request=request)
        payload = [STATION] if url == CPCB_STATIONS_URL else [OBSERVATION]
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(
        client=_client(handler),
        retry_backoff_seconds=0,
    )
    result = provider.get_data()

    assert result["coverage"]["observation_count"] == 1
    assert attempts[CPCB_STATIONS_URL] == 2
    assert attempts[CPCB_OBSERVATIONS_URL] == 2

    client_error_attempts = 0

    def client_error_handler(request):
        nonlocal client_error_attempts
        client_error_attempts += 1
        return httpx.Response(403)

    provider = CpcbPublicData(
        client=_client(client_error_handler),
        retry_backoff_seconds=0,
    )
    with pytest.raises(PublicDataError):
        provider.get_data()
    assert client_error_attempts == 1


def test_provider_does_not_mutate_snapshot_or_share_response_objects():
    def handler(request):
        payload = [STATION] if request.url == httpx.URL(CPCB_STATIONS_URL) else [OBSERVATION]
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(client=_client(handler))
    first = provider.get_data()
    first["stations"][0]["observations"][0]["value"] = -1

    second = provider.get_data()

    assert second["stations"][0]["observations"][0]["value"] == 7.4
    assert "freshness" not in provider._snapshot["stations"][0]["observations"][0]


def test_provider_fetch_does_not_hold_snapshot_lock_and_serializes_refreshes():
    provider = CpcbPublicData(max_retries=0)
    fetch_started = threading.Event()
    allow_fetch_to_finish = threading.Event()
    fetch_count = 0
    results = []
    errors = []

    def fetch_snapshot():
        nonlocal fetch_count
        fetch_count += 1
        fetch_started.set()
        if not allow_fetch_to_finish.wait(timeout=2):
            raise TimeoutError("test fetch was not released")
        return {
            "stations": [],
            "retrieved_at": datetime.now(UTC),
            "skipped_records": 0,
        }

    provider._fetch_snapshot = fetch_snapshot

    def read_data():
        try:
            results.append(provider.get_data())
        except Exception as exc:
            errors.append(exc)

    first = threading.Thread(target=read_data)
    second = threading.Thread(target=read_data)
    first.start()
    assert fetch_started.wait(timeout=2)

    lock_was_free = provider._lock.acquire(timeout=0.2)
    if lock_was_free:
        provider._lock.release()
    second.start()
    allow_fetch_to_finish.set()
    first.join(timeout=2)
    second.join(timeout=2)

    assert lock_was_free
    assert not first.is_alive()
    assert not second.is_alive()
    assert not errors
    assert len(results) == 2
    assert fetch_count == 1


def test_provider_limits_observations_and_reports_truncation():
    observations = [
        {
            **OBSERVATION,
            "ts_id": index,
            "stationparameter_no": f"pH-{index}",
            "timestamp": (datetime.now(UTC) - timedelta(minutes=index)).isoformat(),
            "ts_value": float(index),
        }
        for index in range(3)
    ]

    def handler(request):
        payload = [STATION] if request.url == httpx.URL(CPCB_STATIONS_URL) else observations
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(
        client=_client(handler),
        max_observations=2,
    )
    result = provider.get_data(limit=2)

    assert result["coverage"]["observation_count"] == 2
    assert result["coverage"]["truncated"] is True
    assert len(result["stations"][0]["observations"]) == 2
    assert result["stations"][0]["observations"][0]["value"] == 0.0
    with pytest.raises(ValueError, match="limit must be between"):
        provider.get_data(limit=3)


def test_provider_normalizes_cpcb_temperature_unit_encoding():
    temperature_observation = {
        **OBSERVATION,
        "stationparameter_longname": "Water Temperature",
        "stationparameter_name": "WT",
        "stationparameter_no": "WT",
        "ts_unitsymbol": "Â°C",
    }

    def handler(request):
        payload = (
            [STATION]
            if request.url == httpx.URL(CPCB_STATIONS_URL)
            else [temperature_observation]
        )
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(client=_client(handler))
    result = provider.get_data("Bihar")

    assert result["stations"][0]["observations"][0]["unit"] == "°C"


def test_provider_reports_uncovered_territory_without_fabricating_data():
    def handler(request):
        return httpx.Response(200, json=[STATION] if request.url == httpx.URL(CPCB_STATIONS_URL) else [OBSERVATION])

    provider = CpcbPublicData(client=_client(handler))
    result = provider.get_data("Kerala")

    assert result["stations"] == []
    assert result["coverage"]["station_count"] == 0
    assert result["coverage"]["freshness"] == "no_data"
    assert result["coverage"]["covered_territories"] == ["Bihar"]


def test_provider_uses_last_successful_snapshot_after_upstream_failure():
    upstream_failed = False
    station_attempts = 0

    def handler(request):
        nonlocal station_attempts
        if request.url == httpx.URL(CPCB_STATIONS_URL):
            station_attempts += 1
        if upstream_failed:
            return httpx.Response(503)
        payload = [STATION] if request.url == httpx.URL(CPCB_STATIONS_URL) else [OBSERVATION]
        return httpx.Response(200, json=payload)

    provider = CpcbPublicData(cache_seconds=0, client=_client(handler))
    first = provider.get_data()
    upstream_failed = True
    stale = provider.get_data()

    assert first["source"]["connection_status"] == "connected"
    assert stale["source"]["connection_status"] == "stale-cache"
    assert stale["stations"] == first["stations"]
    assert stale["source"]["retrieved_at"] == first["source"]["retrieved_at"]
    assert provider.get_status()["connection_status"] == "stale-cache"
    assert station_attempts == 4


def test_provider_surfaces_upstream_failure_when_no_snapshot_exists():
    provider = CpcbPublicData(
        client=_client(lambda _request: httpx.Response(503)),
        max_retries=0,
    )

    with pytest.raises(PublicDataError, match="temporarily unavailable"):
        provider.get_data()
    assert provider.get_status()["connection_status"] == "unavailable"


def test_public_monitoring_endpoint_validates_territory_and_shapes_response(tmp_path):
    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000",),
    )
    app = create_app(
        database_url=f"sqlite:///{tmp_path / 'public-monitoring.db'}",
        settings=settings,
    )
    app.state.public_data_provider = CpcbPublicData(
        client=_client(
            lambda request: httpx.Response(
                200,
                json=[STATION]
                if request.url == httpx.URL(CPCB_STATIONS_URL)
                else [OBSERVATION],
            )
        )
    )
    with TestClient(app) as client:
        response = client.get("/public-monitoring", params={"territory": "Bihar"})
        invalid = client.get("/public-monitoring", params={"territory": "Atlantis"})
        territories = client.get("/public-monitoring/territories")

    assert response.status_code == 200
    assert response.json()["source"]["name"] == "Central Pollution Control Board (CPCB) RTWQMS"
    assert response.json()["coverage"]["selected_territory"] == "Bihar"
    assert response.json()["stations"][0]["observations"][0]["value"] == 7.4
    assert invalid.status_code == 422
    assert territories.status_code == 200
    assert territories.json() == list(INDIAN_TERRITORIES)


def test_public_monitoring_endpoint_enforces_configured_limit(tmp_path):
    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000",),
        public_data_max_observations=1,
    )
    app = create_app(
        database_url=f"sqlite:///{tmp_path / 'limited-public-monitoring.db'}",
        settings=settings,
    )
    extra_observation = {
        **OBSERVATION,
        "stationparameter_no": "DO",
        "stationparameter_name": "DO",
        "stationparameter_longname": "Dissolved Oxygen",
    }

    app.state.public_data_provider = CpcbPublicData(
        max_observations=1,
        client=_client(
            lambda request: httpx.Response(
                200,
                json=[STATION]
                if request.url == httpx.URL(CPCB_STATIONS_URL)
                else [OBSERVATION, extra_observation],
            )
        ),
    )
    with TestClient(app) as client:
        response = client.get("/public-monitoring")
        invalid = client.get("/public-monitoring", params={"limit": 2})

    assert response.status_code == 200
    assert response.json()["coverage"]["observation_count"] == 1
    assert response.json()["coverage"]["truncated"] is True
    assert invalid.status_code == 422


def test_public_monitoring_snapshots_are_stored_once_and_returned_as_history(tmp_path):
    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000",),
        public_data_cache_seconds=1,
    )
    app = create_app(
        database_url=f"sqlite:///{tmp_path / 'public-history.db'}",
        settings=settings,
    )
    app.state.public_data_provider = CpcbPublicData(
        cache_seconds=0,
        client=_client(
            lambda request: httpx.Response(
                200,
                json=[STATION]
                if request.url == httpx.URL(CPCB_STATIONS_URL)
                else [OBSERVATION],
            )
        ),
    )
    with TestClient(app) as client:
        first_snapshot = client.get("/public-monitoring")
        repeated_snapshot = client.get("/public-monitoring")
        history = client.get(
            "/public-monitoring/history",
            params={
                "station_id": "1001",
                "parameter_code": "pH",
                "days": 30,
            },
        )

        with app.state.session_factory() as session:
            stored_count = session.query(PublicObservationHistory).count()

    assert first_snapshot.status_code == 200
    assert repeated_snapshot.status_code == 200
    assert stored_count == 1
    assert history.status_code == 200
    assert len(history.json()) == 1
    assert history.json()[0]["value"] == 7.4
    assert history.json()[0]["station_id"] == "1001"


def test_startup_snapshot_and_scheduled_refresh_build_real_history(tmp_path):
    observation_requests = 0
    refresh_started = threading.Event()

    def handler(request):
        nonlocal observation_requests
        if request.url == httpx.URL(CPCB_STATIONS_URL):
            return httpx.Response(200, json=[STATION])
        observation_requests += 1
        if observation_requests >= 2:
            refresh_started.set()
        return httpx.Response(
            200,
            json=[
                {
                    **OBSERVATION,
                    "ts_id": observation_requests,
                    "timestamp": datetime.now(UTC).isoformat(),
                    "ts_value": 7.0 + observation_requests / 10,
                }
            ],
        )

    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000",),
        public_data_cache_seconds=1,
    )
    app = create_app(
        database_url=f"sqlite:///{tmp_path / 'scheduled-history.db'}",
        settings=settings,
    )
    app.state.public_data_provider = CpcbPublicData(
        cache_seconds=1,
        client=_client(handler),
    )

    with TestClient(app):
        assert refresh_started.wait(timeout=5)
        deadline = time.monotonic() + 5
        stored_count = 0
        while time.monotonic() < deadline:
            with app.state.session_factory() as session:
                stored_count = len(
                    session.scalars(
                        select(PublicObservationHistory).where(
                            PublicObservationHistory.station_id == "1001",
                            PublicObservationHistory.parameter_code == "pH",
                        )
                    ).all()
                )
            if stored_count >= 2:
                break
            time.sleep(0.05)

    assert observation_requests >= 2
    assert stored_count >= 2
