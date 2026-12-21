// Fail-closed staff authorization gate for the Unified Health Center.
//
// Security HOLD: Edge accounts.signup currently issues member sessions on
// self-supplied, unverified email addresses. An email allowlist alone cannot
// distinguish a trusted staff operator from a self-registered account using an
// allowlisted email. Staff-only functionality MUST remain disabled until
// trusted, server-verified staff identity assurance is established.

export const TRUSTED_STAFF_IDENTITY_ENABLED = false;

export type StaffIdentityContext = {
  email: string | null | undefined;
  staffVerified?: boolean;
};

export function isStaffViewer(
  identity: string | StaffIdentityContext | null | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  // Hard fail-closed gate until trusted staff identity verification is implemented
  // and independently verified.
  if (!TRUSTED_STAFF_IDENTITY_ENABLED) return false;

  const email = typeof identity === 'string' ? identity : identity?.email;
  const staffVerified = typeof identity === 'object' && identity !== null && identity.staffVerified === true;
  if (!staffVerified) return false;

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
