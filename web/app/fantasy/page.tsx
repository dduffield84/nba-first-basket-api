import Link from 'next/link';
import { currentUser, edgeGet } from '../../lib/edge';
import { classifyLeaguesState, type FantasyLeague } from '../../lib/fantasy-state';
import { when } from '../../lib/format';

export const dynamic = 'force-dynamic';

type FantasyStatus = {
  status: string;
  model_name?: string;
  model_version?: string;
  season?: number;
  week?: number;
  built_at?: string;
  bundle_id?: string;
  weeks?: number[];
  message?: string;
  sources?: Array<{ name: string; fresh?: boolean; age_hours?: number | null; retrieved_at?: string | null }>;
  profiles?: Array<{ key: string; label: string; players: number; ranges?: string }>;
};

type PlayoffResearch = {
  status: string;
  promotion_status: string;
  weeks: number[];
  season: number;
  summary: string;
  scoring_support: {
    split_return_yards: boolean;
    kickoff_return_yards_key: string;
    punt_return_yards_key: string;
    platforms: string[];
  };
  capabilities: string[];
  v6_freeze?: {
    frozen_at_utc?: string;
    challengers?: Record<string, { selected: string; also_graded?: string }>;
    success_rule?: string;
  } | null;
  returns_freeze?: {
    frozen_at_utc?: string;
    retrospective_2026?: {
      rmse_yards?: number;
      ewma_rmse_yards?: number;
      mse_delta_ci95?: [number, number];
      who_returns_brier?: number;
      base_rate_brier?: number;
    };
  } | null;
};

type League = {
  id: number; name: string; platform: string; season: number; scoring_label?: string;
};

export default async function FantasyPage() {
  const { token, user } = await currentUser();
  const [statusRes, researchRes, leaguesRes] = await Promise.all([
    edgeGet<FantasyStatus>('/fantasy/status', token),
    token ? edgeGet<PlayoffResearch>('/fantasy/playoff-research', token) : Promise.resolve(null),
    token ? edgeGet<{ leagues: FantasyLeague[] }>('/fantasy/leagues', token) : Promise.resolve(null),
  ]);

  const status = statusRes.ok ? statusRes.data : null;
  const statusError = !statusRes.ok ? statusRes.detail : null;
  const research = researchRes && researchRes.ok ? researchRes.data : null;
  const researchError = researchRes && !researchRes.ok ? researchRes.detail : null;
  const leaguesState = classifyLeaguesState(token && user ? token : null, leaguesRes);
  const leagues = leaguesState.kind === 'loaded' ? leaguesState.leagues : [];

  return (
    <main className="dashboard">
      <div className="eyebrow">FANTASYEDGE · NFL PLAYOFFS &amp; LEAGUE INTELLIGENCE</div>
      <h1>Fantasy<span className="green">Edge</span></h1>
      <p className="muted">
        League-specific projections, ESPN / Sleeper / Yahoo / manual league sync, separate kickoff and punt return yardage scoring,
        waiver recommendations, lineup optimization, injury availability, and Week 16–17 playoff research.
      </p>

      <div className="row" style={{ margin: '18px 0' }}>
        <Link className="pill" href="/dashboard">← Back to Lab Board</Link>
        <span className="tag status-experimental">{research?.promotion_status ?? 'RESEARCH / NO-GO'}</span>
      </div>

      {!token && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="eyebrow">WEEK 16–17 PLAYOFF RESEARCH PACKAGE (V6)</div>
          <p className="muted" style={{ marginTop: 8 }}>
            Sign in with your member account to view the authenticated Week 16–17 playoff research package (RESEARCH / NO-GO).
          </p>
          <Link className="btn small" href="/login?mode=login">Sign in</Link>
        </section>
      )}

      {token && researchError && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="eyebrow">WEEK 16–17 PLAYOFF RESEARCH PACKAGE</div>
          <p className="muted" style={{ marginTop: 8 }}>Unavailable: {researchError}</p>
        </section>
      )}

      {research && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="eyebrow">WEEK {research.weeks.join('–')} PLAYOFF RESEARCH PACKAGE (V6)</div>
              <h2 style={{ margin: '8px 0' }}>{research.season} Playoff Challenger &amp; Correlated Simulation</h2>
            </div>
            <span className="tag status-experimental">EXPERIMENTAL</span>
          </div>
          <p className="muted">{research.summary}</p>
          <div className="statgrid">
            <div className="stat">
              <strong className="green">{research.returns_freeze?.retrospective_2026?.rmse_yards?.toFixed(2) ?? '–'} yds</strong>
              <small>KR HURDLE RMSE (VS {research.returns_freeze?.retrospective_2026?.ewma_rmse_yards?.toFixed(2) ?? '–'} EWMA)</small>
            </div>
            <div className="stat">
              <strong>{research.returns_freeze?.retrospective_2026?.who_returns_brier?.toFixed(3) ?? '–'}</strong>
              <small>KR ROLE BRIER (BASE {research.returns_freeze?.retrospective_2026?.base_rate_brier?.toFixed(3) ?? '–'})</small>
            </div>
            <div className="stat">
              <strong>{research.scoring_support.split_return_yards ? 'KR + PR' : 'Standard'}</strong>
              <small>SEPARATE KICKOFF &amp; PUNT RETURN YDS</small>
            </div>
            <div className="stat">
              <strong>{research.scoring_support.platforms.map(p => p.toUpperCase()).join(' · ')}</strong>
              <small>SUPPORTED INTEGRATIONS</small>
            </div>
          </div>
          {research.returns_freeze?.retrospective_2026?.mse_delta_ci95 && (
            <p className="muted small">
              Kickoff-return MSE delta 95% CI: [{research.returns_freeze.retrospective_2026.mse_delta_ci95[0]}, {research.returns_freeze.retrospective_2026.mse_delta_ci95[1]}].
              {research.v6_freeze?.challengers?.QB && ` Frozen challengers: QB ${research.v6_freeze.challengers.QB.selected}, WR ${research.v6_freeze.challengers.WR?.selected ?? 'v6_gbm'}.`}
            </p>
          )}
          <ul className="muted small" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            {research.capabilities.map(c => <li key={c}>{c}</li>)}
          </ul>
        </section>
      )}

      <section className="card" style={{ marginBottom: 24 }}>
        <div className="eyebrow">ACTIVE RELEASE &amp; DATA FRESHNESS</div>
        {statusError ? (
          <p className="muted" style={{ marginTop: 10 }}>
            FantasyEdge status service unavailable ({statusRes.ok ? '' : statusRes.status}): {statusError}
          </p>
        ) : !status || status.status !== 'ok' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            {status?.message ?? 'No active FantasyEdge bundle is published on this server yet.'}
          </p>
        ) : (
          <>
            <div className="statgrid">
              <div className="stat"><strong>{status.model_name} {status.model_version}</strong><small>ACTIVE MODEL</small></div>
              <div className="stat"><strong>{status.season} Wk {status.week}</strong><small>SLATE</small></div>
              <div className="stat"><strong>{status.built_at ? when(status.built_at) : '–'}</strong><small>BUILT AT</small></div>
              <div className="stat"><strong>{status.profiles?.length ?? 0}</strong><small>SCORING PROFILES</small></div>
            </div>
            {status.sources && status.sources.length > 0 && (
              <div className="tablewrap">
                <table className="table">
                  <thead><tr><th>DATA SOURCE</th><th>COLLECTED</th><th>FRESHNESS</th></tr></thead>
                  <tbody>{status.sources.map(src => (
                    <tr key={src.name}>
                      <td>{src.name}</td>
                      <td>{src.retrieved_at ? when(src.retrieved_at) : 'Unknown'}</td>
                      <td><span className={`tag ${src.fresh ? 'status-verified' : 'status-pending'}`}>{src.fresh ? 'FRESH' : 'STALE'}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="eyebrow">CONNECTED FANTASY LEAGUES</div>
        {leaguesState.kind === 'unauthenticated' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            <Link className="green" href="/login?mode=login">Sign in</Link> to connect ESPN, Sleeper, Yahoo, or manual leagues and view your personalized lineup optimizer, waiver rankings, and injury alerts.
          </p>
        ) : leaguesState.kind === 'unauthorized' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            Unable to access your leagues (HTTP {leaguesState.status}): {leaguesState.detail}
          </p>
        ) : leaguesState.kind === 'unavailable' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            League service unavailable (HTTP {leaguesState.status}): {leaguesState.detail}
          </p>
        ) : leaguesState.kind === 'malformed' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            League service returned a malformed response (HTTP {leaguesState.status}): {leaguesState.detail}
          </p>
        ) : leaguesState.kind === 'empty' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            No leagues connected yet for {user?.email}. Open the full interactive FantasyEdge app tab to connect your ESPN or manual league with custom kickoff/punt return scoring.
          </p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead><tr><th>LEAGUE</th><th>PLATFORM</th><th>SEASON</th><th>SCORING</th></tr></thead>
              <tbody>{leagues.map(l => (
                <tr key={l.id}>
                  <td>{l.name}</td>
                  <td>{l.platform.toUpperCase()}</td>
                  <td>{l.season}</td>
                  <td>{l.scoring_label ?? 'Custom spec'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
