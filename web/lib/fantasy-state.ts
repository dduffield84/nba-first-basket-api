// Pure state classifier for FantasyEdge league inventory fetches.
// Explicitly distinguishes unauthenticated, unauthorized (401/403),
// service/network failures (502/503/5xx), genuinely empty inventories (200 []),
// and loaded league lists.

export type FantasyLeague = {
  id: number;
  name: string;
  platform: string;
  season: number;
  scoring_label?: string;
};

export type LeaguesResult =
  | { ok: true; data: { leagues: FantasyLeague[] } }
  | { ok: false; status: number; detail: string }
  | null;

export type LeaguesViewState =
  | { kind: 'unauthenticated' }
  | { kind: 'unauthorized'; status: 401 | 403; detail: string }
  | { kind: 'unavailable'; status: number; detail: string }
  | { kind: 'empty'; leagues: [] }
  | { kind: 'loaded'; leagues: FantasyLeague[] };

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
  const leagues = Array.isArray(res.data?.leagues) ? res.data.leagues : [];
  if (leagues.length === 0) {
    return { kind: 'empty', leagues: [] };
  }
  return { kind: 'loaded', leagues };
}
