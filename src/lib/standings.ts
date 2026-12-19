// Standings: today's order, and where the season is heading if each remaining matchup is played out
// at the win chance shown on its page.
import { rng } from './model.ts';
import type { Team, Week } from './types.ts';

export const SEASON_TRIALS = 10_000;

export interface SeasonGame {
  homeId: number;
  awayId: number;
  pHome: number;
  homePts: number;
  awayPts: number;
}

export interface ProjectedRow {
  teamId: number;
  /** Average final wins and losses over the simulated seasons (a tie is half of each). */
  wins: number;
  losses: number;
  pointsFor: number;
  playoffs: number;
  first: number;
}

/** teamId → opponentId → wins over them (a tie is half a win). */
type HeadToHead = Map<number, Map<number, number>>;

const addWin = (h: HeadToHead, a: number, b: number, v: number) => {
  let row = h.get(a);
  if (!row) h.set(a, (row = new Map()));
  row.set(b, (row.get(b) ?? 0) + v);
};

/** Regular-season results that are settled. */
const decided = (t: Team, seasonWeeks: number) => t.results.filter((r) => r.result != null && r.matchupPeriod <= seasonWeeks);

/**
 * ESPN's order for this league: record, then head-to-head record among the tied teams, then points for.
 */
export function rankTeams(teams: { teamId: number; pct: number; pointsFor: number }[], h2h: HeadToHead): number[] {
  const tiePct = new Map<number, number>();
  for (const t of teams) {
    let won = 0;
    let played = 0;
    for (const o of teams) {
      if (o.teamId === t.teamId || Math.abs(o.pct - t.pct) > 1e-9) continue;
      const w = h2h.get(t.teamId)?.get(o.teamId) ?? 0;
      won += w;
      played += w + (h2h.get(o.teamId)?.get(t.teamId) ?? 0);
    }
    tiePct.set(t.teamId, played ? won / played : 0.5);
  }
  return [...teams]
    .sort((a, b) => {
      if (Math.abs(a.pct - b.pct) > 1e-9) return b.pct - a.pct;
      return tiePct.get(b.teamId)! - tiePct.get(a.teamId)! || b.pointsFor - a.pointsFor;
    })
    .map((t) => t.teamId);
}

function soFar(teams: Team[], seasonWeeks: number) {
  const h2h: HeadToHead = new Map();
  const wins = new Map<number, number>();
  const games = new Map<number, number>();
  const points = new Map<number, number>();
  for (const t of teams) {
    const rs = decided(t, seasonWeeks);
    let w = 0;
    for (const r of rs) {
      const v = r.result === 'W' ? 1 : r.result === 'T' ? 0.5 : 0;
      w += v;
      if (v) addWin(h2h, t.teamId, r.opponentId, v);
    }
    wins.set(t.teamId, w);
    games.set(t.teamId, rs.length);
    points.set(t.teamId, rs.reduce((a, r) => a + r.pointsFor, 0));
  }
  return { h2h, wins, games, points };
}

/** Team ids in today's standings order (finished weeks only). */
export function currentOrder(teams: Team[], seasonWeeks: number): number[] {
  const s = soFar(teams, seasonWeeks);
  return rankTeams(
    teams.map((t) => ({
      teamId: t.teamId,
      pct: s.games.get(t.teamId) ? s.wins.get(t.teamId)! / s.games.get(t.teamId)! : 0,
      pointsFor: t.record.pointsFor,
    })),
    s.h2h,
  );
}

/** Regular-season weeks that still have a matchup to settle. */
export function openWeeks(teams: Team[], periods: number[], seasonWeeks: number): number[] {
  return periods.filter((p) => p <= seasonWeeks && teams.some((t) => !t.results.some((r) => r.matchupPeriod === p && r.result != null)));
}

/** The unsettled matchups in those weeks. */
export function remainingGames(teams: Team[], weeks: Week[]): SeasonGame[] {
  const done = new Set(teams.flatMap((t) => t.results.filter((r) => r.result != null).map((r) => r.matchupId)));
  return weeks.flatMap((w) =>
    w.matchups
      .filter((m) => !done.has(m.matchupId))
      .map((m) => ({ homeId: m.home.teamId, awayId: m.away.teamId, pHome: m.home.winProb, homePts: m.home.projected, awayPts: m.away.projected })),
  );
}

/** Play out the remaining matchups many times. Best average record first. */
export function projectSeason(teams: Team[], remaining: SeasonGame[], seasonWeeks: number, playoffTeams: number, trials = SEASON_TRIALS, seed = 2027): ProjectedRow[] {
  const s = soFar(teams, seasonWeeks);
  const left = new Map<number, number>();
  // Points only break ties left after head-to-head, so the projected total is enough.
  const points = new Map(s.points);
  for (const g of remaining) {
    for (const [id, pts] of [[g.homeId, g.homePts], [g.awayId, g.awayPts]]) {
      left.set(id, (left.get(id) ?? 0) + 1);
      points.set(id, (points.get(id) ?? 0) + pts);
    }
  }
  const total = (id: number) => s.games.get(id)! + (left.get(id) ?? 0);
  const tally = new Map(teams.map((t) => [t.teamId, { wins: 0, playoffs: 0, first: 0 }]));
  const rand = rng(seed);
  for (let n = 0; n < trials; n++) {
    const wins = new Map(s.wins);
    const h2h: HeadToHead = new Map([...s.h2h].map(([id, row]) => [id, new Map(row)]));
    for (const g of remaining) {
      const homeWon = rand() < g.pHome;
      const [w, l] = homeWon ? [g.homeId, g.awayId] : [g.awayId, g.homeId];
      wins.set(w, wins.get(w)! + 1);
      addWin(h2h, w, l, 1);
    }
    const order = rankTeams(
      teams.map((t) => ({ teamId: t.teamId, pct: total(t.teamId) ? wins.get(t.teamId)! / total(t.teamId) : 0, pointsFor: points.get(t.teamId)! })),
      h2h,
    );
    order.forEach((id, i) => {
      const a = tally.get(id)!;
      a.wins += wins.get(id)!;
      if (i < playoffTeams) a.playoffs++;
      if (i === 0) a.first++;
    });
  }
  return teams
    .map((t) => {
      const a = tally.get(t.teamId)!;
      const wins = a.wins / trials;
      return {
        teamId: t.teamId, wins, losses: total(t.teamId) - wins, pointsFor: points.get(t.teamId)!,
        playoffs: a.playoffs / trials, first: a.first / trials,
      };
    })
    .sort((a, b) => b.wins - a.wins || b.playoffs - a.playoffs || b.pointsFor - a.pointsFor);
}
