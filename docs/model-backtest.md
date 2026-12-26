# Model backtest (Nov 20, 2026)

Weeks 2–4 replayed with only the data available at each point in time, plus ~14,000 single games
(227 players, this season and the end of last season).

| Check | Result |
|---|---|
| Single-game scores | Close to normal: 0.32% beyond 3 SD (normal 0.3%), kurtosis 2.88 |
| Game SD ÷ FP/G | median 0.47 (IQR 0.40–0.56); the old fallback was 0.35 |
| Play probability (live snapshots, week 5) | predicted 95% → played 95% (n=94); 70% → 63% (n=8); 0% → 0% (n=10) |
| Weekly average vs pre-week FP/G | 1.4× more spread than game noise explains (form, role changes) |
| Team weekly totals (old model) | 22% more spread than the model assumed |
| Old model said 80–95% | favourite won ~75% (small sample: 12 matchups) |

Changes (`config/model.json`):

- **FP/G** blends this season's average with last season's recent games (else ESPN's projection),
  weighting the prior like `priorWeightGames` = 8 games. Weekly-average RMSE 10.6 → 10.0 points.
- **Spread** is each player's SD ÷ mean over their last 82 games × FP/G; fallback 0.47 × FP/G.
- **Form** (`formUncertainty` = 0.10): each simulated week draws one level per player
  (FP/G × (1 + 0.10·N(0,1))) shared by all their games. With all three, team totals' spread matched.

Effect: early-week percentages move 5–10 points toward 50%; nearly decided weeks barely move.

## Update (Dec 25, 2026): model version 3

- **Last season fades out.** Weeks 2–9 (754 player-weeks): the 8-game prior clearly helps under 10
  games (RMSE 11.2 → 9.7) and makes no reliable difference from about 15. It now keeps full weight to
  `priorFadeStart` = 10 games and reaches zero at `priorFadeEnd` = 20. Overall RMSE is unchanged (9.16).
- **Day-to-day players recover.** In the site's daily snapshots, players listed day-to-day played 62%
  of games that day, 65–70% 2–6 days later, about 80% 7–13 days later and 87% after 14 days; healthy
  players sit at 97% the same day and 89% ten days later. Play chance now starts at 0.6 and climbs in a
  straight line to a healthy player's 0.95 over `dayToDayRecoveryDays` = 14. Each new day they are still
  listed restarts the climb. Small sample: about 85 same-day games.
- **Unfinished games are left out of averages.** ESPN adds a game to the season average while it is
  still being played; Refresh waits for the final.
