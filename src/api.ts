import { FACTOR_KEYS, type Weights } from '../shared/toplo-config';
import type { ScanResponse } from '../shared/types';

export interface ScanOptions {
  weights?: Weights;
  refresh?: boolean;
  signal?: AbortSignal;
}

/** Ask the server for a fresh (or cached) ranked scan. */
export async function fetchScan(options: ScanOptions = {}): Promise<ScanResponse> {
  const params = new URLSearchParams();
  if (options.weights) {
    params.set('weights', FACTOR_KEYS.map((key) => `${key}:${options.weights![key]}`).join(','));
  }
  if (options.refresh) params.set('refresh', '1');
  const query = params.toString();
  const response = await fetch(`/api/scan${query ? `?${query}` : ''}`, {
    signal: options.signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    let message = `Scan request failed (HTTP ${response.status})`;
    try {
      const body = await response.json();
      if (body?.detail) message = `${message}: ${body.detail}`;
    } catch {
      // Keep the status-based message.
    }
    throw new Error(message);
  }
  return (await response.json()) as ScanResponse;
}
