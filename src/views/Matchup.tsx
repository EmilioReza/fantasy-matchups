import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Core } from '../data.ts';
import { loadWeek } from '../data.ts';
import { dayLabel, fmt0, fmt1, pctPair, shortRange } from '../format.ts';
import {
  MODEL, expectedRemaining, isTodayGame, playerFpg, matchupSeed, projectTeam, round1, toSimPlayer, weekPoints, winProbability, type SimPlayer,
} from '../lib/model.ts';
import {
  clearOverrides, loadOverrides, overrideKey, readKey, saveOverrides, setDay, setField, setPickup, writeKey,
  type MatchupOverrides,
} from '../lib/overrides.ts';
import { pickupRow } from '../lib/pickup.ts';
import type { LineupRow, Matchup, Week } from '../lib/types.ts';
import { Headshot, StatusChip, TeamLogo, WinBar, WinPct, firstName } from './common.tsx';

type FpgSource = 'season' | 'last15';
const FPG_KEY = 'fmp:fpgSource';

/** Text input that only commits parseable numbers, so typing "33." is not clobbered. */
function NumInput(props: {
  value: number | null;
  placeholder?: string;
  label: string;
  edited?: boolean;
  step?: string;
  onCommit: (v: number | undefined) => void;
  class?: string;
}) {
  const [text, setText] = useState(props.value == null ? '' : String(props.value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(props.value == null ? '' : String(props.value));
  }, [props.value]);
  return (
    <span class={`inp-wrap ${props.edited ? 'edited' : ''}`}>
      <input
        class={`num-input num ${props.class ?? ''}`}
        type="text"
        inputMode="decimal"
        aria-label={props.label}
        placeholder={props.placeholder}
        value={text}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(props.value == null ? '' : String(props.value));
        }}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          if (t.trim() === '') return props.onCommit(undefined);
          const v = Number(t);
          if (Number.isFinite(v)) props.onCommit(v);
        }}
      />
    </span>
  );
}

interface TeamCalc {
  teamId: number;
  rows: LineupRow[];
  sims: SimPlayer[];
  proj: { actual: number; projected: number; gamesLeft: number };
}

function useMatchupCalc(core: Core, week: Week | null, m: Matchup | undefined, ov: MatchupOverrides, src: FpgSource): TeamCalc[] {
  return useMemo(() => {
    if (!m || !week) return [];
    // Edits on days that have since gone final are ignored: official points win.
    const final = new Set(week.finalDates);
    const live: MatchupOverrides = {};
    for (const [pid, o] of Object.entries(ov)) {
      const days = o.days ? Object.fromEntries(Object.entries(o.days).filter(([d]) => !final.has(d))) : undefined;
      live[pid] = days ? { ...o, days } : o;
    }
    ov = live;
    return [m.home.teamId, m.away.teamId].map((teamId) => {
      const pickups = Object.entries(ov)
        .filter(([, o]) => o.addTo === teamId)
        .map(([pid]) => core.players.get(Number(pid)))
        .filter((p) => p != null)
        .map((p) => pickupRow(p, week, core.schedule.proTeams[p.proTeam]?.games ?? [], core.meta.todayET));
      // Finished weeks carry no current lineup: a row is a starter if it held a starting slot on any day,
      // so a what-if toggle swaps it relative to how the week was actually played.
      const official = week.status === 'final'
        ? (m.lineups[teamId] ?? []).map((r) => ({ ...r, starter: Object.values(r.dailyStarter).some(Boolean) }))
        : m.lineups[teamId] ?? [];
      const rows = [...official, ...pickups];
      const sims = rows.map((r) => {
        const base = src === 'last15' ? core.players.get(r.playerId)?.fpgLast15 ?? r.fpg : r.fpg;
        return toSimPlayer(r, ov[r.playerId], base);
      });
      const proj = projectTeam(sims);
      // "So far" stays the points actually scored; a number typed over today's game only moves the projection.
      for (const [i, r] of rows.entries()) {
        const o = ov[r.playerId];
        for (const d of Object.keys(o?.days ?? {})) {
          if (!isTodayGame(r.dailyStatus[d])) continue;
          const counted = o?.starter !== undefined ? o.starter : !!r.dailyStarter[d];
          if (counted && sims[i]) proj.actual = round1(proj.actual + (r.daily[d] ?? 0));
        }
      }
      return { teamId, rows, sims, proj };
    });
  }, [core, week, m, ov, src]);
}

function useWinProb(m: Matchup | undefined, calc: TeamCalc[], official: boolean): { home: number; away: number } | null {
  const [wp, setWp] = useState<{ home: number; away: number } | null>(null);
  useEffect(() => {
    if (!m || calc.length < 2) return;
    if (official) {
      setWp({ home: m.home.winProb, away: m.away.winProb });
      return;
    }
    const t = setTimeout(() => {
      setWp(winProbability(calc[0].sims, calc[1].sims, MODEL.browserTrials, matchupSeed(m.matchupId)));
    }, MODEL.browserDebounceMs);
    return () => clearTimeout(t);
  }, [m, calc, official]);
  return wp;
}

function Band({ core, calc, wp, week, whatIf }: { core: Core; calc: TeamCalc[]; wp: { home: number; away: number } | null; week: Week; whatIf: boolean }) {
  const [h, a] = calc;
  const th = core.teams.get(h.teamId)!;
  const ta = core.teams.get(a.teamId)!;
  const final = week.status === 'final';
  const lead = round1(h.proj.projected - a.proj.projected);
  const leader = lead >= 0 ? th : ta;
  const leaderName = leader.owner || firstName(leader.name);
  // The lead sits on the leading team's side, in its colour.
  const leadSide = lead === 0 ? 'tie' : lead > 0 ? 'home' : 'away';
  return (
    <section class="band" aria-live="polite" aria-label="Scoreboard">
      <div class="band-side band-home">
        <div class="band-team">
          <TeamLogo team={th} size={40} />
          <a href={`#/team/${th.teamId}`} class="band-name">{th.name}</a>
        </div>
        <div class="band-total num">{final ? fmt0(h.proj.actual) : fmt1(h.proj.projected)}</div>
        <div class="band-sub num">
          {final ? 'Final' : week.status === 'upcoming' ? <>{h.proj.gamesLeft} games</> : <>{fmt0(h.proj.actual)} so far · {h.proj.gamesLeft} left</>}
        </div>
      </div>
      <div class="band-mid">
        {final ? (
          <div class={`band-lead lead-${leadSide}`}>{lead === 0 ? 'Tied' : `${leaderName} ${whatIf ? 'would have won' : 'won'} by ${fmt0(Math.abs(lead))}`}</div>
        ) : (
          <>
            <div class={`band-lead-label lead-${leadSide}`}>Projected {lead === 0 ? 'tie' : 'lead'}</div>
            <div class={`band-lead num lead-${leadSide}`}>{lead === 0 ? '—' : <>{leaderName} +{fmt1(Math.abs(lead))}</>}</div>
          </>
        )}
        {wp && !final && (
          <>
            <div class="band-wp-label">Win probability</div>
            <div class="band-wp num">
              <WinPct team={th} pHome={wp.home} side="home" />
              <WinPct team={ta} pHome={wp.home} side="away" />
            </div>
            <WinBar home={wp.home} label={`Win probability: ${th.name} ${pctPair(wp.home).home}, ${ta.name} ${pctPair(wp.home).away}`} />
          </>
        )}
      </div>
      <div class="band-side band-away">
        <div class="band-team">
          <TeamLogo team={ta} size={40} />
          <a href={`#/team/${ta.teamId}`} class="band-name">{ta.name}</a>
        </div>
        <div class="band-total num">{final ? fmt0(a.proj.actual) : fmt1(a.proj.projected)}</div>
        <div class="band-sub num">
          {final ? 'Final' : week.status === 'upcoming' ? <>{a.proj.gamesLeft} games</> : <>{fmt0(a.proj.actual)} so far · {a.proj.gamesLeft} left</>}
        </div>
      </div>
    </section>
  );
}

export type SortKey = 'actual' | 'proj';
export type RowSort = { key: SortKey; dir: 'desc' | 'asc' } | null;
/** Click cycle on a column: best first → worst first → ESPN's order. */
export const nextSort = (cur: RowSort, key: SortKey): RowSort =>
  cur?.key !== key ? { key, dir: 'desc' } : cur.dir === 'desc' ? { key, dir: 'asc' } : null;

function SortHeader({ label, k, sort, onSort, title }: { label: string; k: SortKey; sort: RowSort; onSort: (s: RowSort) => void; title: string }) {
  const on = sort?.key === k;
  const next = nextSort(sort, k);
  return (
    <th scope="col" class={`num sortable ${on ? 'is-sorted' : ''}`} aria-sort={on ? (sort!.dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
      <button
        type="button"
        class="sort-btn"
        title={`${title}. Click to sort ${next ? (next.dir === 'desc' ? 'best to worst' : 'worst to best') : 'back to ESPN order'}.`}
        onClick={() => onSort(next)}
      >
        {label}
        <span class="sort-ind" aria-hidden="true">{on ? (sort!.dir === 'desc' ? '▼' : '▲') : '↕'}</span>
      </button>
    </th>
  );
}

function BoxScore(props: {
  core: Core;
  week: Week;
  calc: TeamCalc;
  side: 'home' | 'away';
  ov: MatchupOverrides;
  editable: boolean;
  sort: RowSort;
  onSort: (s: RowSort) => void;
  onChange: (ov: MatchupOverrides) => void;
}) {
  const { core, week, calc, side, ov, editable, sort, onSort, onChange } = props;
  const team = core.teams.get(calc.teamId)!;
  const finalSet = new Set(week.finalDates);
  const headId = `box-${calc.teamId}`;
  // Weekly lineups: a starter toggle applies to every day of the period, played days included.
  const counts = (r: LineupRow, i: number, d: string) =>
    ov[r.playerId]?.starter !== undefined ? calc.sims[i].starter : !!r.dailyStarter[d];

  // Points actually scored: a number typed over today's game changes the projection, not this.
  const officialActual = (r: LineupRow, i: number) =>
    calc.sims[i].actual +
    Object.keys(ov[r.playerId]?.days ?? {})
      .filter((d) => !finalSet.has(d) && isTodayGame(r.dailyStatus[d]) && counts(r, i, d))
      .reduce((a, d) => a + (r.daily[d] ?? 0), 0);

  const dayTotals = week.dates.map((d) => {
    let sum = 0;
    let bench = 0;
    let est = false;
    calc.rows.forEach((r, i) => {
      const s = calc.sims[i];
      if (finalSet.has(d)) {
        if (counts(r, i, d)) sum += r.daily[d] ?? 0;
        else bench += r.daily[d] ?? 0;
      } else {
        // Today while games are on (Refresh): points so far, plus the rest of live games.
        const st = r.dailyStatus[d];
        const typed = ov[r.playerId]?.days?.[d];
        if (isTodayGame(st) && typed == null) {
          if (counts(r, i, d)) sum += r.daily[d] ?? 0;
          else bench += r.daily[d] ?? 0;
        }
        if (s.starter) {
          const fixed = typed;
          const g = r.remaining.find((x) => x.date === d);
          if (fixed != null) sum += fixed;
          else if (g && ov[r.playerId]?.gamesLeft == null) {
            sum += g.p * s.fpg * (g.scale ?? 1);
            est = true;
          }
        }
      }
    });
    return { sum, bench, est };
  });
  const benchTotal = round1(dayTotals.reduce((a, t) => a + t.bench, 0));

  // Per row: points and projection as listed; bench rows show what they would have added if started.
  const vals = calc.rows.map((r, i) => {
    const s = calc.sims[i];
    if (s.starter) return { actual: officialActual(r, i), proj: s.actual + expectedRemaining(s), bench: false };
    return { actual: weekPoints(r), proj: weekPoints(r) + expectedRemaining({ ...s, starter: true }), bench: true };
  });
  const benchProj = round1(vals.reduce((a, v) => a + (v.bench ? v.proj : 0), 0));
  const order = calc.rows.map((_, i) => i);
  if (sort) order.sort((a, b) => (sort.dir === 'desc' ? 1 : -1) * (vals[b][sort.key] - vals[a][sort.key]) || a - b);

  return (
    <section class={`card box box-${side}`} aria-labelledby={headId}>
      <h2 id={headId} class="box-title">
        <TeamLogo team={team} size={26} />
        <span>{team.name}</span>
        <span class="muted box-owner">{team.owner}</span>
      </h2>
      <div class="table-wrap" tabIndex={0} role="region" aria-label={`${team.name} box score`}>
        <table class="box-table">
          <thead>
            <tr>
              <th class="col-start" scope="col"><span class="sr-only">Starting</span>Start</th>
              <th class="col-player" scope="col">Player</th>
              <th scope="col" class="num">FP/G</th>
              <th scope="col" class="num" title="Games this period">G</th>
              {week.dates.map((d) => {
                const l = dayLabel(d);
                return (
                  <th scope="col" class={`col-day num ${finalSet.has(d) ? 'is-final' : ''}`}>
                    <span class="day-wd">{l.wd}</span>
                    <span class="day-md">{l.md}</span>
                    {finalSet.has(d) && <span class="day-final">final</span>}
                  </th>
                );
              })}
              <SortHeader label="Actual" k="actual" sort={sort} onSort={onSort} title="Points scored this week" />
              <SortHeader label="Proj" k="proj" sort={sort} onSort={onSort} title="Projected points for the week" />
            </tr>
          </thead>
          <tbody>
            {order.map((i) => {
              const r = calc.rows[i];
              const s = calc.sims[i];
              const p = core.players.get(r.playerId);
              const o = ov[r.playerId] ?? {};
              const name = p?.name ?? `Player ${r.playerId}`;
              const used = week.dates.filter((d) => (r.dailyStatus[d] === 'played' || r.dailyStatus[d] === 'dnp' || r.dailyStatus[d] === 'live') && !r.remaining.some((g) => g.date === d)).length;
              const gShown = o.gamesLeft != null ? used + o.gamesLeft : r.gamesThisPeriod;
              const left = s.remaining.filter((g) => g.fixed != null || g.p > 0).length;
              const started = s.starter;
              // Too few games for this season's average alone: show ESPN's number under the blended one.
              const blendedFrom =
                p?.fpgSeason != null && p.gamesPlayed < MODEL.priorFadeEnd && o.fpg === undefined && s.fpg === r.fpg && Math.abs(r.fpg - p.fpgSeason) >= 0.1
                  ? p.fpgSeason
                  : null;
              const offRoster = Object.values(r.dailyStatus).every((x) => x === 'not_rostered' || x === 'no_game') && !r.starter && r.remaining.length === 0 && r.actual === 0;
              return (
                <tr class={`${started ? 'is-starter' : 'is-bench'} ${offRoster ? 'is-off' : ''}`}>
                  <td class="col-start">
                    {r.slot !== 'FA' || editable ? (
                      <span class={`inp-wrap ${o.starter !== undefined ? 'edited' : ''}`}>
                        <input
                          type="checkbox"
                          class="start-toggle"
                          checked={s.starter}
                          aria-label={`Start ${name}`}
                          onChange={(e) => {
                            const v = (e.target as HTMLInputElement).checked;
                            onChange(setField(ov, r.playerId, 'starter', v === r.starter ? undefined : v));
                          }}
                        />
                      </span>
                    ) : (
                      <span class="slot-tag">{started ? '✓' : ''}</span>
                    )}
                  </td>
                  <th scope="row" class="col-player">
                    <span class="pl">
                      <Headshot playerId={r.playerId} />
                      <span class="pl-text">
                        <span class="pl-name">
                          {name}
                          {o.addTo != null && (
                            <button type="button" class="pl-remove" aria-label={`Remove ${name}`} title="Remove pickup" onClick={() => onChange(setPickup(ov, r.playerId, null))}>×</button>
                          )}
                        </span>
                        <span class="pl-meta">
                          <span class="slot-tag">{r.slot}</span> {p?.proTeam ?? ''}
                          {p && <StatusChip status={p.injuryStatus} />}
                        </span>
                      </span>
                    </span>
                  </th>
                  <td class="num">
                    {editable ? (
                      <>
                      <NumInput
                        value={o.fpg ?? round1(s.fpg)}
                        edited={o.fpg !== undefined}
                        label={`${name} fantasy points per game`}
                        onCommit={(v) => onChange(setField(ov, r.playerId, 'fpg', v))}
                      />
                      {blendedFrom != null && (
                        <span class="n-left" title={`Only ${p!.gamesPlayed} games this season, so this is blended with last season (or ESPN's projection). ESPN's average is ${fmt1(blendedFrom)}.`}>ESPN {fmt1(blendedFrom)}</span>
                      )}
                      </>
                    ) : (
                      fmt1(r.fpg)
                    )}
                  </td>
                  <td class="num">
                    {editable ? (
                      <NumInput
                        class="narrow"
                        value={gShown}
                        edited={o.gamesLeft !== undefined}
                        label={`${name} games this period`}
                        onCommit={(v) =>
                          onChange(setField(ov, r.playerId, 'gamesLeft', v === undefined || v === r.gamesThisPeriod ? undefined : Math.max(0, v - used)))
                        }
                      />
                    ) : (
                      r.gamesThisPeriod
                    )}
                  </td>
                  {week.dates.map((d) => {
                    const st = r.dailyStatus[d];
                    if (finalSet.has(d)) {
                      const counted = counts(r, i, d);
                      if (st === 'played') return <td class={`num day-cell locked ${counted ? '' : 'not-counted'}`} title={counted ? undefined : 'On bench: not counted'}>{fmt0(r.daily[d] ?? 0)}</td>;
                      if (st === 'dnp') return <td class="num day-cell locked dnp" title="DNP">0</td>;
                      if (st === 'not_rostered') return <td class="num day-cell locked off" title="Not on this roster"></td>;
                      return <td class="num day-cell locked nogame" title="No game">–</td>;
                    }
                    if (isTodayGame(st)) {
                      const counted = counts(r, i, d);
                      const g = r.remaining.find((x) => x.date === d);
                      const sofar = r.daily[d] ?? 0;
                      const tip = st === 'live' ? `Live: ${fmt0(sofar)} so far${g ? `, about ${Math.round((g.scale ?? 1) * 100)}% of the game left` : ''}` : st === 'dnp' ? 'DNP' : 'Final';
                      const fixed = o.days?.[d];
                      if (!editable)
                        return <td class={`num day-cell locked ${st === 'live' ? 'live' : ''} ${counted ? '' : 'not-counted'}`} title={counted ? tip : `${tip} · on bench: not counted`}>{fmt0(sofar)}</td>;
                      // Shows the points so far; type a number to set the player's total for the day.
                      return (
                        <td class={`num day-cell open ${st === 'live' ? 'live' : ''} ${counted || fixed != null ? '' : 'not-counted'}`} title={`${tip}. Type a number to set ${name}'s total for the day.`}>
                          <NumInput
                            class="narrow"
                            value={fixed ?? null}
                            edited={fixed !== undefined}
                            placeholder={fmt0(sofar)}
                            label={`${name} total points on ${dayLabel(d).wd} ${dayLabel(d).md} (${tip})`}
                            onCommit={(v) => onChange(setDay(ov, r.playerId, d, v))}
                          />
                        </td>
                      );
                    }
                    if (st !== 'scheduled') return <td class="num day-cell nogame" title={st === 'not_rostered' ? 'Not on this roster' : 'No game'}>{st === 'not_rostered' ? '' : '–'}</td>;
                    const g = r.remaining.find((x) => x.date === d);
                    const fixed = o.days?.[d];
                    return (
                      <td class="num day-cell open">
                        {editable ? (
                          <NumInput
                            class="narrow"
                            value={fixed ?? null}
                            edited={fixed !== undefined}
                            placeholder={g && g.p > 0 ? fmt0(g.p * s.fpg) : 'out'}
                            label={`${name} points on ${dayLabel(d).wd} ${dayLabel(d).md}`}
                            onCommit={(v) => onChange(setDay(ov, r.playerId, d, v))}
                          />
                        ) : null}
                      </td>
                    );
                  })}
                  <td class="num">
                    {started ? (
                      <span class="strong">{fmt0(vals[i].actual)}</span>
                    ) : (
                      <span class="muted" title="On bench: not counted">{fmt0(vals[i].actual)}</span>
                    )}
                  </td>
                  <td class="num proj-cell">
                    {started ? (
                      <span class="strong">{fmt1(vals[i].proj)}</span>
                    ) : (
                      <span class="muted" title="On bench: what they would score if started, not counted">{fmt1(vals[i].proj)}</span>
                    )}
                    <span class="n-left">{week.status === 'final' ? '' : `${left} left`}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <th scope="row" class="col-player">Starters</th>
              <td />
              <td class="num">{calc.proj.gamesLeft} left</td>
              {dayTotals.map((t, i) => (
                <td class={`num ${finalSet.has(week.dates[i]) ? 'strong' : 'muted'}`}>
                  {t.sum === 0 && !finalSet.has(week.dates[i]) ? '' : `${t.est ? '~' : ''}${fmt0(t.sum)}`}
                </td>
              ))}
              <td class="num strong">{fmt0(calc.proj.actual)}</td>
              <td class={`num strong c-${side}`}>{fmt1(calc.proj.projected)}</td>
            </tr>
            <tr class="bench-total" title="Bench points: not counted">
              <td />
              <th scope="row" class="col-player">Bench <span class="small">(not counted)</span></th>
              <td />
              <td />
              {dayTotals.map((t, i) => (
                <td class="num">{finalSet.has(week.dates[i]) && t.bench ? fmt0(t.bench) : ''}</td>
              ))}
              <td class="num">{fmt0(benchTotal)}</td>
              <td class="num">{week.status === 'final' ? '' : fmt1(benchProj)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {editable && <PickupPicker core={core} week={week} teamId={calc.teamId} ov={ov} onChange={onChange} />}
    </section>
  );
}

type FaSort = 'proj' | 'fpg' | 'last15';

/** Add a free agent to this team's what-if lineup: a searchable list with games left and projected points this week. */
function PickupPicker({ core, week, teamId, ov, onChange }: { core: Core; week: Week; teamId: number; ov: MatchupOverrides; onChange: (ov: MatchupOverrides) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<FaSort>('proj');
  const [limit, setLimit] = useState(12);
  const team = core.teams.get(teamId);
  const rows = useMemo(
    () =>
      core.freeAgents.map((p) => {
        const row = pickupRow(p, week, core.schedule.proTeams[p.proTeam]?.games ?? [], core.meta.todayET);
        return { p, fpg: row.fpg, left: row.remaining.length, proj: row.fpg * row.remaining.reduce((a, g) => a + g.p, 0) };
      }),
    [core, week],
  );
  if (!core.freeAgents.length) return null;
  const owner = team?.owner || team?.name || 'this team';
  if (!open) {
    return (
      <div class="pickup">
        <button type="button" class="btn pickup-open" onClick={() => setOpen(true)}>+ Add a free agent to {owner}'s lineup</button>
      </div>
    );
  }
  const ql = q.trim().toLowerCase();
  const key = (r: (typeof rows)[number]) => (sort === 'proj' ? r.proj : sort === 'fpg' ? r.fpg : r.p.fpgLast15 ?? -1);
  const shown = rows
    .filter((r) => ov[r.p.playerId]?.addTo == null)
    .filter((r) => !ql || r.p.name.toLowerCase().includes(ql) || r.p.proTeam.toLowerCase() === ql || r.p.positions.some((x) => x.toLowerCase() === ql))
    .sort((a, b) => key(b) - key(a));
  const sortBtn = (k: FaSort, label: string) => (
    <button type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
  );
  return (
    <div class="pickup is-open">
      <div class="pickup-head">
        <h3 class="pickup-title">Free agents</h3>
        <input
          type="search"
          class="pickup-search"
          placeholder="Search name, team or position"
          value={q}
          onInput={(e) => { setQ((e.target as HTMLInputElement).value); setLimit(12); }}
          aria-label="Search free agents"
        />
        <div class="seg" role="group" aria-label="Sort free agents by">
          {sortBtn('proj', 'Projected')}
          {sortBtn('fpg', 'FP/G')}
          {sortBtn('last15', 'Last 15')}
        </div>
        <button type="button" class="link-btn pickup-close" onClick={() => setOpen(false)}>Close</button>
      </div>
      <div class="table-wrap">
        <table class="box-table fa-table">
          <thead>
            <tr>
              <th scope="col" class="col-player">Player</th>
              <th scope="col" class="num">FP/G</th>
              <th scope="col" class="num">Last 15</th>
              <th scope="col" class="num">Games left</th>
              <th scope="col" class="num" title="FP/G × expected games left this week">Proj</th>
              <th scope="col"><span class="sr-only">Add</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r) => (
              <tr class={r.left ? '' : 'is-off'}>
                <th scope="row" class="col-player">
                  <span class="pl">
                    <Headshot playerId={r.p.playerId} />
                    <span class="pl-text">
                      <span class="pl-name">{r.p.name}</span>
                      <span class="pl-meta">
                        <span class="slot-tag">{r.p.positions.join('/')}</span> {r.p.proTeam}
                        <StatusChip status={r.p.injuryStatus} />
                      </span>
                    </span>
                  </span>
                </th>
                <td class="num">{fmt1(r.fpg)}</td>
                <td class="num" title={r.p.fpgLast15 ? undefined : 'No games in the last 15 days'}>{r.p.fpgLast15 ? fmt1(r.p.fpgLast15) : '–'}</td>
                <td class="num">{r.left}</td>
                <td class="num strong">{fmt1(r.proj)}</td>
                <td class="fa-add">
                  <button type="button" class="btn fa-add-btn" onClick={() => onChange(setPickup(ov, r.p.playerId, teamId))} aria-label={`Add ${r.p.name} to ${owner}'s lineup`}>
                    Add
                  </button>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={6} class="muted">No free agents match “{q}”.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {shown.length > limit && (
        <button type="button" class="link-btn pickup-more" onClick={() => setLimit(limit + 20)}>
          Show more ({shown.length - limit} left)
        </button>
      )}
    </div>
  );
}

export function MatchupView({ core, period, matchupId }: { core: Core; period: number; matchupId: number }) {
  const [week, setWeek] = useState<Week | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = overrideKey(core.meta.season, period, matchupId);
  const [ov, setOv] = useState<MatchupOverrides>(() => loadOverrides(key));
  const [src, setSrc] = useState<FpgSource>(() => (readKey(FPG_KEY) === 'last15' ? 'last15' : 'season'));

  useEffect(() => {
    setOv(loadOverrides(key));
    loadWeek(period).then(setWeek, (e) => setErr(e.message));
  }, [period, matchupId, core]);
  useEffect(() => setWeek(null), [period, matchupId]);

  const m = week?.matchups.find((x) => x.matchupId === matchupId);
  const editable = !!week && week.status !== 'final';
  const [sort, setSort] = useState<RowSort>(null);
  // Finished weeks: starter swaps only (every day is final, so FP/G, game and pickup edits do nothing).
  const effectiveOv = useMemo(() => {
    if (editable) return ov;
    const out: MatchupOverrides = {};
    for (const [pid, o] of Object.entries(ov)) if (o.starter !== undefined && o.addTo == null) out[pid] = { starter: o.starter };
    return out;
  }, [ov, editable]);
  const calc = useMatchupCalc(core, week, m, effectiveOv, editable ? src : 'season');
  const hasEdits = Object.keys(effectiveOv).length > 0;
  const wp = useWinProb(m, calc, !hasEdits && src === 'season');

  const update = (next: MatchupOverrides) => {
    setOv(next);
    saveOverrides(key, next);
  };

  if (err) return <p class="banner warn">{err}</p>;
  if (!week) return <p class="loading">Loading matchup…</p>;
  if (!m) return <p class="banner warn">No matchup {matchupId} in week {period}. <a href="#/">Back to scoreboard</a></p>;

  return (
    <article class="matchup">
      <nav class="crumbs" aria-label="Breadcrumb">
        <a href={`#/week/${period}`}>← Week {period} scoreboard</a>
        <span class="muted">{shortRange(week.dates)}{week.status === 'final' ? ' · Final' : ''}</span>
      </nav>
      <Band core={core} calc={calc} wp={wp} week={week} whatIf={hasEdits} />
      {editable && (
        <div class="tools">
          <div class="seg" role="group" aria-label="FP/G source">
            <button type="button" aria-pressed={src === 'season'} title="This season's average. Players with under 20 games are blended with last season." onClick={() => { setSrc('season'); writeKey(FPG_KEY, null); }}>Season average</button>
            <button type="button" aria-pressed={src === 'last15'} onClick={() => { setSrc('last15'); writeKey(FPG_KEY, 'last15'); }}>Last 15 days</button>
          </div>
          <p class="muted small hint">Toggle starters, or edit FP/G, games and future days to play out what-ifs. Edits stay in this browser.</p>
        </div>
      )}
      {!editable && (
        <div class="tools">
          <p class="muted small hint">Toggle starters to see how the week would have ended with a different lineup. Edits stay in this browser.</p>
        </div>
      )}
      {hasEdits && (
        <div class="whatif-bar" role="status">
          <span><span class="dot" aria-hidden="true" /> Showing your what-if edits</span>
          <button type="button" class="btn" onClick={() => { clearOverrides(key); setOv({}); }}>Reset to official</button>
        </div>
      )}
      {calc.map((c, i) => (
        <BoxScore core={core} week={week} calc={c} side={i === 0 ? 'home' : 'away'} ov={effectiveOv} editable={editable} sort={sort} onSort={setSort} onChange={update} />
      ))}
    </article>
  );
}
