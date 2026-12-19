from __future__ import annotations

import math
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

CPCB_SOURCE = "Central Pollution Control Board (CPCB) RTWQMS"
CPCB_STATIONS_URL = (
    "https://rtwqmsdb1.cpcb.gov.in/data/internet/stations/stations.json"
)
CPCB_OBSERVATIONS_URL = (
    "https://rtwqmsdb1.cpcb.gov.in/data/internet/layers/10/index.json"
)

INDIAN_TERRITORIES = (
    "Andaman and Nicobar Islands",
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chandigarh",
    "Chhattisgarh",
    "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jammu and Kashmir",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Ladakh",
    "Lakshadweep",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Puducherry",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
)


class PublicDataError(Exception):
    pass


def _as_text(value: Any) -> str:
    if value is None:
        return ""
    return str(value).replace("Â°C", "°C").replace("Â ", " ").strip()


def _as_float(value: Any) -> float | None:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def _as_timestamp(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(UTC)


def _coordinates_are_valid(latitude: float | None, longitude: float | None) -> bool:
    return (
        latitude is not None
        and longitude is not None
        and 5 <= latitude <= 40
        and 65 <= longitude <= 100
    )


class CpcbPublicData:
    def __init__(
        self,
        cache_seconds: int = 300,
        stale_after_seconds: int = 3600,
        client: httpx.Client | None = None,
        max_observations: int = 2000,
        max_retries: int = 2,
        retry_backoff_seconds: float = 0.1,
    ) -> None:
        if max_observations <= 0:
            raise ValueError("max_observations must be greater than zero")
        if max_retries < 0:
            raise ValueError("max_retries must be zero or greater")
        if retry_backoff_seconds < 0:
            raise ValueError("retry_backoff_seconds must be zero or greater")
        self.cache_seconds = cache_seconds
        self.stale_after_seconds = stale_after_seconds
        self.max_observations = max_observations
        self.max_retries = max_retries
        self.retry_backoff_seconds = retry_backoff_seconds
        self._client = client or httpx.Client(
            timeout=httpx.Timeout(15.0),
            headers={"User-Agent": "HydroNex public water monitoring dashboard"},
        )
        self._owns_client = client is None
        self._lock = threading.Lock()
        self._fetch_guard = threading.Lock()
        self._snapshot: dict[str, Any] | None = None
        self._cached_at: datetime | None = None
        self._last_error: str | None = None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def get_status(self) -> dict[str, Any]:
        with self._lock:
            snapshot = self._snapshot
            last_error = self._last_error
            retrieved_at = snapshot["retrieved_at"] if snapshot else None
        if snapshot is None:
            connection_status = "unavailable"
        elif last_error:
            connection_status = "stale-cache"
        else:
            connection_status = "connected"
        return {
            "connection_status": connection_status,
            "retrieved_at": retrieved_at,
            "last_error": last_error,
        }

    def _get_json_list(self, url: str) -> list[dict[str, Any]]:
        for attempt in range(self.max_retries + 1):
            try:
                response = self._client.get(url)
                response.raise_for_status()
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code < 500 or attempt == self.max_retries:
                    raise
                time.sleep(self.retry_backoff_seconds * (2**attempt))
                continue
            except httpx.TransportError:
                if attempt == self.max_retries:
                    raise
                time.sleep(self.retry_backoff_seconds * (2**attempt))
                continue
            break

        payload = response.json()
        if not isinstance(payload, list) or not all(
            isinstance(item, dict) for item in payload
        ):
            raise PublicDataError("CPCB returned an unexpected data format.")
        return payload

    def _fetch_snapshot(self) -> dict[str, Any]:
        stations_payload = self._get_json_list(CPCB_STATIONS_URL)
        observations_payload = self._get_json_list(CPCB_OBSERVATIONS_URL)

        stations: dict[str, dict[str, Any]] = {}
        skipped_records = 0
        for item in stations_payload:
            station_id = _as_text(item.get("station_id"))
            territory = _as_text(item.get("territory_name"))
            if not station_id or not territory:
                skipped_records += 1
                continue
            latitude = _as_float(item.get("station_latitude"))
            longitude = _as_float(item.get("station_longitude"))
            stations[station_id] = {
                "id": station_id,
                "station_code": _as_text(item.get("station_no")) or None,
                "name": _as_text(item.get("station_name")) or "Unnamed CPCB station",
                "territory": territory,
                "latitude": latitude if _coordinates_are_valid(latitude, longitude) else None,
                "longitude": longitude if _coordinates_are_valid(latitude, longitude) else None,
                "observations": [],
            }

        for item in observations_payload:
            station_id = _as_text(item.get("station_id"))
            territory = _as_text(item.get("territory_name"))
            observed_at = _as_timestamp(item.get("timestamp"))
            if not station_id or not territory or observed_at is None:
                skipped_records += 1
                continue

            station = stations.get(station_id)
            if station is None:
                latitude = _as_float(item.get("station_latitude"))
                longitude = _as_float(item.get("station_longitude"))
                station = {
                    "id": station_id,
                    "station_code": _as_text(item.get("station_no")) or None,
                    "name": _as_text(item.get("station_name")) or "Unnamed CPCB station",
                    "territory": territory,
                    "latitude": latitude
                    if _coordinates_are_valid(latitude, longitude)
                    else None,
                    "longitude": longitude
                    if _coordinates_are_valid(latitude, longitude)
                    else None,
                    "observations": [],
                }
                stations[station_id] = station

            parameter_code = (
                _as_text(item.get("stationparameter_no"))
                or _as_text(item.get("stationparameter_name"))
                or _as_text(item.get("ts_shortname"))
                or "unknown"
            )
            station["observations"].append(
                {
                    "id": _as_text(item.get("ts_id")) or None,
                    "parameter_code": parameter_code,
                    "parameter": _as_text(item.get("stationparameter_longname"))
                    or _as_text(item.get("stationparameter_name"))
                    or parameter_code,
                    "value": _as_float(item.get("ts_value")),
                    "unit": _as_text(item.get("ts_unitsymbol")) or None,
                    "observed_at": observed_at,
                }
            )

        for station in stations.values():
            station["observations"].sort(
                key=lambda observation: observation["observed_at"], reverse=True
            )

        retrieved_at = datetime.now(UTC)
        return {
            "stations": list(stations.values()),
            "retrieved_at": retrieved_at,
            "skipped_records": skipped_records,
        }

    def get_data(
        self, territory: str | None = None, limit: int | None = None
    ) -> dict[str, Any]:
        if territory is not None and territory not in INDIAN_TERRITORIES:
            raise ValueError(f"Unknown Indian state or territory: {territory}")
        effective_limit = self.max_observations if limit is None else limit
        if effective_limit < 1 or effective_limit > self.max_observations:
            raise ValueError(
                f"limit must be between 1 and {self.max_observations}."
            )

        with self._lock:
            now = datetime.now(UTC)
            cache_is_fresh = (
                self._snapshot is not None
                and self._cached_at is not None
                and now - self._cached_at < timedelta(seconds=self.cache_seconds)
            )
        if not cache_is_fresh:
            with self._fetch_guard:
                with self._lock:
                    now = datetime.now(UTC)
                    cache_is_fresh = (
                        self._snapshot is not None
                        and self._cached_at is not None
                        and now - self._cached_at
                        < timedelta(seconds=self.cache_seconds)
                    )

                if not cache_is_fresh:
                    try:
                        new_snapshot = self._fetch_snapshot()
                    except (httpx.HTTPError, PublicDataError, ValueError) as exc:
                        error_message = (
                            str(exc)
                            if isinstance(exc, PublicDataError)
                            else "CPCB public data is temporarily unavailable."
                        )
                        with self._lock:
                            self._last_error = error_message
                            has_snapshot = self._snapshot is not None
                            if has_snapshot:
                                self._cached_at = datetime.now(UTC)
                        if not has_snapshot:
                            raise PublicDataError(error_message) from exc
                    else:
                        with self._lock:
                            self._snapshot = new_snapshot
                            self._cached_at = new_snapshot["retrieved_at"]
                            self._last_error = None

        with self._lock:
            snapshot = self._snapshot
            last_error = self._last_error

        if snapshot is None:
            raise PublicDataError("CPCB public data is not available.")

        source_stations = [
            station
            for station in snapshot["stations"]
            if territory is None or station["territory"] == territory
        ]
        all_observations = sorted(
            (
                (station, observation)
                for station in source_stations
                for observation in station["observations"]
            ),
            key=lambda item: item[1]["observed_at"],
            reverse=True,
        )
        selected_observations = all_observations[:effective_limit]
        observations_by_station: dict[str, list[dict[str, Any]]] = {}
        now = datetime.now(UTC)
        for station, observation in selected_observations:
            age = (now - observation["observed_at"]).total_seconds()
            freshness = (
                "future-dated"
                if age < -300
                else "current"
                if age <= self.stale_after_seconds
                else "stale"
            )
            observations_by_station.setdefault(station["id"], []).append(
                {**observation, "freshness": freshness}
            )

        stations = [
            {
                **{key: value for key, value in station.items() if key != "observations"},
                "observations": observations_by_station.get(station["id"], []),
            }
            for station in source_stations
        ]
        freshest_timestamp = max(
            (observation["observed_at"] for _, observation in selected_observations),
            default=None,
        )
        age = (
            (now - freshest_timestamp).total_seconds()
            if freshest_timestamp is not None
            else None
        )
        data_freshness = (
            "no_data"
            if age is None
            else "future-dated"
            if age < -300
            else "current"
            if age <= self.stale_after_seconds
            else "stale"
        )
        countrywide_observation_count = sum(
            len(station["observations"]) for station in snapshot["stations"]
        )

        return {
            "source": {
                "name": CPCB_SOURCE,
                "url": "https://rtwqms.cpcb.gov.in/",
                "stations_url": CPCB_STATIONS_URL,
                "observations_url": CPCB_OBSERVATIONS_URL,
                "connection_status": "stale-cache" if last_error else "connected",
                "retrieved_at": snapshot["retrieved_at"],
                "last_error": last_error,
            },
            "coverage": {
                "selected_territory": territory,
                "countrywide_station_count": len(snapshot["stations"]),
                "countrywide_observation_count": countrywide_observation_count,
                "covered_territories": sorted(
                    {station["territory"] for station in snapshot["stations"]}
                ),
                "station_count": len(source_stations),
                "observation_count": len(selected_observations),
                "skipped_source_records": snapshot["skipped_records"],
                "freshness": data_freshness,
                "latest_observation_at": freshest_timestamp,
                "truncated": len(all_observations) > effective_limit,
            },
            "stations": stations,
        }
