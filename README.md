# Intraday backtest

Replays the intraday scanner on past days using Yahoo 5-minute data (about the last 40 trading days).

## Files
- `index.html` : the website (host on Render)
- `worker/worker.js` and `worker/wrangler.jsonc` : the Cloudflare Worker that fetches the stock list and Yahoo candles

## Set up
1. GitHub: create a new repository (for example `intraday-backtest`). Add `index.html`, `README.md`, `worker/worker.js` and `worker/wrangler.jsonc`. On a phone, use "Create new file" and type `worker/worker.js` as the name to create the folder.
2. Cloudflare: Workers & Pages > Create application > connect the new repository. Set **Root directory** to `worker`. Keep the deploy command `npx wrangler deploy`. The Worker name must match `name` in `worker/wrangler.jsonc` (`intraday-backtest`). If Cloudflare shows a different name, change that one line.
3. Open your Worker link. You should see `{"ok":true,...}`.
4. In `index.html` find `var API="https://intraday-backtest.daksheshpatelin.workers.dev";` and make sure it is your Worker link (no slash at the end). Commit.
5. Render: New > Static Site > connect the repository. Build command empty, publish directory `.`

## Use
1. Choose a universe and press **Load data**. The first load of the F&O list takes a minute or two. Data is kept in the browser for 12 hours.
2. Set stop, reward:risk, costs and capital.
3. **Replay one moment** shows the scanner for a chosen date and time, and what each stock did next.
4. **Backtest many days** picks stocks by your rules each day at the scan time and totals the results.

## Assumptions
- Entry is the open of the 5-minute bar that starts at the scan time. Stop first if stop and target are both touched in one bar. Open trades close at 15:15.
- "Mimic Yahoo 15 min delay" evaluates the scanner with only the data that would have been visible on the live page.
- Times in the trade list are the 5-minute bar in which the exit happened.
- Risk per trade is 0.5% of capital, so quantity is risk per trade divided by risk per share.
- Yahoo prices can differ slightly from NSE, and today's stock list is used for past dates.
