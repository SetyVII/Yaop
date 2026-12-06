// spec/sync.md §Server URL: https for any host; plain http only for a host on the person's own
// network (loopback, private and CGNAT ranges, local names). Hostnames are judged by their
// text, never resolved. Fixture: spec/fixtures/sync/server_url.json.

export function serverUrlOk(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.hostname === '') return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol !== 'http:') return false;
  return isOwnNetworkHost(url.hostname);
}

function isOwnNetworkHost(host: string): boolean {
  if (host.startsWith('[')) return ownIPv6(host.slice(1, -1).toLowerCase());
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const name = host.toLowerCase().replace(/\.$/, '');
  if (name === 'localhost' || !name.includes('.')) return true;
  return ['.local', '.lan', '.internal', '.home.arpa'].some((suffix) => name.endsWith(suffix));
}

/** `::1`, `fc00::/7`, `fe80::/10`, on the WHATWG-serialized (compressed, lowercase) form. */
function ownIPv6(ip: string): boolean {
  if (ip === '::1') return true;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}
