from datetime import UTC, datetime, timedelta

import httpx

from app.historical_monitoring import Dataset, NwdpHistoricalData, _parse_csv_resource


def test_csv_parser_keeps_dated_water_quality_values_and_excludes_wells():
    dataset = Dataset(
        "surface-water-quality-manual-chemical-parameters-cpcb",
        "Central Pollution Control Board (CPCB)",
    )
    csv_content = (
        "\ufeffStation,State,District,Data Acquisition Time,River,Latitude,Longitude,"
        "Potential of Hydrogen (pH),Colour\n"
        "RIVER GANGA AT PATNA,Bihar,Patna,01-01-2021 08:30,Ganga,25.6,85.1,7.2,Brown\n"
        "BORE WELL PATNA,Bihar,Patna,01-01-2021 08:30,-,25.6,85.1,7.0,Clear\n"
        "RIVER GANGA AT PATNA,Bihar,Patna,01-01-2021 08:30,Ganga,25.6,85.1,,\n"
    ).encode("utf-8")

    observations = _parse_csv_resource(
        csv_content,
        dataset,
        dataset.package_id,
        "https://nwdp.nwic.gov.in/resource/test.csv",
        "Bihar",
    )

    assert len(observations) == 2
    assert {observation["display_value"] for observation in observations} == {
        "7.2",
        "Brown",
    }
    ph = next(item for item in observations if item["parameter"] == "pH")
    assert ph["value"] == 7.2
    assert ph["unit"] is None
    assert ph["observed_at"] == datetime(
        2021, 1, 1, 3, 0, tzinfo=UTC
    )
    assert ph["collection_method"] == "manual"
    assert ph["source_url"].endswith("test.csv")
    assert observations[0]["_district"] == "Patna"


def test_provider_computes_age_per_response_without_mutating_snapshot():
    provider = NwdpHistoricalData(
        client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _request: httpx.Response(200, json={"success": True})
            )
        )
    )
    observed_at = datetime.now(UTC) - timedelta(days=800)
    observation = {
        "id": "observation-1",
        "parameter_code": "ph",
        "parameter": "pH",
        "value": 7.0,
        "display_value": "7.0",
        "unit": None,
        "observed_at": observed_at,
        "source_name": "Central Pollution Control Board (CPCB)",
        "source_url": "https://nwdp.nwic.gov.in/resource/test.csv",
        "collection_method": "manual",
    }
    snapshot = {
        "stations": [
            {
                "id": "station-1",
                "station_code": None,
                "name": "River test station",
                "territory": "Bihar",
                "latitude": None,
                "longitude": None,
                "observations": [observation],
            }
        ],
        "retrieved_at": datetime.now(UTC),
        "truncated": False,
        "warnings": [],
    }
    provider._fetch_snapshot = lambda _territory: snapshot

    result = provider.get_data("Bihar")

    returned_observation = result["stations"][0]["observations"][0]
    assert returned_observation["age_months"] >= 26
    assert "years" in returned_observation["age_label"]
    assert "age_label" not in observation


def test_provider_loads_newest_state_csv_and_caches_the_result():
    dataset = Dataset(
        "surface-water-quality-manual-physical-parameters-cpcb",
        "Central Pollution Control Board (CPCB)",
    )
    csv_url = "https://nwdp.nwic.gov.in/resource/bihar.csv"
    csv_content = (
        "Station,State,Data Acquisition Time,River,Latitude,Longitude,pH\n"
        "RIVER GANGA AT PATNA,Bihar,01-01-2021 08:30,Ganga,25.6,85.1,7.2\n"
    ).encode()
    requests = []

    def handler(request):
        requests.append(request.url)
        if request.url.host != "nwdp.nwic.gov.in":
            return httpx.Response(404)
        if request.url.path == "/api/3/action/package_show":
            package_id = request.url.params["id"]
            resources = (
                [
                    {
                        "name": "Surface Water Quality Bihar (2021 - 2025)",
                        "format": "CSV",
                        "url": csv_url,
                    }
                ]
                if package_id == dataset.package_id
                else []
            )
            return httpx.Response(
                200,
                json={"success": True, "result": {"resources": resources}},
            )
        if request.url == httpx.URL(csv_url):
            return httpx.Response(200, content=csv_content)
        return httpx.Response(404)

    provider = NwdpHistoricalData(
        client=httpx.Client(transport=httpx.MockTransport(handler))
    )

    first = provider.get_data("Bihar", 10)
    request_count = len(requests)
    second = provider.get_data("Bihar", 10)

    assert first["coverage"]["observation_count"] == 1
    observation = first["stations"][0]["observations"][0]
    assert observation["parameter"] == "pH"
    assert observation["display_value"] == "7.2"
    assert observation["source_url"] == csv_url
    assert second == first
    assert len(requests) == request_count


def test_provider_filters_by_parameter_city_and_measurement_age_before_limit():
    now = datetime.now(UTC)

    def observation(observation_id, parameter, months_old):
        return {
            "id": observation_id,
            "parameter_code": parameter.casefold(),
            "parameter": parameter,
            "value": 7.0,
            "display_value": "7.0",
            "unit": None,
            "observed_at": now - timedelta(days=months_old * 30),
            "source_name": "Central Pollution Control Board (CPCB)",
            "source_url": "https://nwdp.nwic.gov.in/resource/test.csv",
            "collection_method": "manual",
        }

    snapshot = {
        "stations": [
            {
                "id": "station-patna",
                "station_code": None,
                "name": "River Ganga",
                "district": "Patna",
                "territory": "Bihar",
                "latitude": None,
                "longitude": None,
                "observations": [
                    observation("recent-do", "Dissolved Oxygen", 2),
                    observation("old-ph", "pH", 24),
                ],
            },
            {
                "id": "station-gaya",
                "station_code": None,
                "name": "River Falgu",
                "district": "Gaya",
                "territory": "Bihar",
                "latitude": None,
                "longitude": None,
                "observations": [observation("gaya-ph", "pH", 24)],
            },
        ],
        "retrieved_at": now,
        "truncated": False,
        "warnings": [],
    }
    provider = NwdpHistoricalData(max_observations=1)
    provider._fetch_snapshot = lambda _territory: snapshot

    result = provider.get_data(
        "Bihar",
        limit=1,
        parameter="pH",
        city="Patna",
        min_age_months=12,
        max_age_months=36,
    )

    assert result["coverage"]["matching_observation_count"] == 1
    assert result["coverage"]["observation_count"] == 1
    assert result["stations"][0]["district"] == "Patna"
    assert result["stations"][0]["observations"][0]["id"] == "old-ph"
    assert result["coverage"]["available_parameters"] == [
        "Dissolved Oxygen",
        "pH",
    ]
    assert result["coverage"]["available_cities"] == ["Gaya", "Patna"]
