from __future__ import annotations

import csv
import hashlib
import io
import math
import re
import threading
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from .public_monitoring import INDIAN_TERRITORIES

NWDP_API_URL = "https://nwdp.nwic.gov.in/api/3/action/package_show"
NWDP_BASE_URL = "https://nwdp.nwic.gov.in"
MAX_CSV_BYTES = 8 * 1024 * 1024
MAX_CACHED_OBSERVATIONS = 100_000
INDIA_TIMEZONE = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True)
class Dataset:
    package_id: str
    source_name: str


DATASETS = (
    Dataset(
        "surface-water-quality-manual-physical-parameters-cpcb",
        "Central Pollution Control Board (CPCB)",
    ),
    Dataset(
        "surface-water-quality-manual-chemical-parameters-cpcb",
        "Central Pollution Control Board (CPCB)",
    ),
    Dataset(
        "surface-water-quality-manual-biological-parameters-cpcb",
        "Central Pollution Control Board (CPCB)",
    ),
    Dataset(
        "surface-water-quality-manual-physical-parameters-central-water-commission-cwc",
        "Central Water Commission (CWC)",
    ),
    Dataset(
        "surface-water-quality-manual-chemical-parameters-andhra-pradesh-central-water-commission-cwc",
        "Central Water Commission (CWC)",
    ),
    Dataset(
        "surface-water-quality-manual-biological-parameters-cwc",
        "Central Water Commission (CWC)",
    ),
)

_TERRITORY_ALIASES = {
    "andaman and nicobar islands": ("andaman and nicobar islands", "andaman nicobar islands"),
    "dadra and nagar haveli and daman and diu": (
        "dadra and nagar haveli and daman and diu",
        "dadra nagar haveli daman diu",
    ),
    "jammu and kashmir": ("jammu and kashmir", "jammu kashmir"),
    "odisha": ("odisha", "orissa"),
    "puducherry": ("puducherry", "pondicherry"),
}
_NON_MEASUREMENT_COLUMNS = {
    "slno",
    "station",
    "agency",
    "state",
    "statelgdcode",
    "district",
    "districtlgdcode",
    "tehsil",
    "block",
    "village",
    "river",
    "basin",
    "tributary",
    "subtributary",
    "subsubtributary",
    "localriver",
    "latitude",
    "longitude",
    "dataacquisitiontime",
}
_GROUNDWATER_STATION_TERMS = (
    "bore well",
    "borewell",
    "ground water",
    "groundwater",
    "hand pump",
    "handpump",
    "tube well",
    "tubewell",
    "open well",
    "well water",
)


class HistoricalDataError(Exception):
    pass


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    return (
        str(value)
        .replace("Â°C", "°C")
        .replace("Âº", "º")
        .replace("Î¼", "μ")
        .replace("Âµ", "µ")
        .replace("Â ", " ")
        .strip()
    )


def _normalized(value: str) -> str:
    value = value.casefold().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


def _territory_matches(value: str, territory: str) -> bool:
    normalized_value = f" {_normalized(value)} "
    aliases = _TERRITORY_ALIASES.get(
        _normalized(territory), (_normalized(territory),)
    )
    return any(f" {alias} " in normalized_value for alias in aliases)


def _parse_timestamp(value: str) -> datetime | None:
    if not value.strip():
        return None
    normalized_value = value.strip()
    try:
        parsed = datetime.fromisoformat(normalized_value.replace("Z", "+00:00"))
    except ValueError:
        parsed = None
        for date_format in ("%d-%m-%Y %H:%M", "%d-%m-%Y", "%Y-%m-%d %H:%M:%S"):
            try:
                parsed = datetime.strptime(normalized_value, date_format)
                break
            except ValueError:
                continue
        if parsed is None:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=INDIA_TIMEZONE)
    return parsed.astimezone(UTC)


def _as_float(value: str) -> float | None:
    try:
        result = float(value.replace(",", "").strip())
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def _as_coordinate(value: str, minimum: float, maximum: float) -> float | None:
    parsed = _as_float(value)
    return parsed if parsed is not None and minimum <= parsed <= maximum else None


def _month_age(observed_at: datetime, now: datetime) -> int:
    months = (now.year - observed_at.year) * 12 + now.month - observed_at.month
    if now.day < observed_at.day:
        months -= 1
    return max(0, months)


def _age_label(months: int) -> str:
    if months < 1:
        return "less than 1 month old"
    years, remaining_months = divmod(months, 12)
    if years and remaining_months:
        return f"{years} years {remaining_months} months old"
    if years:
        return f"{years} years old"
    return f"{months} months old"


def _period_start(resource_name: str) -> int:
    years = re.findall(r"\b(?:19|20)\d{2}\b", resource_name)
    return int(years[0]) if years else 0


def _parse_csv_resource(
    content: bytes,
    dataset: Dataset,
    package_id: str,
    resource_url: str,
    territory: str,
) -> list[dict[str, Any]]:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("cp1252")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        return []
    headers = {
        re.sub(r"[^a-z0-9]", "", _clean_text(header).casefold()): header
        for header in reader.fieldnames
        if header is not None
    }
    station_header = headers.get("station")
    state_header = headers.get("state")
    time_header = headers.get("dataacquisitiontime")
    if station_header is None or time_header is None:
        return []

    measurements: list[dict[str, Any]] = []
    for row_number, row in enumerate(reader, start=2):
        row_state = _clean_text(row.get(state_header))
        if row_state and not _territory_matches(row_state, territory):
            continue
        station_name = _clean_text(row.get(station_header))
        if not station_name:
            continue
        normalized_station = _normalized(station_name)
        if "well" in normalized_station.split() or any(
            term in normalized_station for term in _GROUNDWATER_STATION_TERMS
        ):
            continue
        observed_at = _parse_timestamp(_clean_text(row.get(time_header)))
        if observed_at is None or observed_at > datetime.now(UTC) + timedelta(minutes=5):
            continue

        latitude = _as_coordinate(
            _clean_text(row.get(headers.get("latitude", ""))), 5, 40
        )
        longitude = _as_coordinate(
            _clean_text(row.get(headers.get("longitude", ""))), 65, 100
        )
        district_value = _clean_text(row.get(headers.get("district", "")))
        district = (
            district_value
            if district_value.casefold() not in {"-", "--", "---", "na", "n/a"}
            else None
        )
        station_identity = "|".join(
            (
                dataset.source_name,
                station_name.casefold(),
                (district or "").casefold(),
                str(latitude),
                str(longitude),
            )
        )
        station_id = "historical-" + hashlib.sha256(
            station_identity.encode("utf-8")
        ).hexdigest()[:16]
        for normalized_header, original_header in headers.items():
            if normalized_header in _NON_MEASUREMENT_COLUMNS:
                continue
            raw_value = _clean_text(row.get(original_header))
            if not raw_value or raw_value.casefold() in {
                "-",
                "--",
                "---",
                "na",
                "n/a",
                "null",
                "nan",
            }:
                continue
            parameter = _clean_text(original_header)
            unit_match = re.search(r"\(([^()]*)\)\s*$", parameter)
            unit = unit_match.group(1).strip() if unit_match else None
            parameter_name = (
                parameter[: unit_match.start()].strip() if unit_match else parameter
            )
            if parameter_name.casefold() == "potential of hydrogen":
                parameter_name = "pH"
                unit = None
            parameter_code = re.sub(
                r"[^a-z0-9]+", "_", parameter_name.casefold()
            ).strip("_")
            observation_id = hashlib.sha256(
                f"{package_id}|{resource_url}|{row_number}|{parameter_code}".encode(
                    "utf-8"
                )
            ).hexdigest()[:24]
            measurements.append(
                {
                    "id": observation_id,
                    "parameter_code": parameter_code,
                    "parameter": parameter_name,
                    "value": _as_float(raw_value),
                    "display_value": raw_value,
                    "unit": unit,
                    "observed_at": observed_at,
                    "source_name": dataset.source_name,
                    "source_url": resource_url,
                    "collection_method": "manual",
                    "_station_id": station_id,
                    "_station_name": station_name,
                    "_district": district,
                    "_latitude": latitude,
                    "_longitude": longitude,
                }
            )
    return measurements


class NwdpHistoricalData:
    def __init__(
        self,
        cache_seconds: int = 21600,
        max_observations: int = 2000,
        client: httpx.Client | None = None,
        max_retries: int = 2,
        retry_backoff_seconds: float = 0.1,
    ) -> None:
        if cache_seconds <= 0:
            raise ValueError("cache_seconds must be greater than zero")
        if max_observations <= 0:
            raise ValueError("max_observations must be greater than zero")
        if max_retries < 0:
            raise ValueError("max_retries must be zero or greater")
        self.cache_seconds = cache_seconds
        self.max_observations = max_observations
        self.max_retries = max_retries
        self.retry_backoff_seconds = retry_backoff_seconds
        self._client = client or httpx.Client(
            timeout=httpx.Timeout(20.0),
            headers={"User-Agent": "HydroNex historical public water data"},
        )
        self._owns_client = client is None
        self._lock = threading.Lock()
        self._fetch_guard = threading.Lock()
        self._snapshots: dict[str, dict[str, Any]] = {}
        self._last_errors: dict[str, str] = {}
        self._catalog_cache: dict[str, tuple[datetime, list[dict[str, Any]]]] = {}

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _get(self, url: str, params: dict[str, str] | None = None) -> httpx.Response:
        for attempt in range(self.max_retries + 1):
            try:
                response = self._client.get(url, params=params)
                response.raise_for_status()
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code < 500 or attempt == self.max_retries:
                    raise
            except httpx.TransportError:
                if attempt == self.max_retries:
                    raise
            else:
                return response
            time.sleep(self.retry_backoff_seconds * (2**attempt))
        raise HistoricalDataError("NWDP did not return a usable response.")

    def _fetch_catalog(self, dataset: Dataset) -> list[dict[str, Any]]:
        with self._lock:
            cached = self._catalog_cache.get(dataset.package_id)
            if (
                cached is not None
                and datetime.now(UTC) - cached[0]
                < timedelta(seconds=self.cache_seconds)
            ):
                return cached[1]
        response = self._get(
            NWDP_API_URL, {"id": dataset.package_id}
        )
        payload = response.json()
        if (
            not isinstance(payload, dict)
            or payload.get("success") is not True
            or not isinstance(payload.get("result"), dict)
            or not isinstance(payload["result"].get("resources"), list)
        ):
            raise HistoricalDataError("NWDP returned an unexpected catalog format.")
        resources = [
            resource
            for resource in payload["result"]["resources"]
            if isinstance(resource, dict)
        ]
        with self._lock:
            self._catalog_cache[dataset.package_id] = (datetime.now(UTC), resources)
        return resources

    def get_available_territories(self) -> list[str]:
        territories: set[str] = set()
        successful_catalogs = 0
        with self._fetch_guard:
            for dataset in DATASETS:
                try:
                    resources = self._fetch_catalog(dataset)
                except (httpx.HTTPError, HistoricalDataError, ValueError):
                    continue
                successful_catalogs += 1
                resource_names = [
                    resource.get("name", "")
                    for resource in resources
                    if str(resource.get("format", "")).casefold() == "csv"
                ]
                territories.update(
                    territory
                    for territory in INDIAN_TERRITORIES
                    if any(
                        isinstance(name, str)
                        and _territory_matches(name, territory)
                        for name in resource_names
                    )
                )
        if successful_catalogs != len(DATASETS):
            raise HistoricalDataError(
                "Public historical water-quality catalogs are temporarily unavailable."
            )
        return sorted(territories)

    def _fetch_resource(self, url: str) -> bytes:
        parsed_url = urlparse(url)
        if parsed_url.scheme != "https" or parsed_url.hostname != "nwdp.nwic.gov.in":
            raise HistoricalDataError("NWDP returned an untrusted resource URL.")
        response = self._get(url)
        if len(response.content) > MAX_CSV_BYTES:
            raise HistoricalDataError("NWDP CSV resource exceeds the size limit.")
        return response.content

    def _fetch_snapshot(self, territory: str) -> dict[str, Any]:
        observations: list[dict[str, Any]] = []
        warnings: list[str] = []
        successful_catalogs = 0

        for dataset in DATASETS:
            try:
                resources = self._fetch_catalog(dataset)
                successful_catalogs += 1
            except (httpx.HTTPError, HistoricalDataError, ValueError):
                warnings.append(f"{dataset.source_name} catalog could not be read.")
                continue

            state_resources = [
                resource
                for resource in resources
                if isinstance(resource.get("name"), str)
                and _territory_matches(resource["name"], territory)
                and str(resource.get("format", "")).casefold() == "csv"
                and isinstance(resource.get("url"), str)
            ]
            state_resources.sort(
                key=lambda resource: _period_start(resource["name"]), reverse=True
            )
            for resource in state_resources:
                try:
                    content = self._fetch_resource(resource["url"])
                    parsed = _parse_csv_resource(
                        content,
                        dataset,
                        dataset.package_id,
                        resource["url"],
                        territory,
                    )
                except (httpx.HTTPError, HistoricalDataError, UnicodeError, csv.Error):
                    warnings.append(
                        f"A {dataset.source_name} CSV resource could not be read."
                    )
                    continue
                if parsed:
                    observations.extend(parsed)
                    break

        if successful_catalogs == 0:
            raise HistoricalDataError(
                "Public historical water-quality catalogs are temporarily unavailable."
            )

        observations.sort(key=lambda item: item["observed_at"], reverse=True)
        truncated = len(observations) > MAX_CACHED_OBSERVATIONS
        observations = observations[:MAX_CACHED_OBSERVATIONS]
        stations: dict[str, dict[str, Any]] = {}
        for observation in observations:
            station_id = observation.pop("_station_id")
            station = stations.setdefault(
                station_id,
                {
                    "id": station_id,
                    "station_code": None,
                    "name": observation.pop("_station_name"),
                    "district": observation.pop("_district"),
                    "territory": territory,
                    "latitude": observation.pop("_latitude"),
                    "longitude": observation.pop("_longitude"),
                    "observations": [],
                },
            )
            observation.pop("_station_name", None)
            observation.pop("_district", None)
            observation.pop("_latitude", None)
            observation.pop("_longitude", None)
            station["observations"].append(observation)
        for station in stations.values():
            station["observations"].sort(
                key=lambda item: item["observed_at"], reverse=True
            )

        return {
            "stations": list(stations.values()),
            "retrieved_at": datetime.now(UTC),
            "truncated": truncated,
            "warnings": sorted(set(warnings)),
        }

    def get_data(
        self,
        territory: str,
        limit: int | None = None,
        parameter: str | None = None,
        city: str | None = None,
        min_age_months: int | None = None,
        max_age_months: int | None = None,
    ) -> dict[str, Any]:
        if territory not in INDIAN_TERRITORIES:
            raise ValueError(f"Unknown Indian state or territory: {territory}")
        effective_limit = self.max_observations if limit is None else limit
        if effective_limit < 1 or effective_limit > self.max_observations:
            raise ValueError(
                f"limit must be between 1 and {self.max_observations}."
            )
        if min_age_months is not None and min_age_months < 0:
            raise ValueError("min_age_months must be zero or greater.")
        if max_age_months is not None and max_age_months < 0:
            raise ValueError("max_age_months must be zero or greater.")
        if (
            min_age_months is not None
            and max_age_months is not None
            and min_age_months > max_age_months
        ):
            raise ValueError("min_age_months cannot exceed max_age_months.")

        with self._lock:
            snapshot = self._snapshots.get(territory)
            cache_is_fresh = (
                snapshot is not None
                and datetime.now(UTC) - snapshot["retrieved_at"]
                < timedelta(seconds=self.cache_seconds)
            )
        if not cache_is_fresh:
            with self._fetch_guard:
                with self._lock:
                    snapshot = self._snapshots.get(territory)
                    cache_is_fresh = (
                        snapshot is not None
                        and datetime.now(UTC) - snapshot["retrieved_at"]
                        < timedelta(seconds=self.cache_seconds)
                    )
                if not cache_is_fresh:
                    try:
                        new_snapshot = self._fetch_snapshot(territory)
                    except (httpx.HTTPError, HistoricalDataError, ValueError) as exc:
                        with self._lock:
                            self._last_errors[territory] = str(exc)
                            snapshot = self._snapshots.get(territory)
                        if snapshot is None:
                            raise HistoricalDataError(str(exc)) from exc
                    else:
                        with self._lock:
                            self._snapshots[territory] = new_snapshot
                            self._last_errors[territory] = ""

        with self._lock:
            snapshot = self._snapshots.get(territory)
            last_error = self._last_errors.get(territory, "")
        if snapshot is None:
            raise HistoricalDataError(
                "Historical water-quality data is not available."
            )

        now = datetime.now(UTC)
        all_observations = sorted(
            (
                (station, observation)
                for station in snapshot["stations"]
                for observation in station["observations"]
            ),
            key=lambda item: item[1]["observed_at"],
            reverse=True,
        )
        normalized_parameter = _normalized(parameter) if parameter else None
        normalized_city = _normalized(city) if city else None
        filtered_observations = [
            (station, observation)
            for station, observation in all_observations
            if (
                normalized_parameter is None
                or _normalized(observation["parameter"]) == normalized_parameter
            )
            and (
                normalized_city is None
                or _normalized(station.get("district") or "") == normalized_city
            )
            and (
                min_age_months is None
                or _month_age(observation["observed_at"], now) >= min_age_months
            )
            and (
                max_age_months is None
                or _month_age(observation["observed_at"], now) <= max_age_months
            )
        ]
        selected_observations = filtered_observations[:effective_limit]
        selected_by_station: dict[str, list[dict[str, Any]]] = {}
        dataset_names: set[str] = set()
        for station, observation in selected_observations:
            age_months = _month_age(observation["observed_at"], now)
            selected_by_station.setdefault(station["id"], []).append(
                {
                    **observation,
                    "age_months": age_months,
                    "age_label": _age_label(age_months),
                }
            )
            dataset_names.add(observation["source_name"])
        stations = [
            {
                **{key: value for key, value in station.items() if key != "observations"},
                "observations": selected_by_station.get(station["id"], []),
            }
            for station in snapshot["stations"]
            if selected_by_station.get(station["id"])
        ]
        latest_observation_at = (
            selected_observations[0][1]["observed_at"]
            if selected_observations
            else None
        )
        warnings = list(snapshot["warnings"])
        if last_error:
            warnings.append(
                "The latest refresh failed; showing the last successful historical snapshot."
            )
        return {
            "source": {
                "name": "NWDP CPCB and CWC manual surface-water records",
                "url": NWDP_BASE_URL,
                "connection_status": "stale-cache"
                if last_error
                else "partial"
                if warnings
                else "connected",
                "retrieved_at": snapshot["retrieved_at"],
                "last_error": last_error or None,
                "warnings": sorted(set(warnings)),
            },
            "coverage": {
                "selected_territory": territory,
                "station_count": len(stations),
                "observation_count": len(selected_observations),
                "matching_observation_count": len(filtered_observations),
                "latest_observation_at": latest_observation_at,
                "truncated": snapshot["truncated"]
                or len(filtered_observations) > effective_limit,
                "source_truncated": snapshot["truncated"],
                "datasets": sorted(dataset_names),
                "historical": True,
                "available_parameters": sorted(
                    {
                        observation["parameter"]
                        for _, observation in all_observations
                    },
                    key=str.casefold,
                ),
                "available_cities": sorted(
                    {
                        station["district"]
                        for station, _ in all_observations
                        if station.get("district")
                    },
                    key=str.casefold,
                ),
                "applied_filters": {
                    "parameter": parameter,
                    "city": city,
                    "min_age_months": min_age_months,
                    "max_age_months": max_age_months,
                },
            },
            "stations": stations,
        }
