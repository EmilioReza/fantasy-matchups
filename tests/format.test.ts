import { describe, expect, it } from 'vitest';
import { pctPair } from '../src/format.ts';

describe('win percentages', () => {
  it('always add up to 100, even when both sides sit on .5', () => {
    expect(pctPair(0.505)).toEqual({ home: '51%', away: '49%' });
    expect(pctPair(0.495)).toEqual({ home: '50%', away: '50%' });
    for (let i = 0; i <= 1000; i++) {
      const { home, away } = pctPair(i / 1000);
      expect(parseInt(home) + parseInt(away)).toBe(100);
    }
  });
  it('clamps out-of-range input', () => {
    expect(pctPair(1.2)).toEqual({ home: '100%', away: '0%' });
    expect(pctPair(-0.1)).toEqual({ home: '0%', away: '100%' });
  });
});

import { nextSort } from '../src/views/Matchup.tsx';
describe('nextSort', () => {
  it('cycles best first, worst first, then ESPN order', () => {
    const a = nextSort(null, 'actual');
    expect(a).toEqual({ key: 'actual', dir: 'desc' });
    const b = nextSort(a, 'actual');
    expect(b).toEqual({ key: 'actual', dir: 'asc' });
    expect(nextSort(b, 'actual')).toBe(null);
  });
  it('switching column starts at best first', () => {
    expect(nextSort({ key: 'actual', dir: 'asc' }, 'proj')).toEqual({ key: 'proj', dir: 'desc' });
  });
});
