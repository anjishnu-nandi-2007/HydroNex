from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.config import Settings, load_settings
from app.main import _purge_expired_inquiries, create_app
from app.models import PublicInquiry
from app.public_monitoring import CpcbPublicData


class HistoricalProviderStub:
    def __init__(self):
        self.calls = []

    def get_available_territories(self):
        return ["Kerala"]

    def get_data(
        self,
        territory,
        limit,
        parameter=None,
        city=None,
        min_age_months=None,
        max_age_months=None,
    ):
        self.calls.append(
            (territory, limit, parameter, city, min_age_months, max_age_months)
        )
        return {
            "source": {
                "name": "NWDP CPCB and CWC manual surface-water records",
                "url": "https://nwdp.nwic.gov.in",
                "connection_status": "connected",
                "retrieved_at": datetime.now(UTC).isoformat(),
                "last_error": None,
                "warnings": [],
            },
            "coverage": {
                "selected_territory": territory,
                "station_count": 0,
                "observation_count": 0,
                "matching_observation_count": 0,
                "latest_observation_at": None,
                "truncated": False,
                "source_truncated": False,
                "datasets": [],
                "historical": True,
                "available_parameters": [],
                "available_cities": [],
                "applied_filters": {
                    "parameter": parameter,
                    "city": city,
                    "min_age_months": min_age_months,
                    "max_age_months": max_age_months,
                },
            },
            "stations": [],
        }

    def close(self):
        pass


def _empty_provider() -> CpcbPublicData:
    client = httpx.Client(
        transport=httpx.MockTransport(lambda _request: httpx.Response(200, json=[]))
    )
    return CpcbPublicData(client=client)


def test_default_frontend_origins_include_loopback_aliases(monkeypatch):
    monkeypatch.delenv("FRONTEND_ORIGINS", raising=False)

    assert load_settings().frontend_origins == (
        "http://localhost:3000",
        "http://localhost:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5173",
    )


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000", "http://127.0.0.1:3000"),
    )
    app = create_app(database_url=f"sqlite:///{tmp_path / 'test.db'}", settings=settings)
    app.state.public_data_provider = _empty_provider()
    app.state.historical_data_provider = HistoricalProviderStub()
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_only_supported_routes_are_registered(client):
    response = client.get("/health")
    assert response.status_code == 200
    health = response.json()
    assert health["status"] == "ok"
    assert health["database"] == "ok"
    assert health["public_source"]["connection_status"] == "connected"
    assert health["public_source"]["retrieved_at"]
    historical_territories = client.get("/public-monitoring/historical/territories")
    assert historical_territories.status_code == 200
    assert historical_territories.json() == ["Kerala"]

    paths = client.get("/openapi.json").json()["paths"]
    assert set(paths) == {
        "/health",
        "/public-monitoring/territories",
        "/public-monitoring/historical/territories",
        "/public-monitoring",
        "/public-monitoring/historical",
        "/public-monitoring/history",
        "/inquiries",
    }
    assert client.get("/pipelines").status_code == 404
    assert client.get("/dashboard/summary").status_code == 404

    tables = set(inspect(client.app.state.engine).get_table_names())
    assert tables == {"public_inquiries", "public_observation_history"}


def test_cors_allows_vite_loopback_ip_origin(client):
    response = client.options(
        "/public-monitoring/territories",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:3000"


def test_historical_endpoint_serves_data_only_when_cpcb_has_no_observations(client):
    historical_provider = client.app.state.historical_data_provider
    response = client.get(
        "/public-monitoring/historical",
        params={
            "territory": "Kerala",
            "limit": 25,
            "parameter": "pH",
            "city": "Patna",
            "min_age_months": 0,
            "max_age_months": 12,
        },
    )

    assert response.status_code == 200
    assert response.json()["coverage"]["historical"] is True
    assert historical_provider.calls == [("Kerala", 25, "pH", "Patna", 0, 12)]

    class CoveredProvider:
        def get_data(self, _territory, _limit):
            return {
                "source": {"connection_status": "connected"},
                "coverage": {"observation_count": 1},
            }

    client.app.state.public_data_provider = CoveredProvider()
    blocked = client.get(
        "/public-monitoring/historical",
        params={"territory": "Bihar"},
    )

    assert blocked.status_code == 409
    assert historical_provider.calls == [("Kerala", 25, "pH", "Patna", 0, 12)]


def test_historical_endpoint_does_not_fallback_when_cpcb_coverage_is_unavailable(client):
    class UnavailableProvider:
        def get_data(self, _territory, _limit):
            from app.public_monitoring import PublicDataError

            raise PublicDataError("upstream unavailable")

    client.app.state.public_data_provider = UnavailableProvider()
    response = client.get(
        "/public-monitoring/historical",
        params={"territory": "Kerala"},
    )

    assert response.status_code == 503
    assert "coverage could not be verified" in response.json()["detail"]
    assert client.app.state.historical_data_provider.calls == []


def test_historical_endpoint_does_not_fallback_on_stale_cpcb_coverage(client):
    class StaleProvider:
        def get_data(self, _territory, _limit):
            return {
                "source": {"connection_status": "stale-cache"},
                "coverage": {"observation_count": 0},
            }

    client.app.state.public_data_provider = StaleProvider()
    response = client.get(
        "/public-monitoring/historical",
        params={"territory": "Kerala"},
    )

    assert response.status_code == 503
    assert "could not be refreshed" in response.json()["detail"]
    assert client.app.state.historical_data_provider.calls == []


def test_inquiry_endpoint_validates_and_persists_message(client):
    payload = {
        "name": "  Asha Rao ",
        "email": "asha@example.org",
        "organization": "  River Group ",
        "topic": "Public data question",
        "message": "Please share more about the CPCB data source.",
    }
    response = client.post("/inquiries", json=payload)

    assert response.status_code == 201
    assert response.json()["id"]
    with client.app.state.session_factory() as session:
        inquiry = session.get(PublicInquiry, response.json()["id"])
        assert inquiry is not None
        assert inquiry.name == "Asha Rao"
        assert inquiry.organization == "River Group"
        assert inquiry.message == payload["message"]

    invalid = client.post(
        "/inquiries",
        json={**payload, "email": "invalid", "message": "short"},
    )
    assert invalid.status_code == 422


def test_inquiry_endpoint_rate_limits_repeated_submissions(client):
    payload = {
        "name": "Asha Rao",
        "email": "asha@example.org",
        "topic": "Public data question",
        "message": "Please share more about the CPCB data source.",
    }

    responses = [client.post("/inquiries", json=payload) for _ in range(6)]

    assert [response.status_code for response in responses[:5]] == [201] * 5
    assert responses[5].status_code == 429
    assert int(responses[5].headers["Retry-After"]) > 0


def test_expired_inquiries_are_removed_by_retention_cleanup(client):
    old_inquiry = PublicInquiry(
        id="expired-inquiry",
        name="Asha Rao",
        email="asha@example.org",
        topic="Question",
        message="This message is older than the retention period.",
        created_at=datetime.now(UTC) - timedelta(days=91),
    )
    current_inquiry = PublicInquiry(
        id="current-inquiry",
        name="Asha Rao",
        email="asha@example.org",
        topic="Question",
        message="This message is within the retention period.",
        created_at=datetime.now(UTC),
    )
    with client.app.state.session_factory() as session:
        session.add_all([old_inquiry, current_inquiry])
        session.commit()

    removed = _purge_expired_inquiries(client.app.state.session_factory, 90)

    with client.app.state.session_factory() as session:
        assert session.get(PublicInquiry, "expired-inquiry") is None
        assert session.get(PublicInquiry, "current-inquiry") is not None
    assert removed == 1
