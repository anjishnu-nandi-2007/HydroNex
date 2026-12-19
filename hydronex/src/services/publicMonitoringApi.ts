import { apiBaseUrl } from './apiConfig';

export interface PublicObservation {
  id: string | null;
  parameter_code: string;
  parameter: string;
  value: number | null;
  unit: string | null;
  observed_at: string;
  freshness: 'current' | 'stale' | 'future-dated';
}

export interface PublicStation {
  id: string;
  station_code: string | null;
  name: string;
  territory: string;
  latitude: number | null;
  longitude: number | null;
  observations: PublicObservation[];
}

export interface PublicMonitoringResponse {
  source: {
    name: string;
    url: string;
    stations_url: string;
    observations_url: string;
    connection_status: 'connected' | 'stale-cache';
    retrieved_at: string;
    last_error: string | null;
  };
  coverage: {
    selected_territory: string | null;
    countrywide_station_count: number;
    countrywide_observation_count: number;
    covered_territories: string[];
    station_count: number;
    observation_count: number;
    skipped_source_records: number;
    freshness: 'current' | 'stale' | 'future-dated' | 'no_data';
    latest_observation_at: string | null;
    truncated: boolean;
  };
  stations: PublicStation[];
}

export interface HistoricalPublicObservation {
  id: string;
  parameter_code: string;
  parameter: string;
  value: number | null;
  display_value: string;
  unit: string | null;
  observed_at: string;
  source_name: string;
  source_url: string;
  collection_method: 'manual';
  age_months: number;
  age_label: string;
}

export interface HistoricalPublicStation {
  id: string;
  station_code: string | null;
  name: string;
  district: string | null;
  territory: string;
  latitude: number | null;
  longitude: number | null;
  observations: HistoricalPublicObservation[];
}

export interface HistoricalMonitoringResponse {
  source: {
    name: string;
    url: string;
    connection_status: 'connected' | 'partial' | 'stale-cache';
    retrieved_at: string;
    last_error: string | null;
    warnings: string[];
  };
  coverage: {
    selected_territory: string;
    station_count: number;
    observation_count: number;
    matching_observation_count: number;
    latest_observation_at: string | null;
    truncated: boolean;
    source_truncated: boolean;
    datasets: string[];
    historical: true;
    available_parameters: string[];
    available_cities: string[];
    applied_filters: {
      parameter: string | null;
      city: string | null;
      min_age_months: number | null;
      max_age_months: number | null;
    };
  };
  stations: HistoricalPublicStation[];
}

export interface HistoricalMonitoringFilters {
  parameter?: string;
  city?: string;
  minAgeMonths?: number;
  maxAgeMonths?: number;
}

export interface PublicHistoryPoint {
  station_id: string;
  parameter_code: string;
  parameter: string;
  value: number | null;
  unit: string | null;
  observed_at: string;
  retrieved_at: string;
}

export interface InquiryPayload {
  name: string;
  email: string;
  organization: string | null;
  topic: string;
  message: string;
}

export async function fetchPublicTerritories(
  signal?: AbortSignal
): Promise<string[]> {
  const response = await fetch(`${apiBaseUrl}/public-monitoring/territories`, {
    signal,
  });
  if (!response.ok) {
    throw new Error(
      await errorDetail(
        response,
        `Public monitoring territories request failed (${response.status}).`
      )
    );
  }
  const territories: unknown = await response.json();
  if (
    !Array.isArray(territories) ||
    !territories.every((territory) => typeof territory === 'string')
  ) {
    throw new Error('Public monitoring territories response is invalid.');
  }
  return territories;
}

export async function fetchHistoricalTerritories(
  signal?: AbortSignal
): Promise<string[]> {
  const response = await fetch(
    `${apiBaseUrl}/public-monitoring/historical/territories`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(
      await errorDetail(
        response,
        `Historical territories request failed (${response.status}).`
      )
    );
  }
  const territories: unknown = await response.json();
  if (
    !Array.isArray(territories) ||
    !territories.every((territory) => typeof territory === 'string')
  ) {
    throw new Error('Historical territories response is invalid.');
  }
  return territories;
}

async function errorDetail(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === 'string') return body.detail;
  } catch {
    // Keep the HTTP status message when the server does not return JSON.
  }
  return fallback;
}

export async function fetchPublicMonitoring(
  territory: string | null,
  signal?: AbortSignal
): Promise<PublicMonitoringResponse> {
  const params = new URLSearchParams();
  if (territory) params.set('territory', territory);
  const query = params.toString();
  const response = await fetch(
    `${apiBaseUrl}/public-monitoring${query ? `?${query}` : ''}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(
      await errorDetail(
        response,
        `Public monitoring request failed (${response.status}).`
      )
    );
  }

  return (await response.json()) as PublicMonitoringResponse;
}

export async function fetchHistoricalPublicMonitoring(
  territory: string,
  signal?: AbortSignal,
  filters: HistoricalMonitoringFilters = {},
  limit?: number
): Promise<HistoricalMonitoringResponse> {
  const params = new URLSearchParams({ territory });
  if (limit !== undefined) params.set('limit', String(limit));
  if (filters.parameter) params.set('parameter', filters.parameter);
  if (filters.city) params.set('city', filters.city);
  if (filters.minAgeMonths !== undefined) {
    params.set('min_age_months', String(filters.minAgeMonths));
  }
  if (filters.maxAgeMonths !== undefined) {
    params.set('max_age_months', String(filters.maxAgeMonths));
  }
  const response = await fetch(
    `${apiBaseUrl}/public-monitoring/historical?${params.toString()}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(
      await errorDetail(
        response,
        `Historical public monitoring request failed (${response.status}).`
      )
    );
  }
  return (await response.json()) as HistoricalMonitoringResponse;
}

export async function fetchPublicHistory(
  stationId: string,
  parameterCode: string,
  days = 30,
  signal?: AbortSignal
): Promise<PublicHistoryPoint[]> {
  const params = new URLSearchParams({
    station_id: stationId,
    parameter_code: parameterCode,
    days: String(days),
  });
  const response = await fetch(
    `${apiBaseUrl}/public-monitoring/history?${params.toString()}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(
      await errorDetail(
        response,
        `Public monitoring history request failed (${response.status}).`
      )
    );
  }
  return (await response.json()) as PublicHistoryPoint[];
}

export async function submitInquiry(payload: InquiryPayload): Promise<{ id: string }> {
  const response = await fetch(`${apiBaseUrl}/inquiries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(
      await errorDetail(response, `Inquiry request failed (${response.status}).`)
    );
  }
  return (await response.json()) as { id: string };
}
