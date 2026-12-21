import Link from 'next/link';
import { currentUser, edgeGet, edgeStaffGet } from '../../lib/edge';
import { pct, when } from '../../lib/format';

export const dynamic = 'force-dynamic';

type SportHealth = {
  sport: string;
  label: string;
  total: number;
  verified: number;
  experimental: number;
  pending: number;
  rejected: number;
  last_prediction_at: string | null;
  status: string;
};

type CalBin = { bin: string; n: number; mean_model_prob: number; observed_rate: number };

type HealthCenterPayload = {
  checked_at: string;
  mode: string;
  approval_status: {
    markets_go_status: string;
    model_promotions: string;
    production_changes: string;
    additional_spending: string;
    security_hold: string;
    restore_warning: string;
    execution_mode: string;
  };
  sports: SportHealth[];
  certification_summary: {
    rule: string;
    counts: Record<string, number>;
    by_eligibility: Record<string, number>;
  };
  fantasy: {
    bundle: {
      status?: string;
      model_version?: string;
      bundle_id?: string;
      week?: number;
      age_hours?: number | null;
      all_sources_fresh?: boolean;
      reason?: string;
    };
    playoff_research_status: string;
    split_return_yards_supported: boolean;
    frozen_hashes: { status: string; verified?: boolean; checked?: number; mismatches?: string[] };
  };
  model_accuracy: {
    status: string;
    reason?: string | null;
    verified_settled_n: number;
    hit_rate: number | null;
    hit_rate_wilson_95: [number, number] | null;
    brier: number | null;
    log_loss: number | null;
    paper_units: number | null;
    paper_roi: number | null;
    registered_models: Array<{
      sport: string;
      market: string;
      champion: string | null;
      challengers: string[];
      failed_runs: number;
      last_evaluation: { challenger: string | null; passed: boolean; at: string } | null;
    }>;
  };
  calibration: {
    status: string;
    reason?: string | null;
    ece: number | null;
    bins: CalBin[];
  };
  grading_backlog: {
    status: string;
    ungraded_overdue: number;
    awaiting_result: number;
    held_count: number;
    disputed_or_unconfirmed_count: number;
  };
  data_freshness: {
    status: string;
    latest_result_date: string | null;
    schedule_last_changed: string | null;
    fantasy_all_sources_fresh: boolean | null;
    fantasy_bundle_age_hours: number | null;
  };
  database_storage: {
    status: string;
    backend: string;
    size_mb?: number | null;
    size_status?: string;
    size_note?: string | null;
    tables: Record<string, number | null>;
  };
  scheduler_health: {
    status: string;
    alerts: string[];
    jobs: Record<string, { last_ok: string | null; last_status: string | null; fresh: boolean; last_error: string | null }>;
    checked_at: string;
  };
  backups: {
    status: string;
    restore_warning: string;
    last_backup_at: string | null;
    verified_restore_at: string | null;
    note: string;
  };
  security: {
    status: string;
    api_keys_configured: boolean;
    playoff_research_auth: string;
    request_body_limits_active: boolean;
    frozen_hashes: { status: string; verified?: boolean; checked?: number };
    certification_strict_before_start: boolean;
  };
  continuous_learning: {
    status: string;
    learning_gate?: { allowed?: boolean; reasons?: string[] };
    eligible_rows: number;
    excluded_rows: number;
    excluded_by_reason: Record<string, number>;
    promotion_mode: string;
  };
  resource_usage: {
    status: string;
    process_rss_mb: number | null;
    cpu_user_seconds: number | null;
    cpu_sys_seconds: number | null;
    load_avg_1m_5m_15m: number[] | null;
    disk: { total_gb: number; used_gb: number; free_gb: number; used_pct: number | null } | null;
  };
};

function isStaffViewer(email: string, tier: string): boolean {
  const allow = (process.env.EDGE_HEALTH_STAFF_EMAILS ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  if (allow.length > 0) return allow.includes(email.toLowerCase());
  return tier === 'elite' && Boolean(process.env.EDGE_READ_API_KEY?.trim());
}

export default async function HealthCenterPage() {
  const { token, user } = await currentUser();
  if (!user || !token) {
    return (
      <main className="dashboard">
        <div className="eyebrow">UNIFIED HEALTH CENTER</div>
        <h1>Sign in to view <span className="green">System Health</span></h1>
        <p className="muted">
          The Unified Health Center requires an authenticated account. Full operational metrics (database storage,
          scheduler, backups, security, continuous learning, and resource usage) require staff authorization.
        </p>
        <div className="actions" style={{ justifyContent: 'flex-start', marginTop: 18 }}>
          <Link className="btn" href="/login?mode=login">Sign in</Link>
          <Link className="pill" href="/dashboard">Back to Lab Board</Link>
        </div>
      </main>
    );
  }

  const staffAllowed = isStaffViewer(user.email, user.tier);
  const [hcRes, pubHealthRes] = await Promise.all([
    staffAllowed ? edgeStaffGet<HealthCenterPayload>('/dashboard/health-center') : Promise.resolve(null),
    edgeGet<{ status: string; database: string; version: string }>('/health'),
  ]);

  const hc = hcRes && hcRes.ok ? hcRes.data : null;
  const hcErr = hcRes && !hcRes.ok ? hcRes.detail : null;
  const pubHealth = pubHealthRes.ok ? pubHealthRes.data : null;

  return (
    <main className="dashboard">
      <div className="eyebrow">SANCHEZ SPORTS LAB · UNIFIED HEALTH CENTER</div>
      <h1>Unified <span className="green">Health Center</span></h1>
      <p className="muted">
        Centralized operational telemetry across all sports, FantasyEdge, model accuracy, calibration, grading backlog,
        data freshness, database storage, scheduler health, backups, security, continuous learning, approvals, and resource usage.
      </p>

      <div className="row" style={{ margin: '18px 0' }}>
        <Link className="pill" href="/dashboard">← Lab Board</Link>
        <Link className="pill" href="/fantasy">FantasyEdge</Link>
        <span className="tag status-rejected">ALL 67 MARKETS: NO-GO</span>
        <span className="tag status-rejected">SECURITY: HOLD</span>
        <span className="tag status-experimental">RESTORE WARNING: ACTIVE</span>
      </div>

      {!hc && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="eyebrow">PRIVILEGED TELEMETRY STATUS</div>
          <p className="muted" style={{ marginTop: 8 }}>
            {staffAllowed
              ? `Unified Health Center endpoint unavailable: ${hcErr ?? 'No response from Edge API.'}`
              : 'Full operational telemetry (database storage, scheduler, backups, security internals, continuous learning, and resource usage) is unavailable without staff authorization.'}
          </p>
          <div className="statgrid" style={{ marginTop: 14 }}>
            <div className="stat">
              <strong>{pubHealth?.status ?? 'unavailable'}</strong>
              <small>API HEALTH</small>
            </div>
            <div className="stat">
              <strong>{pubHealth?.database ?? 'unavailable'}</strong>
              <small>DATABASE</small>
            </div>
            <div className="stat">
              <strong>{pubHealth?.version ?? 'unavailable'}</strong>
              <small>API VERSION</small>
            </div>
            <div className="stat">
              <strong>$0 / HOLD</strong>
              <small>SPENDING &amp; PRODUCTION</small>
            </div>
          </div>
        </section>
      )}

      {hc && (
        <>
          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">1. APPROVAL STATUS &amp; GOVERNANCE HOLDS</div>
            <div className="statgrid" style={{ marginTop: 12 }}>
              <div className="stat"><strong>{hc.approval_status.markets_go_status}</strong><small>MARKET APPROVAL</small></div>
              <div className="stat"><strong>{hc.approval_status.model_promotions}</strong><small>MODEL PROMOTIONS</small></div>
              <div className="stat"><strong>{hc.approval_status.security_hold}</strong><small>SECURITY HOLD</small></div>
              <div className="stat"><strong>{hc.approval_status.restore_warning}</strong><small>RESTORE WARNING</small></div>
            </div>
            <p className="muted small">
              Production changes: {hc.approval_status.production_changes} · Additional spending: {hc.approval_status.additional_spending} · Mode: {hc.approval_status.execution_mode}
            </p>
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">2. ALL SPORTS COVERAGE &amp; CERTIFICATION</div>
            <p className="muted small">{hc.certification_summary.rule}</p>
            <div className="tablewrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">SPORT</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">TOTAL</th>
                    <th scope="col">VERIFIED</th>
                    <th scope="col">EXPERIMENTAL</th>
                    <th scope="col">PENDING</th>
                    <th scope="col">REJECTED</th>
                    <th scope="col">LAST PREDICTION</th>
                  </tr>
                </thead>
                <tbody>
                  {hc.sports.map(s => (
                    <tr key={s.sport}>
                      <td>{s.label}</td>
                      <td>
                        <span className={`tag ${s.status === 'active' ? 'status-verified' : 'status-unavailable'}`}>
                          {s.status === 'active' ? 'ACTIVE' : 'UNAVAILABLE'}
                        </span>
                      </td>
                      <td>{s.total}</td>
                      <td>{s.verified}</td>
                      <td>{s.experimental}</td>
                      <td>{s.pending}</td>
                      <td>{s.rejected}</td>
                      <td>{s.last_prediction_at ? when(s.last_prediction_at) : 'Unavailable'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">3. FANTASYEDGE &amp; FROZEN HASH INTEGRITY</div>
            <div className="statgrid" style={{ marginTop: 12 }}>
              <div className="stat">
                <strong>{hc.fantasy.bundle.status === 'ok' ? (hc.fantasy.bundle.model_version ?? hc.fantasy.bundle.bundle_id) : 'Unavailable'}</strong>
                <small>{hc.fantasy.bundle.status === 'ok' ? `WEEK ${hc.fantasy.bundle.week ?? '–'}` : (hc.fantasy.bundle.reason ?? 'NO BUNDLE')}</small>
              </div>
              <div className="stat"><strong>{hc.fantasy.playoff_research_status}</strong><small>PLAYOFF RESEARCH</small></div>
              <div className="stat"><strong>{hc.fantasy.split_return_yards_supported ? 'KR + PR Split' : 'Unavailable'}</strong><small>RETURN YARDAGE</small></div>
              <div className="stat">
                <strong>{hc.fantasy.frozen_hashes.verified ? `Verified (${hc.fantasy.frozen_hashes.checked})` : hc.fantasy.frozen_hashes.status}</strong>
                <small>FROZEN SHA-256</small>
              </div>
            </div>
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">4. MODEL ACCURACY &amp; 5. CALIBRATION (VERIFIED ONLY)</div>
            {hc.model_accuracy.status === 'verified' ? (
              <div className="statgrid" style={{ marginTop: 12 }}>
                <div className="stat">
                  <strong className="green">{pct(hc.model_accuracy.hit_rate)}</strong>
                  <small>
                    {hc.model_accuracy.hit_rate_wilson_95
                      ? `95% CI ${(hc.model_accuracy.hit_rate_wilson_95[0] * 100).toFixed(1)}–${(hc.model_accuracy.hit_rate_wilson_95[1] * 100).toFixed(1)}% (n=${hc.model_accuracy.verified_settled_n})`
                      : `n=${hc.model_accuracy.verified_settled_n}`}
                  </small>
                </div>
                <div className="stat"><strong>{hc.model_accuracy.brier != null ? hc.model_accuracy.brier.toFixed(4) : 'Unavailable'}</strong><small>BRIER SCORE</small></div>
                <div className="stat"><strong>{hc.model_accuracy.log_loss != null ? hc.model_accuracy.log_loss.toFixed(4) : 'Unavailable'}</strong><small>LOG LOSS</small></div>
                <div className="stat"><strong>{hc.calibration.ece != null ? hc.calibration.ece.toFixed(4) : 'Unavailable'}</strong><small>CALIBRATION ECE</small></div>
              </div>
            ) : (
              <p className="muted" style={{ marginTop: 8 }}>Unavailable: {hc.model_accuracy.reason ?? 'No verified settled predictions yet.'}</p>
            )}
            {hc.calibration.bins.length > 0 && (
              <div className="tablewrap" style={{ marginTop: 12 }}>
                <table className="table">
                  <thead><tr><th scope="col">BIN</th><th scope="col">N</th><th scope="col">MODEL PROB</th><th scope="col">OBSERVED</th></tr></thead>
                  <tbody>
                    {hc.calibration.bins.map(b => (
                      <tr key={b.bin}><td>{b.bin}</td><td>{b.n}</td><td>{pct(b.mean_model_prob)}</td><td>{pct(b.observed_rate)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">6. GRADING BACKLOG &amp; 7. DATA FRESHNESS</div>
            <div className="statgrid" style={{ marginTop: 12 }}>
              <div className="stat"><strong>{hc.grading_backlog.ungraded_overdue}</strong><small>OVERDUE UNGRADED</small></div>
              <div className="stat"><strong>{hc.grading_backlog.awaiting_result}</strong><small>AWAITING RESULT ({hc.grading_backlog.held_count} HELD)</small></div>
              <div className="stat"><strong>{hc.data_freshness.latest_result_date ?? 'Unavailable'}</strong><small>LATEST RESULT DATE</small></div>
              <div className="stat"><strong>{hc.data_freshness.schedule_last_changed ? when(hc.data_freshness.schedule_last_changed) : 'Unavailable'}</strong><small>SCHEDULE UPDATED</small></div>
            </div>
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">8. DATABASE STORAGE &amp; 9. SCHEDULER HEALTH</div>
            <div className="statgrid" style={{ marginTop: 12 }}>
              <div className="stat"><strong>{hc.database_storage.backend}</strong><small>DB ENGINE ({hc.database_storage.status})</small></div>
              <div className="stat"><strong>{hc.database_storage.size_mb != null ? `${hc.database_storage.size_mb} MB` : 'Unavailable'}</strong><small>{hc.database_storage.size_note ?? 'STORAGE SIZE'}</small></div>
              <div className="stat"><strong>{hc.database_storage.tables.ledger_entries ?? 'Unavailable'}</strong><small>LEDGER ENTRIES</small></div>
              <div className="stat"><strong>{hc.scheduler_health.alerts.length}</strong><small>SCHEDULER ALERTS</small></div>
            </div>
            {hc.scheduler_health.alerts.length > 0 && (
              <ul className="muted small" style={{ marginTop: 10 }}>
                {hc.scheduler_health.alerts.map(a => <li key={a}>{a}</li>)}
              </ul>
            )}
          </section>

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="eyebrow">10. BACKUPS · 11. SECURITY · 12. CONTINUOUS LEARNING · 13. RESOURCE USAGE</div>
            <div className="statgrid" style={{ marginTop: 12 }}>
              <div className="stat"><strong>{hc.backups.status.toUpperCase()}</strong><small>BACKUPS (RESTORE: {hc.backups.restore_warning})</small></div>
              <div className="stat"><strong>{hc.security.status}</strong><small>PLAYOFF AUTH: {hc.security.playoff_research_auth}</small></div>
              <div className="stat"><strong>{hc.continuous_learning.eligible_rows} / {hc.continuous_learning.excluded_rows}</strong><small>LEARNING ELIGIBLE / EXCLUDED</small></div>
              <div className="stat">
                <strong>{hc.resource_usage.process_rss_mb != null ? `${hc.resource_usage.process_rss_mb} MB` : 'Unavailable'}</strong>
                <small>{hc.resource_usage.disk ? `DISK FREE ${hc.resource_usage.disk.free_gb} GB` : 'DISK UNAVAILABLE'}</small>
              </div>
            </div>
            <p className="muted small" style={{ marginTop: 10 }}>
              {hc.backups.note} · Checked {when(hc.checked_at)}.
            </p>
          </section>
        </>
      )}
    </main>
  );
}
