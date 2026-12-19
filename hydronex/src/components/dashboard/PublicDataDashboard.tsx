import React, { useEffect, useMemo, useState } from 'react';
import {
  CircleMarker,
  MapContainer,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Clock3,
  Database,
  MapPin,
  Download,
  RefreshCw,
  Search,
  Star,
  Waves,
} from 'lucide-react';
import { useRouter } from '../../router/useRouter';
import {
  fetchHistoricalTerritories,
  fetchHistoricalPublicMonitoring,
  fetchPublicTerritories,
  fetchPublicHistory,
  fetchPublicMonitoring,
  HistoricalMonitoringResponse,
  PublicHistoryPoint,
  PublicMonitoringResponse,
  PublicObservation,
  PublicStation,
} from '../../services/publicMonitoringApi';

const INDIA_CENTER: [number, number] = [22.9, 79.0];
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const HISTORICAL_AGE_RANGES = {
  all: {},
  '0-6': { minAgeMonths: 0, maxAgeMonths: 6 },
  '0-12': { minAgeMonths: 0, maxAgeMonths: 12 },
  '13-24': { minAgeMonths: 13, maxAgeMonths: 24 },
  '25-36': { minAgeMonths: 25, maxAgeMonths: 36 },
  '37-60': { minAgeMonths: 37, maxAgeMonths: 60 },
  '61+': { minAgeMonths: 61 },
} as const;
type HistoricalAgeRange = keyof typeof HISTORICAL_AGE_RANGES;

type PositionedStation = PublicStation & { latitude: number; longitude: number };

function isHistoricalAgeRange(value: string): value is HistoricalAgeRange {
  return Object.hasOwn(HISTORICAL_AGE_RANGES, value);
}

function formatTimestamp(value: string | null): string {
  if (!value) return 'No observation timestamp';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime())
    ? 'Invalid observation timestamp'
    : timestamp.toLocaleString();
}

function formatObservationValue(observation: PublicObservation): string {
  const value =
    observation.value === null
      ? '—'
      : observation.value.toLocaleString(undefined, { maximumFractionDigits: 3 });
  const unit = observation.unit;
  return unit && unit !== '---' ? `${value} ${unit}` : value;
}

function observationColor(observations: PublicObservation[]): string {
  if (observations.some((observation) => observation.freshness === 'current')) {
    return '#00E5FF';
  }
  return '#FFC247';
}

function formatAgeHours(timestamp: string | null): string {
  if (!timestamp) return 'Unavailable';
  const ageHours = (Date.now() - new Date(timestamp).getTime()) / 3_600_000;
  if (!Number.isFinite(ageHours)) return 'Unavailable';
  if (ageHours < 0) return 'Future-dated';
  return `${ageHours.toFixed(1)} h old`;
}

function isPhObservation(observation: PublicObservation): boolean {
  return /(^|[^a-z])ph([^a-z]|$)/i.test(
    `${observation.parameter} ${observation.parameter_code}`
  );
}

function getSavedStationFavorites(): string[] {
  try {
    const saved = window.localStorage.getItem('hydronex-favorite-stations');
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed)
      ? parsed.filter((stationId): stationId is string => typeof stationId === 'string')
      : [];
  } catch (error) {
    console.warn('Could not read saved HydroNex station favorites.', error);
    return [];
  }
}

function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  const trimmedText = text.trimStart();
  if (
    typeof value === 'string' &&
    ['=', '+', '-', '@'].some((prefix) => trimmedText.startsWith(prefix))
  ) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadObservationsCsv(
  rows: Array<{ station: PublicStation; observation: PublicObservation }>,
  territory: string
): void {
  const headers = [
    'Station',
    'Station code',
    'Territory',
    'Parameter',
    'Parameter code',
    'Value',
    'Unit',
    'Measured at',
    'Freshness',
  ];
  const csvRows = rows.map(({ station, observation }) => [
    station.name,
    station.station_code,
    station.territory,
    observation.parameter,
    observation.parameter_code,
    observation.value,
    observation.unit,
    observation.observed_at,
    observation.freshness,
  ]);
  const csv = [headers, ...csvRows]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `hydronex-observations-${territory || 'india'}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

const PARAMETER_GROUPS = [
  {
    key: 'ph',
    label: 'pH',
    matches: isPhObservation,
  },
  {
    key: 'dissolved-oxygen',
    label: 'Dissolved oxygen',
    matches: (observation: PublicObservation) =>
      /dissolved oxygen|(^|[^a-z])do([^a-z]|$)/i.test(
        `${observation.parameter} ${observation.parameter_code}`
      ),
  },
  {
    key: 'turbidity',
    label: 'Turbidity',
    matches: (observation: PublicObservation) =>
      /turbidity/i.test(`${observation.parameter} ${observation.parameter_code}`),
  },
];

const ObservationTrendChart: React.FC<{
  points: PublicHistoryPoint[];
  parameter: string;
  unit: string | null;
}> = ({ points, parameter, unit }) => {
  const usablePoints = points.filter(
    (point): point is PublicHistoryPoint & { value: number } =>
      point.value !== null && Number.isFinite(point.value)
  );
  if (usablePoints.length < 2) {
    return (
      <div className="rounded-lg border border-dashed border-[#203C58] p-6 text-sm text-[#91A6C2]">
        Trend history is not available yet. At least two distinct CPCB observations are needed;
        repeated snapshots of the same timestamp are ignored.
      </div>
    );
  }

  const values = usablePoints.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const rawRange = max - min;
  const paddingValue = rawRange === 0 ? Math.abs(min) * 0.05 || 1 : rawRange * 0.05;
  const axisMin = min - paddingValue;
  const axisMax = max + paddingValue;
  const axisRange = axisMax - axisMin;
  const width = 760;
  const height = 260;
  const leftPadding = 76;
  const rightPadding = 20;
  const topPadding = 16;
  const bottomPadding = 32;
  const coordinates = usablePoints.map((point, index) => {
    const x =
      leftPadding +
      (index / (usablePoints.length - 1)) * (width - leftPadding - rightPadding);
    const y =
      height -
      bottomPadding -
      ((point.value - axisMin) / axisRange) * (height - topPadding - bottomPadding);
    return { x, y };
  });
  const polyline = coordinates.map(({ x, y }) => `${x},${y}`).join(' ');

  return (
    <div className="rounded-lg border border-[#203C58] bg-[#091426] p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#91A6C2]">
        <span>{parameter} · stored CPCB observations</span>
        <span>
          {min.toLocaleString(undefined, { maximumFractionDigits: 3 })}–{' '}
          {max.toLocaleString(undefined, { maximumFractionDigits: 3 })}
          {unit && unit !== '---' ? ` ${unit}` : ''}
        </span>
      </div>
      <svg
        role="img"
        aria-label={`${parameter} measurements over time, ${usablePoints.length} observations`}
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full"
        preserveAspectRatio="none"
      >
        {[0, 1, 2, 3].map((line) => {
          const ratio = line / 3;
          const y = topPadding + ratio * (height - topPadding - bottomPadding);
          const tickValue = axisMax - ratio * axisRange;
          return (
            <g key={line}>
              <line
                x1={leftPadding}
                x2={width - rightPadding}
                y1={y}
                y2={y}
                stroke="#203C58"
                strokeDasharray="4 5"
              />
              <text
                x={leftPadding - 8}
                y={y + 4}
                fill="#91A6C2"
                fontSize="11"
                textAnchor="end"
              >
                {tickValue.toLocaleString(undefined, { maximumFractionDigits: 3 })}
              </text>
            </g>
          );
        })}
        <text
          x="12"
          y={height / 2}
          fill="#91A6C2"
          fontSize="11"
          textAnchor="middle"
          transform={`rotate(-90 12 ${height / 2})`}
        >
          {parameter}{unit && unit !== '---' ? ` (${unit})` : ''}
        </text>
        <polyline
          points={polyline}
          fill="none"
          stroke="#00E5FF"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {coordinates.map(({ x, y }, index) => (
          <circle key={`${usablePoints[index].observed_at}-${index}`} cx={x} cy={y} r="4" fill="#00E5FF">
            <title>
              {usablePoints[index].value} · {formatTimestamp(usablePoints[index].observed_at)}
            </title>
          </circle>
        ))}
      </svg>
      <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[#91A6C2]">
        <span>Measurement time (local)</span>
        <span>
          First measurement: {formatTimestamp(usablePoints[0].observed_at)}
        </span>
        <span className="text-right">
          Latest measurement: {formatTimestamp(usablePoints[usablePoints.length - 1].observed_at)}
        </span>
      </div>
      <details className="mt-3 border-t border-[#203C58] pt-3">
        <summary className="cursor-pointer text-xs text-[#00E5FF]">
          View exact observations
        </summary>
        <div className="mt-3 max-h-64 overflow-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{parameter} stored observations</caption>
            <thead className="sticky top-0 bg-[#091426] text-[#91A6C2]">
              <tr>
                <th scope="col" className="px-3 py-2">Measured at</th>
                <th scope="col" className="px-3 py-2">Value{unit && unit !== '---' ? ` (${unit})` : ''}</th>
              </tr>
            </thead>
            <tbody>
              {usablePoints.map((point) => (
                <tr key={`${point.station_id}-${point.parameter_code}-${point.observed_at}`}>
                  <td className="border-t border-[#203C58]/70 px-3 py-2">
                    {formatTimestamp(point.observed_at)}
                  </td>
                  <td className="border-t border-[#203C58]/70 px-3 py-2 font-mono-num">
                    {point.value.toLocaleString(undefined, { maximumFractionDigits: 6 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
};

const MapStationLayer: React.FC<{ stations: PublicStation[] }> = ({ stations }) => {
  const map = useMap();
  const positionedStations = useMemo(
    () =>
      stations.filter(
        (station): station is PositionedStation =>
          station.latitude !== null && station.longitude !== null
      ),
    [stations]
  );

  useEffect(() => {
    if (positionedStations.length === 0) return;
    const bounds = positionedStations.map(
      (station) => [station.latitude, station.longitude] as [number, number]
    );
    if (bounds.length === 1) {
      map.flyTo(bounds[0], 8, { duration: 0.6 });
    } else {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 8 });
    }
  }, [map, positionedStations]);

  return (
    <>
      {positionedStations.map((station) => (
        <CircleMarker
          key={station.id}
          center={[station.latitude, station.longitude]}
          radius={7}
          pathOptions={{
            color: '#06101e',
            weight: 2,
            fillColor: observationColor(station.observations),
            fillOpacity: 0.95,
          }}
        >
          <Popup>
            <div className="min-w-[220px] space-y-2 text-[#111827]">
              <strong className="block">{station.name}</strong>
              <span className="block text-xs">{station.territory}</span>
              <div className="space-y-1">
                {station.observations.slice(0, 5).map((observation) => (
                  <div key={`${station.id}-${observation.parameter_code}`}>
                    {observation.parameter}: {observation.value ?? '—'}
                    {observation.unit && observation.unit !== '---'
                      ? ` ${observation.unit}`
                      : ''}
                  </div>
                ))}
              </div>
              <span className="block text-xs">
                Latest measurement: {formatTimestamp(station.observations[0]?.observed_at ?? null)}
              </span>
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </>
  );
};

const SummaryCard: React.FC<{
  label: string;
  value: string;
  detail: string;
  Icon: React.FC<{ className?: string }>;
}> = ({ label, value, detail, Icon }) => (
  <div className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-5">
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-[#91A6C2]">{label}</span>
      <Icon className="h-4 w-4 text-[#00E5FF]" />
    </div>
    <div className="mt-3 font-mono-num text-2xl font-bold text-[#F2F7FF]">{value}</div>
    <div className="mt-1 text-xs text-[#91A6C2]">{detail}</div>
  </div>
);

export const PublicDataDashboard: React.FC = () => {
  const { navigate } = useRouter();
  const [territory, setTerritory] = useState('');
  const [territoryResult, setTerritoryResult] = useState<{
    territories?: string[];
    error?: string;
  }>({});
  const [historicalTerritoriesResult, setHistoricalTerritoriesResult] = useState<{
    territories?: string[];
    error?: string;
  }>({});
  const [selectedStationId, setSelectedStationId] = useState('');
  const [selectedParameterCode, setSelectedParameterCode] = useState('');
  const [stationSearch, setStationSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoriteStationIds, setFavoriteStationIds] = useState<string[]>(
    getSavedStationFavorites
  );
  const [historyDays, setHistoryDays] = useState(90);
  const [historicalParameter, setHistoricalParameter] = useState('');
  const [historicalCity, setHistoricalCity] = useState('');
  const [historicalAgeRange, setHistoricalAgeRange] =
    useState<HistoricalAgeRange>('all');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [monitoringResult, setMonitoringResult] = useState<{
    key: string;
    data?: PublicMonitoringResponse;
    error?: string;
  }>({ key: '' });
  const requestKey = `${territory || 'all'}:${refreshVersion}`;
  const data =
    monitoringResult.key === requestKey ? monitoringResult.data ?? null : null;
  const error =
    monitoringResult.key === requestKey ? monitoringResult.error ?? null : null;
  const loading = monitoringResult.key !== requestKey;
  const historicalFilters = useMemo(() => {
    const ageFilter = HISTORICAL_AGE_RANGES[historicalAgeRange];
    return {
      ...(historicalParameter ? { parameter: historicalParameter } : {}),
      ...(historicalCity ? { city: historicalCity } : {}),
      ...ageFilter,
    };
  }, [historicalAgeRange, historicalCity, historicalParameter]);
  const historicalRequestKey = [
    territory,
    refreshVersion,
    historicalParameter,
    historicalCity,
    historicalAgeRange,
  ].join(':');
  const [historicalResult, setHistoricalResult] = useState<{
    key: string;
    data?: HistoricalMonitoringResponse;
    error?: string;
  }>({ key: '' });
  const historicalData =
    historicalResult.key === historicalRequestKey
      ? historicalResult.data ?? null
      : null;
  const historicalError =
    historicalResult.key === historicalRequestKey
      ? historicalResult.error ?? null
      : null;
  const historicalLoading =
    Boolean(territory && data?.coverage.observation_count === 0) &&
    historicalResult.key !== historicalRequestKey;
  const showHistorical =
    Boolean(territory && data?.coverage.observation_count === 0);
  const territoryListLoading =
    territoryResult.territories === undefined && territoryResult.error === undefined;
  const liveCoveredTerritories =
    monitoringResult.data?.coverage.covered_territories;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchPublicTerritories(controller.signal)
      .then((response) => {
        if (active) setTerritoryResult({ territories: response });
      })
      .catch((requestError: unknown) => {
        if (
          active &&
          !(requestError instanceof DOMException && requestError.name === 'AbortError')
        ) {
          setTerritoryResult({
            error:
              requestError instanceof Error
                ? requestError.message
                : 'Unable to load Indian territories.',
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchHistoricalTerritories(controller.signal)
      .then((response) => {
        if (active) setHistoricalTerritoriesResult({ territories: response });
      })
      .catch((requestError: unknown) => {
        if (
          active &&
          !(requestError instanceof DOMException && requestError.name === 'AbortError')
        ) {
          setHistoricalTerritoriesResult({
            error:
              requestError instanceof Error
                ? requestError.message
                : 'Unable to load historical coverage.',
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchPublicMonitoring(territory || null, controller.signal)
      .then((response) => {
        if (active) setMonitoringResult({ key: requestKey, data: response });
      })
      .catch((requestError: unknown) => {
        if (active && !(requestError instanceof DOMException && requestError.name === 'AbortError')) {
          setMonitoringResult({
            key: requestKey,
            error:
              requestError instanceof Error
                ? requestError.message
                : 'Unable to load public monitoring data.',
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [territory, refreshVersion, requestKey]);

  useEffect(() => {
    if (!territory || !data || data.coverage.observation_count > 0) return;
    const controller = new AbortController();
    let active = true;
    fetchHistoricalPublicMonitoring(
      territory,
      controller.signal,
      historicalFilters
    )
      .then((response) => {
        if (active) {
          setHistoricalResult({ key: historicalRequestKey, data: response });
        }
      })
      .catch((requestError: unknown) => {
        if (
          active &&
          !(requestError instanceof DOMException && requestError.name === 'AbortError')
        ) {
          setHistoricalResult({
            key: historicalRequestKey,
            error:
              requestError instanceof Error
                ? requestError.message
                : 'Unable to load historical public monitoring data.',
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [data, historicalFilters, historicalRequestKey, requestKey, territory]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setRefreshVersion((version) => version + 1),
      REFRESH_INTERVAL_MS
    );
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'hydronex-favorite-stations',
        JSON.stringify(favoriteStationIds)
      );
    } catch (error) {
      console.warn('Could not save HydroNex station favorites.', error);
    }
  }, [favoriteStationIds]);

  const observations = useMemo(
    () =>
      (data?.stations ?? [])
        .flatMap((station) =>
          station.observations.map((observation) => ({ station, observation }))
        )
        .sort(
          (left, right) =>
            new Date(right.observation.observed_at).getTime() -
            new Date(left.observation.observed_at).getTime()
        ),
    [data]
  );
  const coveredTerritoryCount = data?.coverage.covered_territories.length ?? 0;
  const territoryOptions = useMemo(() => {
    const territories = territoryResult.territories ?? [];
    const covered = new Set(liveCoveredTerritories ?? []);
    const historical = new Set(
      historicalTerritoriesResult.territories ?? []
    );
    return [
      ...territories.filter((name) => covered.has(name)),
      ...territories.filter((name) => !covered.has(name) && historical.has(name)),
      ...territories.filter((name) => !covered.has(name) && !historical.has(name)),
    ];
  }, [
    liveCoveredTerritories,
    historicalTerritoriesResult.territories,
    territoryResult.territories,
  ]);
  const historicalOptions =
    historicalResult.data?.coverage.selected_territory === territory
      ? historicalResult.data.coverage
      : null;
  const historicalAvailableParameters =
    historicalOptions?.available_parameters ?? [];
  const historicalAvailableCities = historicalOptions?.available_cities ?? [];
  const connectionIsStale = data?.source.connection_status === 'stale-cache';
  const phAlerts = useMemo(
    () =>
      (data?.stations ?? []).flatMap((station) => {
        const observation = station.observations.find(isPhObservation);
        if (
          !observation ||
          observation.value === null ||
          (observation.value >= 6.5 && observation.value <= 8.5)
        ) {
          return [];
        }
        return [{ station, observation }];
      }),
    [data]
  );
  const filteredStations = useMemo(() => {
    const normalizedSearch = stationSearch.trim().toLocaleLowerCase();
    return (data?.stations ?? []).filter((station) => {
      if (favoritesOnly && !favoriteStationIds.includes(station.id)) return false;
      if (!normalizedSearch) return true;
      return `${station.name} ${station.station_code ?? ''} ${station.territory}`
        .toLocaleLowerCase()
        .includes(normalizedSearch);
    });
  }, [data?.stations, favoriteStationIds, favoritesOnly, stationSearch]);
  const selectedStation =
    filteredStations.find((station) => station.id === selectedStationId) ??
    filteredStations[0] ??
    null;
  const firstWaterQualityObservation = selectedStation?.observations.find(
    (observation) => PARAMETER_GROUPS.some((group) => group.matches(observation))
  );
  const selectedObservation =
    selectedStation?.observations.find(
      (observation) => observation.parameter_code === selectedParameterCode
    ) ??
    firstWaterQualityObservation ??
    selectedStation?.observations[0];
  const activeParameterCode = selectedObservation?.parameter_code ?? '';
  const historyKey =
    selectedStation && activeParameterCode
      ? `${selectedStation.id}:${activeParameterCode}:${historyDays}:${refreshVersion}`
      : '';
  const [historyResult, setHistoryResult] = useState<{
    key: string;
    points?: PublicHistoryPoint[];
    error?: string;
  }>({ key: '' });

  useEffect(() => {
    if (!selectedStation || !activeParameterCode || !historyKey) return;
    const controller = new AbortController();
    let active = true;
    fetchPublicHistory(
      selectedStation.id,
      activeParameterCode,
      historyDays,
      controller.signal
    )
      .then((points) => {
        if (active) setHistoryResult({ key: historyKey, points });
      })
      .catch((requestError: unknown) => {
        if (active && !(requestError instanceof DOMException && requestError.name === 'AbortError')) {
          setHistoryResult({
            key: historyKey,
            error:
              requestError instanceof Error
                ? requestError.message
                : 'Unable to load measurement history.',
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedStation, activeParameterCode, historyDays, historyKey]);

  const toggleFavorite = (stationId: string) => {
    setFavoriteStationIds((current) =>
      current.includes(stationId)
        ? current.filter((favoriteId) => favoriteId !== stationId)
        : [...current, stationId]
    );
  };

  const historyPoints =
    historyResult.key === historyKey ? historyResult.points ?? [] : [];
  const historyError =
    historyResult.key === historyKey ? historyResult.error ?? null : null;
  const historyLoading =
    Boolean(historyKey) && historyResult.key !== historyKey;
  const residualChlorine = selectedStation?.observations.find((observation) =>
    /residual chlorine|free chlorine|chlorine residual/i.test(
      `${observation.parameter} ${observation.parameter_code}`
    )
  );
  const territorySummaries = useMemo(() => {
    const grouped = new Map<string, PublicStation[]>();
    for (const station of data?.stations ?? []) {
      grouped.set(station.territory, [
        ...(grouped.get(station.territory) ?? []),
        station,
      ]);
    }
    return [...grouped.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, stations]) => ({
        name,
        stations,
        parameters: PARAMETER_GROUPS.map((group) => {
          const reports = stations.flatMap((station) => {
            const observation = station.observations.find(group.matches);
            return observation?.value === null || !observation
              ? []
              : [
                  {
                    value: observation.value,
                    unit:
                      observation.unit && observation.unit !== '---'
                        ? observation.unit
                        : '',
                  },
                ];
          });
          const values = reports.map((report) => report.value);
          const units = [...new Set(reports.map((report) => report.unit))];
          const mixedUnits = units.length > 1;
          return {
            ...group,
            values,
            unit: units.length === 1 ? units[0] : '',
            mixedUnits,
            average:
              values.length > 0 && !mixedUnits
                ? values.reduce((total, value) => total + value, 0) / values.length
                : null,
            min: values.length > 0 && !mixedUnits ? Math.min(...values) : null,
            max: values.length > 0 && !mixedUnits ? Math.max(...values) : null,
          };
        }),
      }));
  }, [data]);

  return (
    <main className="min-h-screen bg-[#050816] text-[#F2F7FF]">
      <header className="border-b border-[#203C58] bg-[#070E1F]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Waves className="h-7 w-7 text-[#00E5FF]" />
            <div>
              <div className="font-display text-lg font-bold">
                Hydro<span className="text-[#00E5FF]">Nex</span>
              </div>
            <div className="text-xs text-[#91A6C2]">Public river-monitoring observations</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="territory-select" className="text-xs text-[#91A6C2]">
              Monitoring area
            </label>
            <select
              id="territory-select"
              value={territory}
              disabled={territoryListLoading || Boolean(territoryResult.error)}
              onChange={(event) => {
                setHistoricalParameter('');
                setHistoricalCity('');
                setHistoricalAgeRange('all');
                setTerritory(event.target.value);
              }}
              className="max-w-[260px] rounded-lg border border-[#203C58] bg-[#091426] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
            >
              <option value="">All India</option>
              {territoryOptions.map((name) => {
                const hasLiveData = liveCoveredTerritories?.includes(name) ?? false;
                const hasHistoricalData =
                  historicalTerritoriesResult.territories?.includes(name) ?? false;
                const status = !liveCoveredTerritories
                  ? 'checking'
                  : hasLiveData
                    ? 'CPCB live'
                    : hasHistoricalData
                    ? 'historical data'
                      : historicalTerritoriesResult.error
                        ? 'coverage unknown'
                        : historicalTerritoriesResult.territories
                          ? 'no known feed'
                          : 'checking';
                return (
                  <option key={name} value={name}>
                    {name} · {status}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={() => setRefreshVersion((version) => version + 1)}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-[#203C58] bg-[#0D1B2E] px-3 py-2 text-sm text-[#C7D6EA] hover:border-[#00E5FF]/70 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-[#91A6C2] hover:text-[#F2F7FF]"
            >
              <ArrowLeft className="h-4 w-4" />
              Website
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-7 sm:px-6 lg:px-8">
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
              <Activity className="h-4 w-4" />
              CPCB RTWQMS public feed
            </div>
            <h1 className="font-display text-2xl font-bold sm:text-3xl">River monitoring</h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#91A6C2]">
              Latest published observations, including water-quality parameters, from CPCB
              monitoring stations. Measurement time comes from the source and is separate from
              API retrieval time.
            </p>
          </div>
          {data && (
            <a
              href={data.source.url}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[#00E5FF] underline underline-offset-4"
            >
              Open CPCB source
            </a>
          )}
        </section>

        {territoryResult.error && (
          <div
            id="territory-load-error"
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-[#FF416C]/50 bg-[#FF416C]/10 p-4 text-sm"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF416C]" />
            <div>
              <div className="font-semibold text-[#F2F7FF]">Territory list unavailable</div>
              <div className="mt-1 text-[#C7D6EA]">
                {territoryResult.error} The area selector cannot list covered and no-feed
                territories until this API request succeeds.
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-[#FF416C]/50 bg-[#FF416C]/10 p-4 text-sm">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF416C]" />
            <div>
              <div className="font-semibold text-[#F2F7FF]">Public data unavailable</div>
              <div className="mt-1 text-[#C7D6EA]">{error}</div>
              <div className="mt-2 text-xs text-[#91A6C2]">
                Start FastAPI at http://localhost:8000, or set VITE_API_BASE_URL to your API
                address.
              </div>
            </div>
          </div>
        )}

        {loading && !data && !error && (
          <div role="status" className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-4 text-sm text-[#C7D6EA]">
            Fetching the latest available CPCB public response…
          </div>
        )}

        {connectionIsStale && data && (
          <div className="rounded-xl border border-[#FFC247]/50 bg-[#FFC247]/10 p-4 text-sm text-[#F2F7FF]">
            CPCB could not be refreshed. Showing the last response retrieved at{' '}
            {formatTimestamp(data.source.retrieved_at)}; its measurements may be older.
            {data.source.last_error && (
              <span className="block pt-1 text-xs text-[#C7D6EA]">
                {data.source.last_error}
              </span>
            )}
          </div>
        )}

        {data && phAlerts.length > 0 && (
          <section
            aria-label="Raw pH data flags"
            aria-live="polite"
            className="rounded-xl border border-[#FFC247]/50 bg-[#FFC247]/10 p-4"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FFC247]" />
              <div className="min-w-0">
                <h2 className="font-semibold text-[#F2F7FF]">
                  Raw pH data flags — not safety ratings
                </h2>
                <p className="mt-1 text-xs text-[#C7D6EA]">
                  Latest published pH outside the displayed 6.5–8.5 range:
                </p>
                <ul className="mt-3 space-y-2 text-sm text-[#F2F7FF]">
                  {phAlerts.map(({ station, observation }) => (
                    <li key={`${station.id}-${observation.parameter_code}`}>
                      <strong>{station.name}</strong> · {station.territory}:{' '}
                      {formatObservationValue(observation)} at{' '}
                      {formatTimestamp(observation.observed_at)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {data && (
          <>
            {data.coverage.truncated && (
              <p className="text-xs text-[#FFC247]" role="status">
                This response is limited to {data.coverage.observation_count.toLocaleString()}{' '}
                observations. Narrow the selected territory to see more detail.
              </p>
            )}

            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                label="Stations in selection"
                value={data.coverage.station_count.toLocaleString()}
                detail={
                  territory
                    ? `${territory} source coverage`
                    : `${data.coverage.countrywide_station_count.toLocaleString()} in feed`
                }
                Icon={MapPin}
              />
              <SummaryCard
                label="Published observations"
                value={data.coverage.observation_count.toLocaleString()}
                detail="Rows returned by CPCB source"
                Icon={Database}
              />
              <SummaryCard
                label="Territories covered"
                value={`${coveredTerritoryCount} / 36`}
                detail="Coverage in this CPCB feed snapshot"
                Icon={Waves}
              />
              <SummaryCard
                label="Latest measurement"
                value={data.coverage.freshness.replace('-', ' ')}
                detail={`${formatAgeHours(data.coverage.latest_observation_at)} · ${formatTimestamp(data.coverage.latest_observation_at)}`}
                Icon={Clock3}
              />
            </section>

            <section
              aria-label="Data quality"
              className="grid gap-3 rounded-xl border border-[#203C58] bg-[#091426] p-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <div>
                <div className="text-[11px] uppercase tracking-wide text-[#91A6C2]">
                  Skipped source records
                </div>
                <div className="mt-1 text-sm font-semibold text-[#F2F7FF]">
                  {data.coverage.skipped_source_records.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-[#91A6C2]">
                  Source retrieval time
                </div>
                <div className="mt-1 text-sm font-semibold text-[#F2F7FF]">
                  {formatTimestamp(data.source.retrieved_at)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-[#91A6C2]">
                  Latest measurement age
                </div>
                <div className="mt-1 text-sm font-semibold text-[#F2F7FF]">
                  {formatAgeHours(data.coverage.latest_observation_at)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-[#91A6C2]">
                  Measurement status
                </div>
                <div className={`mt-1 text-sm font-semibold ${data.coverage.freshness === 'stale' ? 'text-[#FFC247]' : 'text-[#00E5FF]'}`}>
                  {data.coverage.freshness.replace('-', ' ')}
                  {connectionIsStale ? ' · source refresh failed' : ''}
                </div>
              </div>
            </section>

            {territorySummaries.length > 0 && (
              <section className="space-y-4">
                <details className="rounded-xl border border-[#203C58] bg-[#091426]">
                  <summary className="cursor-pointer p-4 font-display text-sm font-semibold text-[#F2F7FF]">
                    Territory parameter summaries
                    <span className="ml-2 font-sans text-xs font-normal text-[#91A6C2]">
                      {territorySummaries.length} {territorySummaries.length === 1 ? 'territory' : 'territories'}
                    </span>
                  </summary>
                  <div className="space-y-4 border-t border-[#203C58] p-4">
                    <p className="text-xs text-[#91A6C2]">
                      Raw values from the current CPCB response, not a water-quality or safety
                      rating. Null values are excluded.
                    </p>
                    <div className="grid gap-4 xl:grid-cols-2">
                      {territorySummaries.map((summary) => (
                        <article
                          key={summary.name}
                          className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-4"
                        >
                          <h3 className="font-display text-sm font-semibold">
                            {summary.name}
                            <span className="ml-2 text-xs font-normal text-[#91A6C2]">
                              {summary.stations.length} stations
                            </span>
                          </h3>
                          <div className="mt-3 grid gap-3 sm:grid-cols-3">
                            {summary.parameters.map((parameter) => (
                              <div
                                key={parameter.key}
                                className="rounded-lg border border-[#203C58]/80 bg-[#091426] p-3"
                              >
                                <div className="text-xs text-[#91A6C2]">{parameter.label}</div>
                                {parameter.mixedUnits ? (
                                  <div className="mt-2 text-sm text-[#91A6C2]">
                                    Units differ; aggregate omitted
                                  </div>
                                ) : parameter.average === null ? (
                                  <div className="mt-2 text-sm text-[#91A6C2]">No source values</div>
                                ) : (
                                  <>
                                    <div className="mt-2 text-sm font-semibold text-[#F2F7FF]">
                                      Avg {parameter.average.toLocaleString(undefined, { maximumFractionDigits: 3 })}
                                      {parameter.unit ? ` ${parameter.unit}` : ''}
                                    </div>
                                    <div className="mt-1 text-[11px] text-[#91A6C2]">
                                      Min {parameter.min?.toLocaleString(undefined, { maximumFractionDigits: 3 })} · Max {parameter.max?.toLocaleString(undefined, { maximumFractionDigits: 3 })}
                                      {parameter.unit ? ` ${parameter.unit}` : ''}
                                    </div>
                                  </>
                                )}
                                <div className="mt-1 text-[11px] text-[#91A6C2]">
                                  {parameter.values.length} of {summary.stations.length} stations
                                </div>
                              </div>
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                </details>
              </section>
            )}

            {data.stations.length > 0 && !selectedStation && (
              <div role="status" className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-5 text-sm text-[#C7D6EA]">
                No stations match these search and favorite filters. Clear the search or turn off
                favorites-only to see stations.
              </div>
            )}

            {data.stations.length > 0 && selectedStation && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Station measurements</h2>
                    <p className="mt-1 text-xs text-[#91A6C2]">
                      Individual values exactly as published for a selected river station.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1 text-xs text-[#91A6C2]">
                      Search stations
                      <span className="flex items-center gap-2 rounded-lg border border-[#203C58] bg-[#091426] px-3">
                        <Search aria-hidden="true" className="h-4 w-4 text-[#91A6C2]" />
                        <input
                          type="search"
                          value={stationSearch}
                          onChange={(event) => setStationSearch(event.target.value)}
                          placeholder="Name, code, or area"
                          className="w-44 bg-transparent py-2 text-sm text-[#F2F7FF] outline-none placeholder:text-[#91A6C2]"
                        />
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-pressed={favoritesOnly}
                      onClick={() => setFavoritesOnly((enabled) => !enabled)}
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        favoritesOnly
                          ? 'border-[#00E5FF] text-[#00E5FF]'
                          : 'border-[#203C58] text-[#C7D6EA]'
                      }`}
                    >
                      Favorites only
                    </button>
                    <button
                      type="button"
                      aria-pressed={favoriteStationIds.includes(selectedStation.id)}
                      aria-label={
                        favoriteStationIds.includes(selectedStation.id)
                          ? 'Remove selected station from favorites'
                          : 'Add selected station to favorites'
                      }
                      onClick={() => toggleFavorite(selectedStation.id)}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#203C58] px-3 py-2 text-sm text-[#C7D6EA]"
                    >
                      <Star
                        aria-hidden="true"
                        className={`h-4 w-4 ${
                          favoriteStationIds.includes(selectedStation.id)
                            ? 'fill-[#FFC247] text-[#FFC247]'
                            : ''
                        }`}
                      />
                      {favoriteStationIds.includes(selectedStation.id) ? 'Favorited' : 'Favorite'}
                    </button>
                    <label className="flex flex-col gap-1 text-xs text-[#91A6C2]">
                      Station ({filteredStations.length})
                      <select
                        value={selectedStation.id}
                        onChange={(event) => setSelectedStationId(event.target.value)}
                        className="min-w-[240px] max-w-full rounded-lg border border-[#203C58] bg-[#091426] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                      >
                        {filteredStations.map((station) => (
                          <option key={station.id} value={station.id}>
                            {station.name} · {station.territory}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                    <div className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-5">
                      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                        <div>
                          <h3 className="font-display font-semibold">
                            Water-quality and source-parameter trends
                          </h3>
                          <p className="mt-1 text-xs text-[#91A6C2]">
                            History is built from successful source snapshots. Values remain as
                            published and are not a safety assessment.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-3">
                          <label className="flex flex-col gap-1 text-xs text-[#91A6C2]">
                            Parameter
                            <select
                              value={activeParameterCode}
                              onChange={(event) => setSelectedParameterCode(event.target.value)}
                              className="min-w-[220px] rounded-lg border border-[#203C58] bg-[#091426] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                            >
                              {selectedStation.observations.map((observation) => (
                                <option key={observation.parameter_code} value={observation.parameter_code}>
                                  {observation.parameter}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1 text-xs text-[#91A6C2]">
                            History window
                            <select
                              value={historyDays}
                              onChange={(event) => setHistoryDays(Number(event.target.value))}
                              className="rounded-lg border border-[#203C58] bg-[#091426] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                            >
                              <option value={30}>Last 30 days</option>
                              <option value={90}>Last 90 days</option>
                              <option value={365}>Last year</option>
                            </select>
                          </label>
                        </div>
                      </div>
                      {historyError ? (
                        <div role="alert" className="rounded-lg border border-[#FF416C]/40 p-4 text-sm text-[#FF8AA5]">
                          {historyError}
                        </div>
                      ) : historyLoading ? (
                        <div role="status" className="rounded-lg border border-[#203C58] p-4 text-sm text-[#91A6C2]">
                          Loading stored observations…
                        </div>
                      ) : (
                        <ObservationTrendChart
                          points={historyPoints}
                          parameter={selectedObservation?.parameter ?? 'Selected parameter'}
                          unit={selectedObservation?.unit ?? null}
                        />
                      )}
                    </div>

                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {selectedStation.observations.map((observation) => (
                    <div
                      key={`${selectedStation.id}-${observation.parameter_code}`}
                      className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-5"
                    >
                      <div className="text-xs text-[#91A6C2]">{observation.parameter}</div>
                      <div className="mt-3 font-mono-num text-2xl font-bold text-[#F2F7FF]">
                        {formatObservationValue(observation)}
                      </div>
                      <div className="mt-2 text-[11px] text-[#91A6C2]">
                        {formatTimestamp(observation.observed_at)}
                      </div>
                      <div className="mt-1 text-[11px] capitalize text-[#00E5FF]">
                        {observation.freshness}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-4 text-xs leading-relaxed text-[#C7D6EA]">
                    <strong className="text-[#F2F7FF]">Residual chlorine:</strong>{' '}
                    {residualChlorine
                      ? `${formatObservationValue(residualChlorine)} at ${formatTimestamp(residualChlorine.observed_at)}.`
                      : 'Not published for this station in the current CPCB response. Chloride is a different measurement and is not shown as chlorine.'}
                  </div>
                  <div className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-4 text-xs leading-relaxed text-[#C7D6EA]">
                    <strong className="text-[#F2F7FF]">Municipal pipe pressure:</strong> not
                    available from this river-monitoring source. River level/stage and depth, when
                    published, are not pipeline pressure measurements.
                  </div>
                </div>
              </section>
            )}

            {territory && data.coverage.observation_count === 0 && (
              <div className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-5 text-sm text-[#C7D6EA]">
                The current CPCB response has no observations for{' '}
                <strong className="text-[#F2F7FF]">{territory}</strong>. Historical manual
                measurements, when available, are shown separately below and are never treated
                as live data.
              </div>
            )}

            {showHistorical && (
              <section
                aria-label="Historical water-quality measurements"
                className="space-y-4 rounded-xl border border-[#FFC247]/50 bg-[#0D1B2E] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#FFC247]">
                      Historical only · not live
                    </div>
                    <h2 className="mt-1 font-display text-lg font-semibold">
                      Manual surface-water measurements · {territory}
                    </h2>
                    <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[#C7D6EA]">
                      These are dated CPCB/CWC records published through NWDP, not current sensor
                      readings. Each age is calculated from its measurement date. Manual sampling
                      dates may differ from the date a dataset was uploaded.
                    </p>
                  </div>
                  {historicalData && (
                    <a
                      href={historicalData.source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-[#00E5FF] underline underline-offset-4"
                    >
                      Open NWDP catalog
                    </a>
                  )}
                </div>

                {historicalLoading && (
                  <div role="status" className="rounded-lg border border-[#203C58] p-4 text-sm text-[#91A6C2]">
                    Checking dated public records for {territory}…
                  </div>
                )}
                {historicalError && (
                  <div role="alert" className="rounded-lg border border-[#FF416C]/40 p-4 text-sm text-[#FF8AA5]">
                    Historical records could not be loaded: {historicalError}
                  </div>
                )}
                {historicalData?.source.warnings.length ? (
                  <div role="status" className="rounded-lg border border-[#FFC247]/30 p-3 text-xs text-[#FFC247]">
                    Some public datasets could not be refreshed; this historical result may be
                    incomplete.
                  </div>
                ) : null}
                {historicalData?.coverage.truncated && (
                  <div role="status" className="text-xs text-[#FFC247]">
                    {historicalData.coverage.source_truncated
                      ? 'The source snapshot exceeded its processing limit; some source records may not be searchable.'
                      : `The filtered response is capped at ${historicalData.coverage.observation_count.toLocaleString()} rows; add filters to narrow the results.`}
                  </div>
                )}

                {historicalOptions && (
                  <div className="space-y-3 rounded-lg border border-[#203C58] bg-[#091426] p-4">
                    <div className="grid gap-3 md:grid-cols-3">
                      <label className="space-y-1 text-xs text-[#91A6C2]">
                        <span>Parameter</span>
                        <select
                          aria-label="Filter historical measurements by parameter"
                          value={historicalParameter}
                          onChange={(event) => setHistoricalParameter(event.target.value)}
                          className="w-full rounded-lg border border-[#203C58] bg-[#0D1B2E] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                        >
                          <option value="">All parameters</option>
                          {historicalAvailableParameters.map((parameter) => (
                            <option key={parameter} value={parameter}>
                              {parameter}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs text-[#91A6C2]">
                        <span>City / district (as published)</span>
                        <select
                          aria-label="Filter historical measurements by city or district"
                          value={historicalCity}
                          onChange={(event) => setHistoricalCity(event.target.value)}
                          className="w-full rounded-lg border border-[#203C58] bg-[#0D1B2E] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                        >
                          <option value="">All cities / districts</option>
                          {historicalAvailableCities.map((city) => (
                            <option key={city} value={city}>
                              {city}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs text-[#91A6C2]">
                        <span>Measurement age</span>
                        <select
                          aria-label="Filter historical measurements by age"
                          value={historicalAgeRange}
                          onChange={(event) => {
                            if (isHistoricalAgeRange(event.target.value)) {
                              setHistoricalAgeRange(event.target.value);
                            }
                          }}
                          className="w-full rounded-lg border border-[#203C58] bg-[#0D1B2E] px-3 py-2 text-sm text-[#F2F7FF] outline-none focus:border-[#00E5FF]"
                        >
                          <option value="all">Any age</option>
                          <option value="0-6">Up to 6 months</option>
                          <option value="0-12">Up to 1 year</option>
                          <option value="13-24">1–2 years</option>
                          <option value="25-36">2–3 years</option>
                          <option value="37-60">3–5 years</option>
                          <option value="61+">Over 5 years</option>
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#91A6C2]">
                        {historicalData
                          ? `Showing ${historicalData.coverage.observation_count.toLocaleString()} of ${historicalData.coverage.matching_observation_count.toLocaleString()} matching measurements`
                          : 'Updating filtered measurements…'}
                      </span>
                      {(historicalParameter ||
                        historicalCity ||
                        historicalAgeRange !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistoricalParameter('');
                            setHistoricalCity('');
                            setHistoricalAgeRange('all');
                          }}
                          className="text-[#00E5FF] underline underline-offset-4"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {historicalData &&
                  historicalData.coverage.observation_count === 0 && (
                    <div className="rounded-lg border border-[#203C58] p-4 text-sm text-[#91A6C2]">
                      {historicalData.coverage.matching_observation_count === 0 &&
                      (historicalParameter ||
                        historicalCity ||
                        historicalAgeRange !== 'all')
                        ? 'No historical measurements match these filters. Try changing or clearing the filters.'
                        : 'No usable dated manual surface-water measurements were found for this area.'}
                    </div>
                  )}

                {historicalData && historicalData.coverage.observation_count > 0 && (
                  <div className="max-h-[460px] overflow-auto rounded-lg border border-[#203C58]">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="sticky top-0 bg-[#091426] text-[#91A6C2]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Station / parameter</th>
                          <th className="px-4 py-3 font-medium">Recorded value</th>
                          <th className="px-4 py-3 font-medium">Measured at</th>
                          <th className="px-4 py-3 font-medium">Age / source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historicalData.stations.flatMap((station) =>
                          station.observations.map((observation) => (
                            <tr
                              key={observation.id}
                              className="border-t border-[#203C58]/70"
                            >
                              <td className="px-4 py-3">
                                <div className="font-medium text-[#F2F7FF]">{station.name}</div>
                                <div className="mt-1 text-[#91A6C2]">
                                  {observation.parameter}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 font-mono-num text-[#C7D6EA]">
                                {observation.display_value}
                                {observation.unit ? ` ${observation.unit}` : ''}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-[#C7D6EA]">
                                {formatTimestamp(observation.observed_at)}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-[#FFC247]">
                                  {observation.age_label}
                                </div>
                                <a
                                  href={observation.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 inline-block text-[#00E5FF] underline underline-offset-4"
                                >
                                  {observation.source_name} · manual
                                </a>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
                {historicalData && (
                  <p className="text-[11px] text-[#91A6C2]">
                    Retrieved {formatTimestamp(historicalData.source.retrieved_at)} ·{' '}
                    {historicalData.coverage.station_count} stations ·{' '}
                    {historicalData.coverage.observation_count} measurements
                  </p>
                )}
              </section>
            )}

            <section className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
              <div className="overflow-hidden rounded-xl border border-[#203C58] bg-[#0D1B2E]">
                <div className="flex items-center justify-between border-b border-[#203C58] px-5 py-4">
                  <div>
                    <h2 className="font-display font-semibold">Verified station locations</h2>
                    <p className="mt-1 text-xs text-[#91A6C2]">
                      Only coordinates supplied with CPCB station records are plotted.
                    </p>
                  </div>
                  <span className="text-xs text-[#91A6C2]">
                    {data.coverage.station_count} stations
                  </span>
                </div>
                <div className="h-[420px]">
                  <MapContainer
                    center={INDIA_CENTER}
                    zoom={5}
                    scrollWheelZoom
                    className="h-full w-full"
                  >
                    <TileLayer
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
                    />
                    <MapStationLayer stations={data.stations} />
                  </MapContainer>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#203C58] bg-[#0D1B2E]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#203C58] px-5 py-4">
                  <div>
                    <h2 className="font-display font-semibold">Latest source readings</h2>
                    <p className="mt-1 text-xs text-[#91A6C2]">
                      Parameters are shown as published; no composite water-quality or safety score
                      is inferred.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadObservationsCsv(observations, territory)}
                    disabled={observations.length === 0}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#203C58] px-3 py-2 text-xs text-[#C7D6EA] hover:border-[#00E5FF]/70 disabled:opacity-50"
                  >
                    <Download aria-hidden="true" className="h-4 w-4" />
                    Export CSV ({observations.length})
                  </button>
                </div>
                <div className="max-h-[420px] overflow-auto">
                  {observations.length === 0 ? (
                    <div className="p-5 text-sm text-[#91A6C2]">
                      No observations are published for this selection.
                    </div>
                  ) : (
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="sticky top-0 bg-[#091426] text-[#91A6C2]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Station / parameter</th>
                          <th className="px-4 py-3 font-medium">Value</th>
                          <th className="px-4 py-3 font-medium">Measured at</th>
                        </tr>
                      </thead>
                      <tbody>
                        {observations.map(({ station, observation }) => (
                          <tr
                            key={`${station.id}-${observation.parameter_code}-${observation.observed_at}`}
                            className="border-t border-[#203C58]/70"
                          >
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#F2F7FF]">{station.name}</div>
                              <div className="mt-1 text-[#91A6C2]">
                                {station.territory} · {observation.parameter}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono-num text-[#C7D6EA]">
                              {observation.value ?? '—'}
                              {observation.unit && observation.unit !== '---'
                                ? ` ${observation.unit}`
                                : ''}
                            </td>
                            <td className="px-4 py-3 text-[#91A6C2]">
                              <div>{formatTimestamp(observation.observed_at)}</div>
                              <div className="mt-1 capitalize">{observation.freshness}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[#203C58] bg-[#091426] p-5">
                <h2 className="font-display text-sm font-semibold">What this feed represents</h2>
                <p className="mt-2 text-xs leading-relaxed text-[#91A6C2]">
                  These are public river-water quality observations. They are not municipal
                  drinking-water test certificates, pipeline pressure or flow readings, leak
                  alerts, or a connection to a HydroNex-owned sensor network. Source publication
                  timing is controlled by CPCB and is not guaranteed to be real-time.
                </p>
              </div>
              <div className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-5">
                <h2 className="font-display text-sm font-semibold">Unavailable without an authorized feed</h2>
                <p className="mt-2 text-xs leading-relaxed text-[#91A6C2]">
                  Municipal pipe maps, hydraulic telemetry, SCADA controls, leak detection,
                  incident counts, and operational water-safety ratings remain unavailable until
                  a verified utility or sensor source is connected.
                </p>
              </div>
            </section>

            <footer className="flex flex-wrap justify-between gap-2 border-t border-[#203C58] pt-4 text-xs text-[#91A6C2]">
              <span>
                Source: {data.source.name}. No source licensing or update-frequency guarantee is
                implied by this integration.
              </span>
              <span>Last API retrieval: {formatTimestamp(data.source.retrieved_at)}</span>
            </footer>
          </>
        )}
      </div>
    </main>
  );
};
