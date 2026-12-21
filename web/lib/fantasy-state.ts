// Pure state classifier for FantasyEdge league inventory fetches.
// Explicitly distinguishes unauthenticated, unauthorized (401/403),
// service/network failures (502/503/5xx), malformed 200 payloads (missing or
// invalid leagues array), genuinely empty inventories (200 { leagues: [] }),
// and loaded league lists.

export type FantasyLeague = {
  id: number;
  name: string;
  platform: string;
  season: number;
  scoring_label?: string;
};

export type LeaguesResult =
  | { ok: true; data: unknown }
  | { ok: false; status: number; detail: string }
  | null;

export type LeaguesViewState =
  | { kind: 'unauthenticated' }
  | { kind: 'unauthorized'; status: 401 | 403; detail: string }
  | { kind: 'unavailable'; status: number; detail: string }
  | { kind: 'malformed'; status: 502; detail: string }
  | { kind: 'empty'; leagues: [] }
  | { kind: 'loaded'; leagues: FantasyLeague[] };

function isValidLeague(v: unknown): v is FantasyLeague {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'number' &&
    typeof o.name === 'string' &&
    typeof o.platform === 'string' &&
    typeof o.season === 'number'
  );
}

export function classifyLeaguesState(
  token: string | null | undefined,
  res: LeaguesResult,
): LeaguesViewState {
  if (!token) {
    return { kind: 'unauthenticated' };
  }
  if (!res) {
    return {
      kind: 'unavailable',
      status: 503,
      detail: 'FantasyEdge league service did not return a response.',
    };
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return { kind: 'unauthorized', status: res.status, detail: res.detail };
    }
    return { kind: 'unavailable', status: res.status, detail: res.detail };
  }
  if (!res.data || typeof res.data !== 'object' || !Array.isArray((res.data as Record<string, unknown>).leagues)) {
    return {
      kind: 'malformed',
      status: 502,
      detail: 'FantasyEdge league response was malformed (missing leagues array).',
    };
  }
  const rawLeagues = (res.data as { leagues: unknown[] }).leagues;
  if (!rawLeagues.every(isValidLeague)) {
    return {
      kind: 'malformed',
      status: 502,
      detail: 'FantasyEdge league response contained invalid league entries.',
    };
  }
  if (rawLeagues.length === 0) {
    return { kind: 'empty', leagues: [] };
  }
  return { kind: 'loaded', leagues: rawLeagues };
}
