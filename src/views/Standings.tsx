// Standings now, and projected to the end of the regular season.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Core } from '../data.ts';
import { loadWeek } from '../data.ts';
import { fmt0, fmt1, pctOdds } from '../format.ts';
import { SEASON_TRIALS, currentOrder, openWeeks, projectSeason, remainingGames } from '../lib/standings.ts';
import type { Team, Week } from '../lib/types.ts';
import { useMyTeam } from '../myTeam.ts';
import { TeamLogo, record } from './common.tsx';

function TeamCell({ team }: { team: Team }) {
  return (
    <th scope="row" class="col-player">
      <a class="pl st-team" href={`#/team/${team.teamId}`}>
        <TeamLogo team={team} size={28} />
        <span class="pl-text">
          <span class="pl-name">{team.owner || team.name}</span>
          {team.owner && <span class="pl-meta">{team.name}</span>}
        </span>
      </a>
    </th>
  );
}

/** "W3": current run of the same result. */
function streak(team: Team): string {
  const rs = team.results.filter((r) => r.result != null).sort((a, b) => b.matchupPeriod - a.matchupPeriod);
  if (!rs.length) return '–';
  const n = rs.findIndex((r) => r.result !== rs[0].result);
  return `${rs[0].result}${n < 0 ? rs.length : n}`;
}

export function StandingsView({ core }: { core: Core }) {
  const [myTeam] = useMyTeam(core);
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const teams = useMemo(() => [...core.teams.values()], [core]);
  const seasonWeeks = core.meta.regularSeasonWeeks ?? Math.max(...core.meta.matchupPeriods);
  const spots = core.meta.playoffTeams ?? 4;
  const open = useMemo(() => openWeeks(teams, core.meta.matchupPeriods, seasonWeeks), [core]);
  useEffect(() => {
    let live = true;
    setErr(null);
    Promise.all(open.map(loadWeek)).then((w) => live && setWeeks(w), (e) => live && setErr(e.message));
    return () => { live = false; };
  }, [open]);
  const order = useMemo(() => currentOrder(teams, seasonWeeks), [core]);
  const projected = useMemo(() => (weeks ? projectSeason(teams, remainingGames(teams, weeks), seasonWeeks, spots) : null), [core, weeks]);

  const rowClass = (id: number, i: number) => `${id === myTeam ? 'is-mine' : ''} ${i === spots - 1 ? 'is-cut' : ''}`;
  return (
    <article class="standings">
      <nav class="crumbs" aria-label="Breadcrumb">
        <a href="#/">← Scoreboard</a>
      </nav>
      <div class="page-head">
        <div>
          <h1>Standings</h1>
          <p class="muted">The top {spots} make the playoffs after week {seasonWeeks}.</p>
        </div>
      </div>

      <section class="card" aria-labelledby="st-now">
        <h2 id="st-now" class="box-title">Current</h2>
        <div class="table-wrap" tabIndex={0} role="region" aria-label="Current standings">
          <table class="box-table st-table">
            <thead>
              <tr>
                <th scope="col" class="num st-rank">#</th>
                <th scope="col" class="col-player">Team</th>
                <th scope="col" class="num">Record</th>
                <th scope="col" class="num">Streak</th>
                <th scope="col" class="num" title="Points for, including the week in progress">PF</th>
                <th scope="col" class="num" title="Points against, including the week in progress">PA</th>
              </tr>
            </thead>
            <tbody>
              {order.map((id, i) => {
                const t = core.teams.get(id)!;
                return (
                  <tr key={id} class={rowClass(id, i)}>
                    <td class="num st-rank">{i + 1}</td>
                    <TeamCell team={t} />
                    <td class="num strong">{record(t)}</td>
                    <td class="num">{streak(t)}</td>
                    <td class="num">{fmt0(t.record.pointsFor)}</td>
                    <td class="num">{fmt0(t.record.pointsAgainst)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p class="muted small st-note">Records count finished weeks. Ties are broken by head-to-head record, then points for. PF and PA include the week in progress.</p>
      </section>

      <section class="card" aria-labelledby="st-proj">
        <h2 id="st-proj" class="box-title">Projected final</h2>
        {err && <p class="banner warn">{err}</p>}
        {!projected && !err && <p class="loading st-note">Playing out the season…</p>}
        {projected && (
          <>
            <div class="table-wrap" tabIndex={0} role="region" aria-label="Projected final standings">
              <table class="box-table st-table">
                <thead>
                  <tr>
                    <th scope="col" class="num st-rank">#</th>
                    <th scope="col" class="col-player">Team</th>
                    <th scope="col" class="num" title="Average final wins and losses">Avg record</th>
                    <th scope="col" class="num" title={`Chance of finishing in the top ${spots}`}>Playoffs</th>
                    <th scope="col" class="num" title="Chance of finishing first">1st</th>
                    <th scope="col" class="num" title="Projected points for">PF</th>
                  </tr>
                </thead>
                <tbody>
                  {projected.map((r, i) => (
                    <tr key={r.teamId} class={rowClass(r.teamId, i)}>
                      <td class="num st-rank">{i + 1}</td>
                      <TeamCell team={core.teams.get(r.teamId)!} />
                      <td class="num strong">{fmt1(r.wins)}-{fmt1(r.losses)}</td>
                      <td class="num">{pctOdds(r.playoffs)}</td>
                      <td class="num">{pctOdds(r.first)}</td>
                      <td class="num">{fmt0(r.pointsFor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p class="muted small st-note">
              {open.length
                ? `Plays out the remaining matchups ${SEASON_TRIALS.toLocaleString('en-US')} times using each one's win chance on this site. It assumes today's rosters and planned lineups, so trades, pickups and new injuries will move it.`
                : 'The regular season is over; these are the final records.'}
            </p>
          </>
        )}
      </section>
    </article>
  );
}
