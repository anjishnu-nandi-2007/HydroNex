import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchPublicHistory,
  fetchHistoricalPublicMonitoring,
  fetchHistoricalTerritories,
  fetchPublicMonitoring,
  fetchPublicTerritories,
  submitInquiry,
} from './publicMonitoringApi';

const sampleResponse = {
  source: {
    name: 'CPCB RTWQMS',
    url: 'https://example.test/source',
    stations_url: 'https://example.test/stations',
    observations_url: 'https://example.test/observations',
    connection_status: 'connected',
    retrieved_at: '2026-12-18T08:00:00Z',
    last_error: null,
  },
  coverage: {
    selected_territory: null,
    countrywide_station_count: 1,
    countrywide_observation_count: 1,
    covered_territories: ['West Bengal'],
    station_count: 1,
    observation_count: 1,
    skipped_source_records: 0,
    freshness: 'current',
    latest_observation_at: '2026-12-18T07:00:00Z',
    truncated: false,
  },
  stations: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchPublicMonitoring', () => {
  it('requests the countrywide feed and returns the parsed payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(sampleResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchPublicMonitoring(null);

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring'
    );
    expect(result).toEqual(sampleResponse);
  });

  it('encodes a territory filter and forwards the abort signal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(sampleResponse), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await fetchPublicMonitoring('West Bengal', controller.signal);

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring?territory=West+Bengal'
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });

  it('uses the API detail message for unsuccessful responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Upstream feed unavailable.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    await expect(fetchPublicMonitoring(null)).rejects.toThrow(
      'Upstream feed unavailable.'
    );
  });

  it('falls back to an HTTP status message when the error body is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Service unavailable', { status: 502 }))
    );

    await expect(fetchPublicMonitoring(null)).rejects.toThrow(
      'Public monitoring request failed (502).'
    );
  });
});

describe('fetchPublicHistory', () => {
  it('requests station and parameter history with its date range', async () => {
    const history = [
      {
        station_id: 'station-1',
        parameter_code: 'pH',
        parameter: 'pH',
        value: 7.2,
        unit: null,
        observed_at: '2026-12-18T07:00:00Z',
        retrieved_at: '2026-12-18T08:00:00Z',
      },
    ];
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(history), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(
      fetchPublicHistory('station-1', 'pH', 90, controller.signal)
    ).resolves.toEqual(history);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring/history?station_id=station-1&parameter_code=pH&days=90'
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });
});

describe('fetchHistoricalPublicMonitoring', () => {
  it('requests historical records for one territory with a bounded limit', async () => {
    const historicalResponse = {
      source: {
        name: 'NWDP CPCB and CWC manual surface-water records',
        url: 'https://nwdp.nwic.gov.in',
        connection_status: 'connected',
        retrieved_at: '2026-03-01T08:00:00Z',
        last_error: null,
        warnings: [],
      },
      coverage: {
        selected_territory: 'Kerala',
        station_count: 1,
        observation_count: 1,
        matching_observation_count: 1,
        latest_observation_at: '2025-01-01T03:00:00Z',
        truncated: false,
        source_truncated: false,
        datasets: ['Central Pollution Control Board (CPCB)'],
        historical: true,
        available_parameters: ['pH'],
        available_cities: ['Patna'],
        applied_filters: {
          parameter: 'pH',
          city: 'Patna',
          min_age_months: 0,
          max_age_months: 12,
        },
      },
      stations: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(historicalResponse), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(
      fetchHistoricalPublicMonitoring(
        'Kerala',
        controller.signal,
        {
          parameter: 'pH',
          city: 'Patna',
          minAgeMonths: 0,
          maxAgeMonths: 12,
        },
        100
      )
    ).resolves.toEqual(historicalResponse);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring/historical?territory=Kerala&limit=100&parameter=pH&city=Patna&min_age_months=0&max_age_months=12'
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });
});

describe('fetchHistoricalTerritories', () => {
  it('loads the territories with historical datasets', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(['Bihar', 'Kerala']), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(fetchHistoricalTerritories(controller.signal)).resolves.toEqual([
      'Bihar',
      'Kerala',
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring/historical/territories'
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });
});

describe('fetchPublicTerritories', () => {
  it('requests and returns the canonical territory list', async () => {
    const territories = ['Bihar', 'Kerala'];
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(territories), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(fetchPublicTerritories(controller.signal)).resolves.toEqual(
      territories
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://localhost:8000/public-monitoring/territories'
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });

  it('reports an invalid response shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ states: [] }), { status: 200 }))
    );

    await expect(fetchPublicTerritories()).rejects.toThrow(
      'Public monitoring territories response is invalid.'
    );
  });
});

describe('submitInquiry', () => {
  it('posts the inquiry to the backend', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'inquiry-1' }), { status: 201 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const payload = {
      name: 'Asha',
      email: 'asha@example.org',
      organization: null,
      topic: 'Question',
      message: 'A message with enough characters.',
    };

    await expect(submitInquiry(payload)).resolves.toEqual({ id: 'inquiry-1' });
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://localhost:8000/inquiries');
    expect(fetchMock.mock.calls[0][1]).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  });
});
