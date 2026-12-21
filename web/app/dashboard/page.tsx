import Link from 'next/link';
import { currentUser, edgeGet } from '../../lib/edge';
import { american, ev, pct, when } from '../../lib/format';
import { SignOut, TakeABreak } from '../../components/AccountActions';

export const dynamic = 'force-dynamic';

type Item = {
  entry_key: string; sport: string; market: string; event_label: string;
  event_start_utc: string | null; scheduled_start_utc?: string | null;
  selection: string; line: number | null;
  model_prob: number | null; market_prob: number | null;
  odds_american: number | null; fair_odds: number | null;
  expected_value: number | null; decision: string; status: string;
  outcome: string | null; model_version: string | null;
  eligibility?: string | null; data_flags?: string[]; predicted_at?: string | null;
  received_at?: string | null; recorded_at?: string | null;
  settled_at?: string | null; label_recorded_at?: string | null;
  integrity?: string | null; hold?: boolean; held?: boolean;
};
type Board = {
  date: string; items: Item[]; last_prediction_at?: string | null;
  access: { tier: string; hidden_games: number; locked: string[] };
};
type CalBin = { bin: string; n: number; mean_model_prob: number; observed_rate: number };
type Summary = {
  entries: number; settled: number; awaiting_result: number;
  probability?: { n: number; hit_rate: number; mean_model_prob: number; brier: number; log_loss?: number; calibration?: CalBin[] };
  betting?: { wins: number; losses: number; units: number; roi: number | null };
  clv?: { mean_price_clv: number | null; beat_close_rate: number | null } | null;
};
type Perf = {
  evidence: string; evidence_note: string;
  performance: Record<string, { all: Summary }>;
  access: { tier: string; locked: string[] };
};

type PredStatus = 'verified' | 'experimental' | 'pending' | 'rejected';

const SPORTS = ['', 'nba', 'nfl', 'nhl', 'mlb', 'cfb', 'cbb', 'wcb'];
const SPORT_LABELS: Record<string, string> = {
  '': 'All', nba: 'NBA', nfl: 'NFL', nhl: 'NHL', mlb: 'MLB', cfb: 'CFB', cbb: 'M CBB', wcb: 'W CBB',
};
const STATUS_FILTERS: Array<[string, string]> = [
  ['', 'All statuses'],
  ['verified', 'Verified'],
  ['experimental', 'Experimental'],
  ['pending', 'Pending'],
  ['rejected', 'Rejected'],
];

function parseIsoUtc(s?: string | null): number {
  if (!s) return Number.NaN;
  const norm = String(s).trim().replace(' ', 'T');
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(norm)) return Number.NaN;
  return Date.parse(norm);
}

function hasCertifiedTimestamp(i: Item): boolean {
  const flags = i.data_flags ?? [];
  if (i.integrity === 'mismatch') return false;
  const startStr = i.scheduled_start_utc ?? i.event_start_utc;
  if (i.eligibility !== 'live_verified' || !startStr) return false;
  const tStart = parseIsoUtc(startStr);
  if (Number.isNaN(tStart)) return false;
  const tRec = parseIsoUtc(i.received_at ?? i.recorded_at);
  const tPred = parseIsoUtc(i.predicted_at);
  if (Number.isNaN(tRec) && Number.isNaN(tPred)) return false;
  // Strictly BEFORE event start (<, never <=)
  if (!Number.isNaN(tRec) && !(tRec < tStart)) return false;
  if (!Number.isNaN(tPred) && !(tPred < tStart)) return false;
  const badTs = ['backfilled_after_start', 'no_kickoff_time', 'predicted_at_timezone_assumed_utc', 'event_start_timezone_assumed_utc', 'price_at_timezone_assumed_utc'];
  return !badTs.some(f => flags.includes(f));
}

function hasCertifiedSettlement(i: Item): boolean {
  const flags = i.data_flags ?? [];
  const out = (i.outcome || '').toLowerCase();
  if (out !== 'win' && out !== 'loss' && out !== 'push') return false;
  if (i.hold || i.held || (i.status || '').toLowerCase() === 'hold') return false;
  const badSettle = ['settlement_rule_unconfirmed', 'unverified_settlement', 'disputed', 'hold'];
  if (badSettle.some(f => flags.includes(f))) return false;
  const startStr = i.scheduled_start_utc ?? i.event_start_utc;
  const settledStr = i.settled_at ?? i.label_recorded_at;
  if (startStr && settledStr) {
    const tStart = parseIsoUtc(startStr);
    const tSet = parseIsoUtc(settledStr);
    if (!Number.isNaN(tStart) && !Number.isNaN(tSet) && tSet < tStart) return false;
  }
  return true;
}

function classifyStatus(i: Item): PredStatus {
  const flags = i.data_flags ?? [];
  const st = (i.status || '').toLowerCase();
  const el = (i.eligibility || '').toLowerCase();
  const mv = (i.model_version || '').toLowerCase();
  if (i.integrity === 'mismatch' || el === 'after_start' || el === 'backfill_claimed' || el === 'cancelled' ||
      st === 'cancelled' || st === 'made after the start' || st === 'backfill' ||
      flags.some(f => f.startsWith('excluded')) ||
      flags.includes('excluded_by_v7') || flags.includes('backfilled_after_start') || flags.includes('rejected')) {
    return 'rejected';
  }
  if (flags.includes('paper_only') || flags.includes('market_unvalidated') ||
      flags.includes('no_market_backtest') || flags.includes('no_proven_edge') ||
      /challenger|experimental|research|v6/i.test(mv)) {
    return 'experimental';
  }
  if (hasCertifiedTimestamp(i) && hasCertifiedSettlement(i)) {
    return 'verified';
  }
  return 'pending';
}

function wilsonCI(wins: number, n: number): string {
  if (!n || n <= 0) return 'n=0';
  const z = 1.959963984540054;
  const p = Math.max(0, Math.min(1, wins / n));
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  const lo = Math.max(0, center - half) * 100;
  const hi = Math.min(1, center + half) * 100;
  return `95% CI ${lo.toFixed(1)}–${hi.toFixed(1)}%`;
}

// Some importers (college basketball) already put the line in the selection ("Akron -12"); don't repeat it.
function pick(selection: string, line: number | null): string {
  if (line === null) return selection;
  const tail = selection.trim().split(' ').pop()?.replace(/^\+/, '');
  return tail !== undefined && Number(tail) === line ? selection : selection + ' ' + line;
}

function todayET(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

export default async function Dashboard({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(one(sp.date)) ? one(sp.date) : todayET();
  const sport = SPORTS.includes(one(sp.sport)) ? one(sp.sport) : '';
  const statusFilter = ['verified', 'experimental', 'pending', 'rejected'].includes(one(sp.status)) ? one(sp.status) : '';
  const evidence = one(sp.evidence) === 'unverified' ? 'unverified' : 'verified';

  const { token, user } = await currentUser();
  if (!user) {
    return (
      <main className="dashboard">
        <div className="eyebrow">MEMBER TERMINAL</div>
        <h1>Sign in to see the board</h1>
        <p className="muted">Today&apos;s model picks and the paper record are for members. A free account sees three games a day.</p>
        <div className="row"><Link className="btn" href="/login">Create free account</Link>
          <Link className="btn secondary" href="/login?mode=login">Sign in</Link></div>
      </main>
    );
  }

  const tierName = user.tier_name.toUpperCase();
  const account = (
    <section id="account" className="card" style={{ marginTop: 28 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><div className="eyebrow">ACCOUNT</div>
          <p className="muted" style={{ margin: '8px 0' }}>{user.email} · {tierName}</p></div>
        <SignOut />
      </div>
      {!user.paused_until && <TakeABreak />}
    </section>
  );

  if (user.paused_until) {
    return (
      <main className="dashboard">
        <div className="eyebrow">MEMBER TERMINAL</div>
        <h1>Access paused</h1>
        <div className="warn">You paused your access until {user.paused_until.slice(0, 10)}. It can&apos;t be shortened.
          If you need help, call <a href="tel:18004264237">1-800-GAMBLER</a>.</div>
        {account}
      </main>
    );
  }

  const [board, perf] = await Promise.all([
    edgeGet<Board>('/ledger/board', token, { date, sport: sport || undefined }),
    edgeGet<Perf>('/ledger/performance', token, { sport: sport || undefined, evidence }),
  ]);
  const pro = user.tier !== 'free';
  const q = (o: Record<string, string>) => '?' + new URLSearchParams(
    Object.entries({ date, sport, status: statusFilter, evidence, ...o }).filter(([, v]) => v)).toString();
  const shift = (d: number) => {
    const t = new Date(date + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + d);
    return t.toISOString().slice(0, 10);
  };

  const filteredItems = board.ok
    ? board.data.items.filter(i => !statusFilter || classifyStatus(i) === statusFilter)
    : [];

  return (
    <main className="dashboard">
      <div className="eyebrow">MEMBER TERMINAL · {tierName}</div>
      <h1>Lab <span className="green">Board</span></h1>
      <div className="notice">Paper record only. Verified, experimental, pending, and rejected predictions are clearly labeled. Never real wagers; nothing here is a guarantee.</div>

      <div className="row" style={{ margin: '18px 0 10px' }}>
        {SPORTS.map(s => <Link key={s || 'all'} className={'pill' + (s === sport ? ' on' : '')}
          href={q({ sport: s })}>{SPORT_LABELS[s] || s.toUpperCase()}</Link>)}
        <Link className="pill" href="/fantasy">FantasyEdge →</Link>
        <span style={{ flex: 1 }} />
        <Link className="pill" href={q({ date: shift(-1) })} aria-label="Previous day">◀</Link>
        <span className="pill on">{date}</span>
        <Link className="pill" href={q({ date: shift(1) })} aria-label="Next day">▶</Link>
      </div>

      <div className="row" style={{ margin: '0 0 16px' }}>
        {STATUS_FILTERS.map(([val, label]) => (
          <Link key={val || 'all-status'} className={'pill' + (val === statusFilter ? ' on' : '')} href={q({ status: val })}>
            {label}
          </Link>
        ))}
        {board.ok && board.data.last_prediction_at && (
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            Data freshness: last prediction {when(board.data.last_prediction_at)}
          </span>
        )}
      </div>

      {!board.ok ? <div className="warn">The board could not be loaded: {board.detail}</div> : <>
        {filteredItems.length === 0
          ? <p className="muted">No matching model picks recorded for {date}{sport ? ' in ' + (SPORT_LABELS[sport] || sport.toUpperCase()) : ''}{statusFilter ? ` (${statusFilter})` : ''}.</p>
          : <div className="tablewrap"><table className="table">
            <thead><tr>
              <th>GAME</th><th>PICK</th><th className="num">MODEL</th>
              <th className="num">FAIR</th><th className="num">PRICE</th><th className="num">EV</th>
              <th>CALL</th><th>CLASSIFICATION</th>
            </tr></thead>
            <tbody>{filteredItems.map(i => {
              const clsStatus = classifyStatus(i);
              return (
                <tr key={i.entry_key}>
                  <td>{i.event_label}<div className="locked">{(SPORT_LABELS[i.sport] || i.sport.toUpperCase())} · {i.market} · {when(i.event_start_utc)}</div></td>
                  <td>{pick(i.selection, i.line)}</td>
                  <td className="num">{pct(i.model_prob)}</td>
                  <td className="num">{pro ? american(i.fair_odds) : <span className="locked">PRO</span>}</td>
                  <td className="num">{american(i.odds_american)}</td>
                  <td className="num">{pro ? ev(i.expected_value) : <span className="locked">PRO</span>}</td>
                  <td className={i.decision === 'BET' ? 'bet' : ''}>{i.decision}</td>
                  <td>
                    <span className={`tag status-${clsStatus}`}>{clsStatus.toUpperCase()}</span>
                    {i.outcome && <div className="locked" style={{ marginTop: 4 }}>{i.outcome.toUpperCase()}</div>}
                  </td>
                </tr>
              );
            })}
            </tbody></table></div>}
        {board.data.access.hidden_games > 0 &&
          <div className="notice">{board.data.access.hidden_games} more game{board.data.access.hidden_games === 1 ? '' : 's'} on this day {board.data.access.hidden_games === 1 ? 'is' : 'are'} in Pro, with fair odds and value for every pick. <Link className="green" href="/pricing">See plans</Link></div>}
      </>}

      <section id="record" style={{ marginTop: 40 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Grading History, Calibration &amp; Confidence Intervals</h2>
          <div className="row">
            <Link className={'pill' + (evidence === 'verified' ? ' on' : '')} href={q({ evidence: 'verified' })}>Verified</Link>
            <Link className={'pill' + (evidence === 'unverified' ? ' on' : '')} href={q({ evidence: 'unverified' })}>Not verified</Link>
          </div>
        </div>
        {!perf.ok ? <div className="warn">The record could not be loaded: {perf.detail}</div> : <>
          <p className="muted small">{perf.data.evidence_note}</p>
          <Record perf={perf.data} />
        </>}
      </section>
      {account}
    </main>
  );
}

function Record({ perf }: { perf: Perf }) {
  const p = perf.performance.prediction?.all;
  const paper = perf.performance.paper_bet?.all;
  const clvLocked = perf.access.locked.includes('clv');
  if (!p) return <p className="muted">Nothing counted yet in this view.</p>;
  const hitWins = p.probability ? Math.round(p.probability.hit_rate * p.probability.n) : 0;
  const paperN = paper?.betting ? paper.betting.wins + paper.betting.losses : 0;
  const calBins = p.probability?.calibration ?? [];
  return <>
    <div className="statgrid">
      <div className="stat"><strong>{p.settled}</strong><small>SETTLED PICKS</small></div>
      <div className="stat">
        <strong className="green">{pct(p.probability?.hit_rate)}</strong>
        <small>HIT RATE {p.probability ? `· ${wilsonCI(hitWins, p.probability.n)}` : ''}</small>
      </div>
      <div className="stat"><strong>{pct(p.probability?.mean_model_prob)}</strong><small>AVG MODEL PROB.</small></div>
      <div className="stat">
        <strong>{p.probability ? p.probability.brier.toFixed(3) : '–'}</strong>
        <small>BRIER {p.probability?.log_loss != null ? `· LOG LOSS ${p.probability.log_loss.toFixed(3)}` : '(LOWER IS BETTER)'}</small>
      </div>
    </div>
    <div className="statgrid">
      <div className="stat"><strong>{p.awaiting_result}</strong><small>AWAITING RESULT</small></div>
      <div className="stat">
        <strong>{paper?.betting ? `${paper.betting.wins}-${paper.betting.losses}` : '–'}</strong>
        <small>PAPER BETS W-L {paper?.betting && paperN > 0 ? `· ${wilsonCI(paper.betting.wins, paperN)}` : ''}</small>
      </div>
      <div className="stat"><strong>{paper?.betting ? (paper.betting.units >= 0 ? '+' : '') + paper.betting.units.toFixed(2) + 'u' : '–'}</strong><small>PAPER UNITS</small></div>
      <div className="stat">{clvLocked
        ? <><strong className="locked">ELITE</strong><small>CLOSING LINE VALUE</small></>
        : <><strong>{pct(p.clv?.beat_close_rate)}</strong><small>BEAT THE CLOSE</small></>}</div>
    </div>
    {calBins.length > 0 && (
      <div className="tablewrap" style={{ marginTop: 18 }}>
        <table className="table">
          <thead><tr><th>CALIBRATION BIN</th><th className="num">SETTLED (N)</th><th className="num">AVG MODEL</th><th className="num">OBSERVED</th><th className="num">95% WILSON CI</th></tr></thead>
          <tbody>{calBins.map(b => (
            <tr key={b.bin}>
              <td>{b.bin}</td>
              <td className="num">{b.n}</td>
              <td className="num">{pct(b.mean_model_prob)}</td>
              <td className="num">{pct(b.observed_rate)}</td>
              <td className="num">{wilsonCI(Math.round(b.observed_rate * b.n), b.n)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    )}
  </>;
}
