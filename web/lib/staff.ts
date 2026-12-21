// Fail-closed staff authorization check for the Unified Health Center.
// Never grants staff access on tier alone or when EDGE_HEALTH_STAFF_EMAILS
// is absent, empty, or whitespace-only.

export function isStaffViewer(
  email: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const normalizedEmail = (email ?? '').trim().toLowerCase();
  if (!normalizedEmail) return false;

  const readKey = (env.EDGE_READ_API_KEY ?? '').trim();
  if (!readKey) return false;

  const allow = (env.EDGE_HEALTH_STAFF_EMAILS ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  if (allow.length === 0) return false;
  return allow.includes(normalizedEmail);
}
