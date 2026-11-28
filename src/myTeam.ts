// Who "me" is on this device. Defaults to Emilio's team; changeable on the scoreboard ("I am").
import { useEffect, useState } from 'preact/hooks';
import type { Core } from './data.ts';
import { readKey, writeKey } from './lib/overrides.ts';

export const MY_TEAM_KEY = 'fmp:myTeam';
export const DEFAULT_MANAGER = 'Emilio';
const EVENT = 'fmp:myteam';

/** Stored value: a team id, 'none', or nothing (use the default manager). */
export function resolveMyTeam(stored: string | null, core: Pick<Core, 'teams'>): number | null {
  if (stored === 'none') return null;
  const id = Number(stored);
  if (id > 0 && core.teams.has(id)) return id;
  for (const t of core.teams.values()) if (t.owner === DEFAULT_MANAGER) return t.teamId;
  return null;
}

/** The viewer's team, shared by every component that uses it (the header button and the scoreboard). */
export function useMyTeam(core: Pick<Core, 'teams'>): [number | null, (id: number | null) => void] {
  const [stored, setStored] = useState<string | null>(() => readKey(MY_TEAM_KEY));
  useEffect(() => {
    const on = () => setStored(readKey(MY_TEAM_KEY));
    addEventListener(EVENT, on);
    return () => removeEventListener(EVENT, on);
  }, []);
  const set = (id: number | null) => {
    writeKey(MY_TEAM_KEY, id ? String(id) : 'none');
    dispatchEvent(new Event(EVENT));
  };
  return [resolveMyTeam(stored, core), set];
}
