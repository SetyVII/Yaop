// Client-side recovery phrase backup (.txt / .md) and parser.
// Generated and parsed strictly in memory in the browser; never sent to the server.

export type RecoveryFileFormat = 'txt' | 'md';

export interface RecoveryFileOptions {
  format: RecoveryFileFormat;
  lang: 'es' | 'en';
  vaultName?: string;
  username?: string;
  serverUrl?: string;
  createdAt?: Date;
}

export interface RecoveryFile {
  filename: string;
  content: string;
  mime: string;
}

/** Formats the 24 recovery words into a human-readable .txt or .md backup file. */
export function formatRecoveryFile(phrase: string, options: RecoveryFileOptions): RecoveryFile {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const date = (options.createdAt ?? new Date()).toISOString().slice(0, 10);
  const isEs = options.lang === 'es';
  const vault = options.vaultName?.trim() ?? '';
  const user = options.username?.trim() ?? '';
  const server = options.serverUrl?.trim() ?? '';
  const slug = sanitizeSlug(vault || user);
  const base = isEs ? 'yaop-palabras-recuperacion' : 'yaop-recovery-words';
  const filename = `${slug ? `${base}-${slug}` : base}.${options.format}`;

  const numbered = words.map((word, index) => `${String(index + 1).padStart(2, ' ')}. ${word}`);
  const singleLine = words.join(' ');

  if (options.format === 'md') {
    const lines: string[] = [
      isEs ? '# YAOP — Frase de recuperación (24 palabras)' : '# YAOP — Recovery Phrase (24 words)',
      '',
      isEs
        ? '> **AVISO DE SEGURIDAD:** Cualquiera con estas 24 palabras puede descifrar toda tu bóveda. Guarda este archivo en un lugar seguro (gestor de contraseñas, USB cifrado o en papel) y bórralo de la carpeta Descargas.'
        : '> **SECURITY WARNING:** Anyone with these 24 words can decrypt your entire vault. Store this file somewhere safe (password manager, encrypted USB, or paper) and delete it from your Downloads folder.',
      '',
    ];
    if (vault !== '') lines.push(`- **${isEs ? 'Bóveda' : 'Vault'}:** ${vault}`);
    if (user !== '') lines.push(`- **${isEs ? 'Usuario' : 'Username'}:** ${user}`);
    if (server !== '') lines.push(`- **${isEs ? 'Servidor' : 'Server'}:** ${server}`);
    lines.push(`- **${isEs ? 'Fecha' : 'Date'}:** ${date}`);
    lines.push('', isEs ? '## 24 palabras' : '## 24 words', '');
    lines.push(...words.map((word, index) => `${index + 1}. \`${word}\``));
    lines.push('', isEs ? '## En una sola línea (para copiar y pegar)' : '## Single line (for copy & paste)', '', '```text', singleLine, '```', '');
    return { filename, content: lines.join('\n'), mime: 'text/markdown;charset=utf-8' };
  }

  const lines: string[] = [
    isEs ? 'YAOP - Frase de recuperacion (24 palabras)' : 'YAOP - Recovery Phrase (24 words)',
    '==========================================',
    '',
    isEs
      ? 'AVISO: Cualquiera con estas 24 palabras puede descifrar tu boveda.'
      : 'WARNING: Anyone with these 24 words can decrypt your vault.',
    isEs
      ? 'Guardalo en un lugar seguro (gestor de contrasenas, USB cifrado o papel) y borralo de Descargas.'
      : 'Keep it somewhere safe (password manager, encrypted USB, or paper) and delete it from Downloads.',
    '',
  ];
  if (vault !== '') lines.push(`${isEs ? 'Boveda' : 'Vault'}: ${vault}`);
  if (user !== '') lines.push(`${isEs ? 'Usuario' : 'Username'}: ${user}`);
  if (server !== '') lines.push(`${isEs ? 'Servidor' : 'Server'}: ${server}`);
  lines.push(`${isEs ? 'Fecha' : 'Date'}: ${date}`, '', ...numbered, '', singleLine, '');
  return { filename, content: lines.join('\n'), mime: 'text/plain;charset=utf-8' };
}

/**
 * Extracts a 24-word BIP39 phrase from a .txt, .md, or pasted note.
 * Supports numbered lists (`1. word` / `1. \`word\``), single-line phrases, and
 * mixed documents with headers/warnings. Returns lowercase space-separated words or null.
 */
export function extractRecoveryPhrase(text: string, wordlist: readonly string[]): string | null {
  const dict = new Set(wordlist);
  const lines = text.split(/\r?\n/);

  // 1. Prefer an explicit numbered list 1..24 (matches our .txt and .md exports and handwritten lists).
  const numbered = new Map<number, string>();
  for (const rawLine of lines) {
    const match = /^\s*(?:[-*]\s*)?(\d{1,2})\s*[.):\-]\s*`?([a-zA-Z]+)`?\s*$/.exec(rawLine);
    if (!match) continue;
    const idx = Number(match[1]);
    const word = match[2]!.toLowerCase();
    if (idx >= 1 && idx <= 24 && dict.has(word) && !numbered.has(idx)) {
      numbered.set(idx, word);
    }
  }
  if (numbered.size === 24) {
    const ordered: string[] = [];
    for (let i = 1; i <= 24; i++) ordered.push(numbered.get(i)!);
    return ordered.join(' ');
  }

  // 2. Check for a single line containing exactly 24 BIP39 words.
  for (const rawLine of lines) {
    const tokens = rawLine
      .replace(/`/g, ' ')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 24 && tokens.every((w) => dict.has(w))) {
      return tokens.join(' ');
    }
  }

  // 3. Fallback: scan tokens in order for a contiguous run of 24 BIP39 words.
  const allTokens = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let run: string[] = [];
  for (const token of allTokens) {
    if (dict.has(token)) {
      run.push(token);
      if (run.length === 24) return run.join(' ');
    } else {
      run = [];
    }
  }

  return null;
}

function sanitizeSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}
