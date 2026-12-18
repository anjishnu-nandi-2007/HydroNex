const configuredApiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)
  ?.trim();

export const apiBaseUrl = (configuredApiBaseUrl || 'http://localhost:8000').replace(
  /\/+$/,
  ''
);
