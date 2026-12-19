export const fmt1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
export const fmt0 = (x: number) => Math.round(x).toLocaleString('en-US');
export const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Both sides of a matchup as whole percents that always add up to 100. Rounding each side on its
 * own can show 51% and 50% (50.5 and 49.5 both round up), so the away side gets the remainder.
 */
export function pctPair(pHome: number): { home: string; away: string } {
  const h = Math.round(Math.max(0, Math.min(1, pHome)) * 100);
  return { home: `${h}%`, away: `${100 - h}%` };
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function dayLabel(date: string): { wd: string; md: string } {
  const d = new Date(date + 'T12:00:00Z');
  return { wd: WD[d.getUTCDay()], md: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
}

export function shortRange(dates: string[]): string {
  if (!dates.length) return '';
  const f = (s: string) => new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${f(dates[0])} – ${f(dates[dates.length - 1])}`;
}

/** Week picker text: "Week 10 (Dec 21 – Dec 27)", or "Week 9 (current)". */
export function weekLabel(period: number, current: number, dates: string[] | undefined): string {
  const note = period === current ? 'current' : dates?.length ? shortRange(dates) : '';
  return `Week ${period}${note ? ` (${note})` : ''}`;
}

/** A chance as a whole percent, without rounding a live one to 0% or 100%. */
export function pctOdds(x: number): string {
  if (x > 0 && x < 0.01) return '<1%';
  if (x < 1 && x > 0.99) return '>99%';
  return pct(x);
}

/** "Nov 17, 1:04 AM CT" */
export function asOf(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  return `${date}, ${time} CT`;
}

export const STATUS_CHIP: Record<string, string> = {
  OUT: 'OUT',
  DAY_TO_DAY: 'DTD',
  QUESTIONABLE: 'Q',
  INJURY_RESERVE: 'IR',
  SUSPENSION: 'SSPD',
};
