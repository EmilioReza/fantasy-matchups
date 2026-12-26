import { describe, expect, it } from 'vitest';
import { parsePlayers } from '../src/lib/espn.ts';
import { playedSince } from '../src/lib/pipeline.ts';

const log = (sp: number, pts: number) => ({ seasonId: 2027, statSplitTypeId: 5, statSourceId: 0, scoringPeriodId: sp, appliedTotal: pts, stats: { 42: 1 } });
const kona = {
  players: [{
    player: {
      id: 1, fullName: 'A', proTeamId: 7, eligibleSlots: [], injuryStatus: 'ACTIVE',
      stats: [
        { seasonId: 2027, statSplitTypeId: 0, statSourceId: 0, scoringPeriodId: 0, appliedAverage: 29, stats: { 42: 3 } },
        log(1, 40), log(2, 42), log(3, 5),
      ],
    },
  }],
};

describe('season averages', () => {
  it('leave out a game that is still being played', () => {
    const [p] = parsePlayers(kona, 2027, {}, (team, sp) => team === 7 && sp === 3);
    expect([p.fpgSeason, p.gamesPlayed]).toEqual([41, 2]);
  });
  it('count it once it is final', () => {
    const [p] = parsePlayers(kona, 2027, {});
    expect([p.fpgSeason, p.gamesPlayed]).toEqual([29, 3]);
  });
});

describe('automatic refresh check', () => {
  const board = (state: string) => ({ events: [{ date: '2026-12-25T17:00Z', competitions: [{ status: { type: { state } } }] }] });
  it('fires for games on or finished since the data was made', () => {
    expect(playedSince(board('post'), Date.parse('2026-12-25T13:50Z'))).toBe(true);
    expect(playedSince(board('in'), Date.parse('2026-12-25T18:00Z'))).toBe(true);
  });
  it('does not fire before tip-off or once the data is newer', () => {
    expect(playedSince(board('pre'), Date.parse('2026-12-25T13:50Z'))).toBe(false);
    expect(playedSince(board('post'), Date.parse('2026-12-26T13:50Z'))).toBe(false);
  });
});
