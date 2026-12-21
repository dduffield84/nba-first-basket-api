// Fail-closed prediction certification classifier mirroring certification.py
// and app/app.js. Requires a valid, timezone-aware server receipt timestamp
// (received_at / recorded_at) strictly before event start (<, never <=).
// Never falls back to predicted_at when server receipt is absent or malformed.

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

export function parseIsoUtc(s?: string | null): number {
  if (!isSupplied(s)) return Number.NaN;
  const norm = String(s).trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(norm)) {
    return Number.NaN;
  }
  return Date.parse(norm);
}

export function hasCertifiedTimestamp(i: CertItem): boolean {
  const flags = i.data_flags ?? [];
  if (i.integrity === 'mismatch') return false;
  if (i.eligibility !== 'live_verified') return false;

  const startStr = isSupplied(i.scheduled_start_utc) ? i.scheduled_start_utc : i.event_start_utc;
  if (!isSupplied(startStr)) return false;
  const tStart = parseIsoUtc(startStr);
  if (Number.isNaN(tStart)) return false;

  // Server receipt MUST be explicitly present and valid; never fall back to predicted_at
  const hasRec = isSupplied(i.received_at);
  const hasReg = isSupplied(i.recorded_at);
  if (!hasRec && !hasReg) return false;

  const tRec = hasRec ? parseIsoUtc(i.received_at) : Number.NaN;
  const tReg = hasReg ? parseIsoUtc(i.recorded_at) : Number.NaN;
  if ((hasRec && Number.isNaN(tRec)) || (hasReg && Number.isNaN(tReg))) return false;
  if (hasRec && hasReg && tRec !== tReg) return false;

  const receipt = hasRec ? tRec : tReg;
  if (Number.isNaN(receipt) || !(receipt < tStart)) return false;

  // Any supplied predicted_at must also parse cleanly and be strictly before start
  if (isSupplied(i.predicted_at)) {
    const tPred = parseIsoUtc(i.predicted_at);
    if (Number.isNaN(tPred) || !(tPred < tStart)) return false;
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
  const tStart = isSupplied(startStr) ? parseIsoUtc(startStr) : Number.NaN;
  for (const raw of [i.settled_at, i.label_recorded_at]) {
    if (isSupplied(raw)) {
      const tSet = parseIsoUtc(raw);
      if (Number.isNaN(tSet)) return false;
      if (!Number.isNaN(tStart) && tSet < tStart) return false;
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
