// The `…/#setup=<master token>` link that start.sh prints (docs/self-hosting.md). The fragment
// never reaches the server; the app reads it once and removes it from the address bar.

/** The master token in a `#setup=<token>` fragment, or ''. */
export function setupTokenFromHash(hash: string): string {
  const match = /(?:^#|&)setup=([^&]+)/.exec(hash);
  return match ? decodeURIComponent(match[1] ?? '').trim() : '';
}

/** Reads the token from the current URL and strips it so it stays out of history. */
export function takeSetupTokenFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const token = setupTokenFromHash(window.location.hash);
  if (token !== '') window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return token;
}
