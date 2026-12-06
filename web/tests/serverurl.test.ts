import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/sync/server_url.json';
import { serverUrlOk } from '../src/core/sync/serverurl';

describe('serverUrlOk (spec/sync.md §Server URL)', () => {
  it.each(fixture.accepted)('accepts %s', (url) => expect(serverUrlOk(url)).toBe(true));
  it.each(fixture.refused)('refuses %s', (url) => expect(serverUrlOk(url)).toBe(false));
});
