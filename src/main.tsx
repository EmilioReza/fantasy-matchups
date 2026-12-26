import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import './styles/tokens.css';
import './styles/app.css';
import { loadCore, loadWeek, type Core } from './data.ts';
import { useMyTeam } from './myTeam.ts';
import { hasNewGames, liveRefresh } from './live.ts';
import { asOf, weekLabel } from './format.ts';
import { MODEL } from './lib/model.ts';
import { readKey, writeKey } from './lib/overrides.ts';
import { Scoreboard } from './views/Scoreboard.tsx';
import { MatchupView } from './views/Matchup.tsx';
import { TeamView } from './views/Team.tsx';
import { RecordView } from './views/Record.tsx';
import { StandingsView } from './views/Standings.tsx';

type Route =
  | { name: 'scoreboard'; period?: number }
  | { name: 'matchup'; period: number; matchupId: number }
  | { name: 'team'; teamId: number }
  | { name: 'record' }
  | { name: 'standings' };

function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'week' && parts[2] === 'matchup') return { name: 'matchup', period: +parts[1], matchupId: +parts[3] };
  if (parts[0] === 'week') return { name: 'scoreboard', period: +parts[1] };
  if (parts[0] === 'standings') return { name: 'standings' };
  if (parts[0] === 'record') return { name: 'record' };
  if (parts[0] === 'team') return { name: 'team', teamId: +parts[1] };
  return { name: 'scoreboard' };
}

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseHash(location.hash));
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

function ThemeToggle() {
  const [theme, setTheme] = useState<string | null>(() => readKey('fmp:theme'));
  const sysDark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme ? theme === 'dark' : sysDark;
  const toggle = () => {
    const next = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    writeKey('fmp:theme', next);
    setTheme(next);
  };
  return (
    <button class="icon-btn" type="button" onClick={toggle} aria-label={`Switch to ${isDark ? 'light' : 'dark'} theme`}>
      {isDark ? (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor" /><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></g></svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" /></svg>
      )}
    </button>
  );
}

/**
 * Pulls fresh points, averages, lineups and injuries straight from ESPN. Also runs by itself when the
 * page is opened, or returned to, and games have been played since the data was made.
 */
function RefreshButton({ core, onDone }: { core: Core; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const running = useRef(false);
  const run = async (auto = false) => {
    if (running.current) return;
    running.current = true;
    setBusy('Refreshing…');
    setErr(null);
    try {
      await liveRefresh(core, (d, t) => setBusy(`Refreshing… ${Math.min(100, Math.round((d / t) * 100))}%`));
      onDone();
    } catch (e) {
      if (!auto) setErr(`Couldn't refresh from ESPN (${(e as Error).message}). Showing the last saved data.`);
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  useEffect(() => {
    let live = true;
    const check = () => {
      if (document.visibilityState !== 'visible' || running.current) return;
      hasNewGames(core).then((yes) => { if (yes && live) run(true); }, () => {});
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, [core]);
  return (
    <>
      <button class="btn refresh-btn" type="button" onClick={() => run()} disabled={!!busy} aria-live="polite" title="Get the latest points, lineups and injuries from ESPN">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" class={busy ? 'spin' : ''}>
          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>{busy ?? 'Refresh'}</span>
      </button>
      {err && <RefreshError msg={err} onClose={() => setErr(null)} />}
    </>
  );
}

/** The viewer's matchup in a given week (null if they have none that week). */
async function myMatchupId(period: number, myTeam: number): Promise<number | null> {
  const w = await loadWeek(period);
  return w.matchups.find((m) => m.home.teamId === myTeam || m.away.teamId === myTeam)?.matchupId ?? null;
}

const routePeriod = (r: Route): number | null => (r.name === 'matchup' || (r.name === 'scoreboard' && r.period) ? r.period ?? null : null);

/**
 * "My matchup" button plus a week picker. Both open the viewer's matchup (Emilio by default; change it
 * with "I am" on the scoreboard), or that week's scoreboard when no one is picked.
 */
function MyMatchupNav({ core, route }: { core: Core; route: Route }) {
  const [myTeam] = useMyTeam(core);
  const current = core.meta.currentMatchupPeriod;
  const period = routePeriod(route) ?? current;
  const [mid, setMid] = useState<number | null>(null);
  useEffect(() => {
    setMid(null);
    if (!myTeam) return;
    let live = true;
    myMatchupId(current, myTeam).then((id) => live && setMid(id), () => {});
    return () => { live = false; };
  }, [myTeam, current, core]);
  const go = async (p: number) => {
    const id = myTeam ? await myMatchupId(p, myTeam).catch(() => null) : null;
    location.hash = id != null ? `#/week/${p}/matchup/${id}` : `#/week/${p}`;
  };
  const who = myTeam ? core.teams.get(myTeam)?.owner : null;
  return (
    <div class="my-nav">
      {myTeam && mid != null && (
        <a class="btn my-btn" href={`#/week/${current}/matchup/${mid}`} title={`${who ? `${who}'s` : 'My'} week ${current} matchup`}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor" /><path d="M4 21a8 8 0 0 1 16 0Z" fill="currentColor" /></svg>
          <span>My matchup</span>
        </a>
      )}
      <select
        class="week-pick"
        value={period}
        aria-label={who ? `Go to ${who}'s matchup in week` : 'Go to week'}
        title={who ? `Open ${who}'s matchup for a week` : 'Open a week'}
        onChange={(e) => go(Number((e.target as HTMLSelectElement).value))}
      >
        {core.meta.matchupPeriods.map((p) => (
          <option value={p}>{weekLabel(p, current, core.schedule.periods.find((x) => x.matchupPeriod === p)?.dates)}</option>
        ))}
      </select>
    </div>
  );
}

function RefreshError({ msg, onClose }: { msg: string; onClose: () => void }) {
  return (
    <div class="refresh-err" role="alert">
      {msg}{' '}
      <button type="button" class="link-btn" onClick={onClose}>Dismiss</button>
    </div>
  );
}

function Header({ core, route, onRefreshed }: { core: Core | null; route: Route; onRefreshed: () => void }) {
  const generated = core?.meta.generatedAt;
  const ageH = generated ? (Date.now() - Date.parse(generated)) / 3_600_000 : 0;
  return (
    <>
      <header class="site-header">
        <div class="wrap header-row">
          <a class="brand" href="#/">
            <span class="brand-mark" aria-hidden="true" />
            <span>
              <span class="brand-title">Matchup Projector</span>
              {core && <span class="brand-sub">{core.meta.leagueName}</span>}
            </span>
          </a>
          {core && <a class="btn st-link" href="#/standings" aria-current={route.name === 'standings' ? 'page' : undefined}>Standings</a>}
          <div class="header-right">
            {generated && (
              <span class="asof">
                {core?.meta.liveAt ? <><span class="live-dot" aria-hidden="true" />Live as of </> : 'Data as of '}
                <time dateTime={generated}>{asOf(generated)}</time>
              </span>
            )}
            {core && <MyMatchupNav core={core} route={route} />}
            {core && <RefreshButton core={core} onDone={onRefreshed} />}
            <ThemeToggle />
          </div>
        </div>
      </header>
      {generated && ageH > MODEL.staleHours && (
        <div class="wrap">
          <p class="banner warn" role="status">
            Data hasn't updated since {asOf(generated)}; the nightly job may have failed.
          </p>
        </div>
      )}
    </>
  );
}

function App() {
  const route = useRoute();
  const [core, setCore] = useState<Core | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadCore().then(setCore, (e) => setError(String(e.message ?? e)));
  }, []);
  const reload = () => loadCore().then(setCore, (e) => setError(String(e.message ?? e)));

  let body;
  if (error) body = <p class="banner warn">Couldn't load league data: {error}</p>;
  else if (!core) body = <p class="loading">Loading league…</p>;
  else if (route.name === 'matchup') body = <MatchupView core={core} period={route.period} matchupId={route.matchupId} />;
  else if (route.name === 'team') body = <TeamView core={core} teamId={route.teamId} />;
  else if (route.name === 'standings') body = <StandingsView core={core} />;
  else if (route.name === 'record') body = <RecordView core={core} />;
  else body = <Scoreboard core={core} period={route.period ?? core.meta.currentMatchupPeriod} />;

  return (
    <>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <Header core={core} route={route} onRefreshed={reload} />
      <main id="main" tabIndex={-1} class="wrap">{body}</main>
      <footer class="wrap site-footer">
        Points from ESPN. Projections: points so far + Σ play probability × FP/G for games left. Win probability from
        {' '}{MODEL.trials.toLocaleString()} simulations. <a href="#/record">How accurate is it?</a> Not affiliated with ESPN.
      </footer>
    </>
  );
}

render(<App />, document.getElementById('app')!);
