import { describe, expect, it } from 'vitest';
import { resolveMyTeam } from '../src/myTeam.ts';

const teams = new Map<number, any>([
  [3, { teamId: 3, owner: 'Chad' }],
  [7, { teamId: 7, owner: 'Emilio' }],
]);

describe('resolveMyTeam', () => {
  it('defaults to Emilio', () => expect(resolveMyTeam(null, { teams })).toBe(7));
  it('uses the saved team', () => expect(resolveMyTeam('3', { teams })).toBe(3));
  it('respects choosing nobody', () => expect(resolveMyTeam('none', { teams })).toBe(null));
  it('falls back to the default for a team that no longer exists', () => expect(resolveMyTeam('99', { teams })).toBe(7));
});
