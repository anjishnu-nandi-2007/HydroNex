import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.config import Settings
from app.main import create_app
from app.models import PublicInquiry
from app.public_monitoring import CpcbPublicData


def _empty_provider() -> CpcbPublicData:
    client = httpx.Client(
        transport=httpx.MockTransport(lambda _request: httpx.Response(200, json=[]))
    )
    return CpcbPublicData(client=client)


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        database_url="sqlite://",
        frontend_origins=("http://localhost:3000",),
    )
    app = create_app(database_url=f"sqlite:///{tmp_path / 'test.db'}", settings=settings)
    app.state.public_data_provider = _empty_provider()
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_only_supported_routes_are_registered(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}

    paths = client.get("/openapi.json").json()["paths"]
    assert set(paths) == {
        "/health",
        "/public-monitoring/territories",
        "/public-monitoring",
        "/public-monitoring/history",
        "/inquiries",
    }
    assert client.get("/pipelines").status_code == 404
    assert client.get("/dashboard/summary").status_code == 404

    tables = set(inspect(client.app.state.engine).get_table_names())
    assert tables == {"public_inquiries", "public_observation_history"}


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
