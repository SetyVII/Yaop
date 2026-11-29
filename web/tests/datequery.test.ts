import { describe, expect, it } from 'vitest';
import { dateSuggestions, mayBecomeDate, typeSlug } from '../src/core/query/datequery';
import { triggerOf } from '../src/editor/richText';
import { localDate } from '../src/state/workspace';

// Fixed reference: Saturday 2026-11-28 14:35
const NOW = new Date(2026, 10, 28, 14, 35);

describe('datequery', () => {
  it('parses today, tomorrow, yesterday, now in es/en', () => {
    expect(dateSuggestions('hoy', NOW)[0]).toMatchObject({ key: 'today', iso: '2026-11-28', hasTime: false, exact: true });
    expect(dateSuggestions('tomorrow', NOW)[0]).toMatchObject({ key: 'tomorrow', iso: '2026-11-29', hasTime: false, exact: true });
    expect(dateSuggestions('ayer', NOW)[0]).toMatchObject({ key: 'yesterday', iso: '2026-11-27', hasTime: false, exact: true });
    expect(dateSuggestions('ahora', NOW)[0]).toMatchObject({ key: 'now', iso: '2026-11-28T14:35', hasTime: true, exact: true });
  });

  it('parses day words with time', () => {
    expect(dateSuggestions('mañana 9', NOW)[0]).toMatchObject({ key: 'tomorrow', iso: '2026-11-29T09:00', hasTime: true });
    expect(dateSuggestions('friday 15:30', NOW)[0]).toMatchObject({ key: 'weekday', iso: '2026-12-04T15:30', hasTime: true });
  });

  it('parses offsets and solo times', () => {
    expect(dateSuggestions('+3', NOW)[0]).toMatchObject({ key: 'offset', iso: '2026-12-01', dayOffset: 3 });
    expect(dateSuggestions('-2w', NOW)[0]).toMatchObject({ key: 'offset', iso: '2026-11-14', dayOffset: -14 });
    expect(dateSuggestions('en 2 semanas', NOW)[0]).toMatchObject({ key: 'offset', iso: '2026-12-12', dayOffset: 14 });
    expect(dateSuggestions('15:30', NOW)[0]).toMatchObject({ key: 'time', iso: '2026-11-28T15:30', hasTime: true });
    expect(dateSuggestions('9am', NOW)[0]).toMatchObject({ key: 'time', iso: '2026-11-28T09:00', hasTime: true });
  });

  it('parses explicit dates and detects multi-word date phrases', () => {
    expect(dateSuggestions('2026-12-01', NOW)[0]).toMatchObject({ key: 'date', iso: '2026-12-01' });
    expect(dateSuggestions('1/12 18:00', NOW, true)[0]).toMatchObject({ key: 'date', iso: '2026-12-01T18:00', hasTime: true });
    expect(mayBecomeDate('en 2', NOW)).toBe(true);
    expect(mayBecomeDate('mañana 9:', NOW)).toBe(true);
    expect(typeSlug('Enlaces web')).toBe('enlaces-web');
  });
});

describe('editor triggers (+, @type/, @date)', () => {
  it('opens slash menu on + at start of empty block, but not mid-sentence', () => {
    expect(triggerOf('+', 1)).toEqual({ kind: 'slash', start: 0, query: '' });
    expect(triggerOf('+lib', 4)).toEqual({ kind: 'slash', start: 0, query: 'lib' });
    expect(triggerOf('2 + 2', 3)).toBeNull();
  });

  it('keeps @ open for @type/query and multi-word dates', () => {
    expect(triggerOf('@libro/deep', 11)).toEqual({ kind: 'at', start: 0, query: 'libro/deep' });
    expect(triggerOf('ver @mañana 9', 13)).toEqual({ kind: 'at', start: 4, query: 'mañana 9' });
    expect(triggerOf('ver @en 2 semanas', 17)).toEqual({ kind: 'at', start: 4, query: 'en 2 semanas' });
    expect(triggerOf('ver @hola mundo', 15)).toBeNull();
  });
});

describe('localDate dayStartsAt (§20)', () => {
  it('counts times before dayStartsAt for the previous day', () => {
    expect(localDate(new Date(2026, 10, 29, 1, 15), 0)).toBe('2026-11-29');
    expect(localDate(new Date(2026, 10, 29, 1, 15), 4)).toBe('2026-11-28');
    expect(localDate(new Date(2026, 10, 29, 3, 59), 4)).toBe('2026-11-28');
    expect(localDate(new Date(2026, 10, 29, 4, 0), 4)).toBe('2026-11-29');
  });
});
