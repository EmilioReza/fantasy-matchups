import { describe, expect, it } from 'vitest';
import { pctOdds, weekLabel } from '../src/format.ts';
import { currentOrder, openWeeks, projectSeason, rankTeams, remainingGames } from '../src/lib/standings.ts';
import type { Team, Week } from '../src/lib/types.ts';

/** [week, opponent, result, points for] */
const team = (teamId: number, rs: [number, number, 'W' | 'L' | 'T' | null, number][]): Team => ({
  teamId, name: `T${teamId}`, abbrev: 'T', owner: '', logo: null, roster: [],
  record: { wins: 0, losses: 0, ties: 0, pointsFor: rs.reduce((a, r) => a + r[3], 0), pointsAgainst: 0 },
  results: rs.map(([matchupPeriod, opponentId, result, pointsFor]) => ({
    matchupPeriod, opponentId, result, pointsFor, pointsAgainst: 0, matchupId: matchupPeriod * 100 + Math.min(teamId, opponentId),
  })),
});

describe('standings order', () => {
  it('breaks a tied record by head-to-head before points', () => {
    const teams = [team(1, [[1, 2, 'L', 900], [2, 3, 'W', 900]]), team(2, [[1, 1, 'W', 500], [2, 4, 'L', 500]]), team(3, [[2, 1, 'L', 1]]), team(4, [[2, 2, 'W', 1]])];
    expect(currentOrder(teams, 19)).toEqual([4, 2, 1, 3]);
  });
  it('uses points when head-to-head does not settle it', () => {
    expect(rankTeams([{ teamId: 1, pct: 0.5, pointsFor: 10 }, { teamId: 2, pct: 0.5, pointsFor: 20 }], new Map())).toEqual([2, 1]);
  });
  it('ignores playoff weeks', () => {
    const teams = [team(1, [[1, 2, 'W', 10], [20, 2, 'L', 10]]), team(2, [[1, 1, 'L', 10], [20, 1, 'W', 10]])];
    expect(currentOrder(teams, 19)).toEqual([1, 2]);
    expect(openWeeks(teams, [1, 2, 20, 21], 19)).toEqual([2]);
  });
});

describe('projected season', () => {
  const teams = [team(1, [[1, 2, 'W', 100], [2, 2, null, 40]]), team(2, [[1, 1, 'L', 90], [2, 1, null, 50]])];
  const game = (pHome: number) => [{ homeId: 1, awayId: 2, pHome, homePts: 100, awayPts: 120 }];
  it('adds expected wins and does not double count the live week', () => {
    const [a, b] = projectSeason(teams, game(0.25), 19, 1);
    expect(a.teamId).toBe(1);
    expect(a.wins).toBeCloseTo(1.25, 1);
    expect(a.wins + a.losses).toBeCloseTo(2);
    expect(a.wins + b.wins).toBeCloseTo(2);
    expect(a.pointsFor).toBe(200);
    expect(a.playoffs + b.playoffs).toBeCloseTo(1);
  });
  it('gives certain odds when nothing is left', () => {
    const [a, b] = projectSeason(teams, [], 19, 1);
    expect([a.teamId, a.first, b.first]).toEqual([1, 1, 0]);
  });
  it('skips matchups that already have a result', () => {
    const side = (teamId: number) => ({ teamId, actual: 0, projected: 1, gamesLeft: 0, winProb: 0.5 });
    const m = (matchupId: number) => ({ matchupId, home: side(1), away: side(2), winner: null, lineups: {} });
    const week = { matchupPeriod: 1, dates: [], finalDates: [], status: 'in_progress', matchups: [m(101), m(201)] } as Week;
    expect(remainingGames(teams, [week])).toHaveLength(1);
  });
});

describe('labels', () => {
  const dates = ['2026-12-21', '2026-12-27'];
  it('shows dates, and "current" for this week', () => {
    expect(weekLabel(10, 9, dates)).toBe('Week 10 (Dec 21 – Dec 27)');
    expect(weekLabel(9, 9, dates)).toBe('Week 9 (current)');
    expect(weekLabel(11, 9, undefined)).toBe('Week 11');
  });
  it('never rounds a live chance to 0 or 100', () => {
    expect([0, 0.001, 0.5, 0.999, 1].map(pctOdds)).toEqual(['0%', '<1%', '50%', '>99%', '100%']);
  });
});
