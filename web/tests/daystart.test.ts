// spec/fixtures/journal/day_start.json: the same journal day on every client.
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/journal/day_start.json';
import { VAULT_SETTINGS_ID, dayStartsAtOf, localDate } from '../src/state/workspace';

describe('journal day start', () => {
  it('settings object id', () => expect(fixture.settings_object.id).toBe(VAULT_SETTINGS_ID));
  it('reads day_starts_at', () => {
    for (const c of fixture.read) expect(dayStartsAtOf(c.value), String(c.value)).toBe(c.hour);
  });
  it('journal date of a local time', () => {
    for (const c of fixture.journal_date) {
      const [d, t] = c.local_time.split('T') as [string, string];
      const [y, m, day] = d.split('-').map(Number) as [number, number, number];
      const [hh, mm] = t.split(':').map(Number) as [number, number];
      expect(localDate(new Date(y, m - 1, day, hh, mm), c.day_starts_at), c.local_time).toBe(c.date);
    }
  });
});
