// Pieces shared by the settings sections: the searchable row and its matcher.

import type { ReactNode } from 'react';

export function Row({
  label,
  hint,
  query,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  query: string;
  wide?: boolean;
  children?: ReactNode;
}) {
  if (!rowMatches(query, label, hint)) return null;
  return (
    <div className="settings-row" data-wide={wide ? 'true' : 'false'}>
      <div className="settings-row-head">
        <span className="settings-label">{label}</span>
        {hint === undefined || hint === '' ? null : <span className="settings-hint">{hint}</span>}
      </div>
      <div className="settings-control">{children}</div>
    </div>
  );
}

function rowMatches(query: string, ...labels: Array<string | undefined>): boolean {
  if (query === '') return true;
  return labels.some((label) => label !== undefined && normalize(label).includes(query));
}

export function normalize(value: string): string {
  return value.trim().toLowerCase();
}
