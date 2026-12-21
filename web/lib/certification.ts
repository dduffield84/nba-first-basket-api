// Fail-closed prediction certification classifier mirroring certification.py
// and app/app.js. Uses exact microsecond-precision BigInt UTC timestamps and
// strict Gregorian calendar validation so impossible dates (e.g. 2026-02-29)
// and conflicting sub-millisecond timestamps fail closed identically across
// Python, Edge JS, and Website TS.

export type PredStatus = 'verified' | 'experimental' | 'pending' | 'rejected';

export type CertItem = {
  event_start_utc?: string | null;
  scheduled_start_utc?: string | null;
  status?: string | null;
  outcome?: string | null;
  model_version?: string | null;
  eligibility?: string | null;
  data_flags?: string[];
  predicted_at?: string | null;
  received_at?: string | null;
  recorded_at?: string | null;
  settled_at?: string | null;
  label_recorded_at?: string | null;
  integrity?: string | null;
  hold?: boolean;
  held?: boolean;
  certification_status?: string | null;
};

function isSupplied(v: unknown): v is string {
  return v !== null && v !== undefined && String(v).trim() !== '';
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
  return 31;
}

export function parseIsoUtcUs(s?: string | null): bigint | null {
  if (!isSupplied(s)) return null;
  const norm = String(s).trim().replace(' ', 'T');
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/i.exec(norm);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const H = Number(m[4]);
  const Mi = Number(m[5]);
  const Se = Number(m[6]);
  if (mo < 1 || mo > 12) return null;
  if (d < 1 || d > daysInMonth(y, mo)) return null;
  if (H > 23 || Mi > 59 || Se > 59) return null;

  let offMin = 0;
  if (m[8].toUpperCase() !== 'Z') {
    const oh = Number(m[10]);
    const om = Number(m[11]);
    if (oh > 23 || om > 59) return null;
    offMin = (m[9] === '-' ? -1 : 1) * (oh * 60 + om);
  }
  const ms = Date.UTC(y, mo - 1, d, H, Mi, Se) - offMin * 60000;
  if (Number.isNaN(ms)) return null;
  const frac = (m[7] ?? '').padEnd(6, '0');
  return BigInt(ms) * BigInt(1000) + BigInt(frac);
}

export function hasCertifiedTimestamp(i: CertItem): boolean {
  const flags = i.data_flags ?? [];
  if (i.integrity === 'mismatch') return false;
  if (i.eligibility !== 'live_verified') return false;

  const startStr = isSupplied(i.scheduled_start_utc) ? i.scheduled_start_utc : i.event_start_utc;
  if (!isSupplied(startStr)) return false;
  const tStart = parseIsoUtcUs(startStr);
  if (tStart === null) return false;

  // Server receipt MUST be explicitly present and valid; never fall back to predicted_at
  const hasRec = isSupplied(i.received_at);
  const hasReg = isSupplied(i.recorded_at);
  if (!hasRec && !hasReg) return false;

  const tRec = hasRec ? parseIsoUtcUs(i.received_at) : null;
  const tReg = hasReg ? parseIsoUtcUs(i.recorded_at) : null;
  if ((hasRec && tRec === null) || (hasReg && tReg === null)) return false;
  if (hasRec && hasReg && tRec !== tReg) return false;

  const receipt = hasRec ? tRec : tReg;
  if (receipt === null || !(receipt < tStart)) return false;

  // Any supplied predicted_at must also parse cleanly and be strictly before start
  if (isSupplied(i.predicted_at)) {
    const tPred = parseIsoUtcUs(i.predicted_at);
    if (tPred === null || !(tPred < tStart)) return false;
  }

  const badTs = [
    'backfilled_after_start',
    'no_kickoff_time',
    'predicted_at_timezone_assumed_utc',
    'event_start_timezone_assumed_utc',
    'price_at_timezone_assumed_utc',
  ];
  return !badTs.some(f => flags.includes(f));
}

export function hasCertifiedSettlement(i: CertItem): boolean {
  const flags = i.data_flags ?? [];
  const out = (i.outcome || '').toLowerCase();
  if (out !== 'win' && out !== 'loss' && out !== 'push') return false;
  if (i.hold || i.held || (i.status || '').toLowerCase() === 'hold') return false;
  const badSettle = ['settlement_rule_unconfirmed', 'unverified_settlement', 'disputed', 'hold'];
  if (badSettle.some(f => flags.includes(f))) return false;

  const startStr = isSupplied(i.scheduled_start_utc) ? i.scheduled_start_utc : i.event_start_utc;
  const tStart = isSupplied(startStr) ? parseIsoUtcUs(startStr) : null;
  for (const raw of [i.settled_at, i.label_recorded_at]) {
    if (isSupplied(raw)) {
      const tSet = parseIsoUtcUs(raw);
      if (tSet === null) return false;
      if (tStart !== null && tSet < tStart) return false;
    }
  }
  return true;
}

export function classifyStatus(i: CertItem): PredStatus {
  const flags = i.data_flags ?? [];
  const st = (i.status || '').toLowerCase();
  const el = (i.eligibility || '').toLowerCase();
  const mv = (i.model_version || '').toLowerCase();

  let local: PredStatus;
  if (
    i.integrity === 'mismatch' ||
    el === 'after_start' ||
    el === 'backfill_claimed' ||
    el === 'cancelled' ||
    st === 'cancelled' ||
    st === 'made after the start' ||
    st === 'backfill' ||
    flags.some(f => f.startsWith('excluded')) ||
    flags.includes('excluded_by_v7') ||
    flags.includes('backfilled_after_start') ||
    flags.includes('rejected')
  ) {
    local = 'rejected';
  } else if (
    flags.includes('paper_only') ||
    flags.includes('market_unvalidated') ||
    flags.includes('no_market_backtest') ||
    flags.includes('no_proven_edge') ||
    /challenger|experimental|research|v6/i.test(mv)
  ) {
    local = 'experimental';
  } else if (hasCertifiedTimestamp(i) && hasCertifiedSettlement(i)) {
    local = 'verified';
  } else {
    local = 'pending';
  }

  // Prefer authoritative server certification_status when provided, but NEVER
  // upgrade an uncertified row to 'verified' if local receipt/settlement checks fail.
  const srv = i.certification_status;
  if (srv === 'rejected' || srv === 'experimental' || srv === 'pending') {
    return srv;
  }
  if (srv === 'verified') {
    return local === 'verified' ? 'verified' : 'pending';
  }
  return local;
}
