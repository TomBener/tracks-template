// Readable mirror of the visitor's access scope set by middleware.ts
// (`sport` for activities-only temporary links, `all` for full access).
// Absent in local development (`pnpm dev`) and for older owner sessions,
// both of which have full access. Real access control is always enforced
// on the server via the HttpOnly auth cookie.
export const SCOPE_COOKIE = '__Host-tracks_scope';

export const hasTravelAccess = (): boolean => {
  if (typeof document === 'undefined') return true;
  const value = document.cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SCOPE_COOKIE}=`))
    ?.slice(SCOPE_COOKIE.length + 1);
  return value !== 'sport';
};
