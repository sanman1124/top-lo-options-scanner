# Top-Lo Options Scanner

A standalone, free-data options scanner. It ranks the **top 100 US option contracts** with a transparent 0–100 score called **Top-Lo**, shows why every contract scored what it did, and gives each ticker a market-direction view with the factors that drove it.

> **Not financial advice.** Top-Lo is a research and screening tool, not a prediction. Long options can lose the full premium. Quotes from free feeds are delayed, indicative or simulated — the UI always says which.

![stack](https://img.shields.io/badge/stack-Node%2022%20%C2%B7%20Express%205%20%C2%B7%20TypeScript%20%C2%B7%20React%2019%20%C2%B7%20Vite%206-111111)

---

## Quick start

```bash
npm install
cp .env.example .env   # optional: add keys for live data; without them the app runs in sample mode
npm run dev            # builds the frontend, then starts the server on http://localhost:3000
```

`PORT=3000` is the default. The site works immediately with **no keys**: it generates a clearly labelled synthetic market through the same scoring engine, so every screen, chart and weight change can be explored first.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Build the React frontend and start the Express server (one command) |
| `npm run build` | Production frontend build to `dist/` |
| `npm start` | Production start: one Node server serves `dist/` and the API, using `PORT` (default 3000) and `0.0.0.0` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests for scoring, direction, SEC EBITDA parsing and expiry picking |

For a local production check, run `npm run build` then `npm start`. To use another port: `PORT=8080 npm start`.

After adding or changing keys in `.env`, restart the server.

---

## Upload to GitHub and deploy on Render

This folder is ready to upload. It is already committed locally and has no remote URL or credentials. Nothing has been pushed to GitHub.

### What goes to GitHub

- **`.gitignore`** keeps `node_modules/`, `.env` and other `.env.*` files, build output (`dist/`), caches and `*.log` files out of the repo.
- **`.env.example`** lists the key names with blank values only. It holds no secrets. Put real keys in your local `.env` file and in Render.
- **`.node-version`** pins Node `22.14.0` for Render. `package.json` also accepts Node 20 or newer.
- **`render.yaml`** defines one free Render web service: build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/health`, and four secret variables that Render asks you for.

### 1. Create an empty repo on GitHub

1. Sign in at [github.com](https://github.com) and click **+ → New repository**.
2. Give it a name such as `top-lo-options-scanner` and pick Public or Private.
3. Do **not** add a README, `.gitignore` or licence. You already have them.
4. Click **Create repository**, then copy the HTTPS URL, for example `https://github.com/YOUR-USERNAME/top-lo-options-scanner.git`.

### 2. Push this folder to GitHub

Open a terminal in this project folder and run these commands. Replace `YOUR-USERNAME` with your GitHub user name.

```bash
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/top-lo-options-scanner.git
git push -u origin main
```

If the folder has no Git history yet (for example, a plain copy of the files), run this full set instead:

```bash
git init
git add .
git commit -m "Initial commit: Top-Lo options scanner"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/top-lo-options-scanner.git
git push -u origin main
```

If `origin` already exists, use `git remote set-url origin https://github.com/YOUR-USERNAME/top-lo-options-scanner.git` in place of `git remote add origin ...`. Never add API keys to a file that Git tracks.

### 3. Deploy with Render Blueprint

1. Sign in at [dashboard.render.com](https://dashboard.render.com) with your GitHub account. Allow Render to read the repo.
2. Click **New → Blueprint**, then pick your repo. Render reads `render.yaml` from the repo.
3. Click **Apply**. Render asks you to enter values for these four variables:

| Variable Render asks for | What to paste |
| --- | --- |
| `ALPACA_API_KEY_ID` | Your Alpaca **paper** account key ID. Required for live option chains. |
| `ALPACA_API_SECRET_KEY` | The matching Alpaca paper secret key. |
| `FINNHUB_API_KEY` | Your Finnhub API key. Optional: adds news and earnings. |
| `SEC_USER_AGENT` | Your name and email, for example `Jane Doe jane@example.com`. Needed for SEC EBITDA lookups. |

Render stores these values in its dashboard, not in GitHub. `render.yaml` only marks them with `sync: false`, so Render asks for them and never writes secrets to the repo.

**If you skip keys:** the deploy still starts. Without Alpaca keys, the site runs in **sample mode** with clearly labelled synthetic data. Without Finnhub, news and earnings inputs stay neutral. Without a useful `SEC_USER_AGENT`, EBITDA may stay neutral. You can add or change keys later in the Render dashboard under the service's **Environment** tab.

### 4. First deploy and later changes

- The first deploy takes a few minutes. When it finishes, open the service URL shown by Render. Render checks `/api/health` to confirm the server is ready.
- The free plan **sleeps after about 15 minutes with no visitors**. The first page load after sleep is slow: wait roughly 30–60 seconds for it to wake. The first live scan after waking can also take some seconds.
- To redeploy after a code change, commit and push:

  ```bash
  git add .
  git commit -m "Your change"
  git push
  ```

  Render deploys the new commit automatically. You can also use **Manual Deploy → Deploy latest commit** in the Render dashboard.

---

## What you get

- **Top 100 contracts**, ranked by Top-Lo: ticker, strike/expiry/call-or-put, bid/ask/last, volume, open interest, implied volatility, DTE and score. Filter by calls, puts, unusual activity, ticker or search, and sort. 25 rows per page.
- **Score breakdown** in every row and in the contract drawer: six factor scores × weights = points, which add up exactly to the Top-Lo score.
- **Possible outcomes** at expiry: probability of profit, chance of a 2× payoff, chance of total loss, expected P&L at the ask, theta per day, estimated 7-day value decay and a P&L distribution chart from a lognormal model.
- **Market-direction view** for all 28 tickers: news tone, price momentum, options flow, IV skew and EBITDA trend, with the points each contributed, a 0–100 direction score, a bias label and an expected 7-day move from ATM IV.
- **Unusual options activity flags**: volume vs open interest, estimated premium spent and total volume. Honest about limits: **true sweeps need a paid trade tape**; this is a free-data proxy.
- **Data-age and delay labels** in the header banner, source strip, drawer and footer. Sample mode is labelled everywhere; live mode is labelled “Delayed · indicative”.
- **Tunable weights** in the Method drawer, plus a single config file for defaults.
- **Demo mode fallback**: if live fetching fails (bad keys, network, empty chains), the app shows sample data with a visible error note instead of an empty page.

---

## Data modes and honesty about delays

| | Sample mode (no keys) | Live free-feed mode (Alpaca keys) |
| --- | --- | --- |
| Where prices come from | Deterministic generator (`server/sample.ts`) | Alpaca free Basic — `feed=indicative` option snapshots, IEX stock snapshots and bars |
| Delay | None — not market data | Option **trades lag about 15 minutes**; option **quotes are indicative/modified**; stock quotes are **IEX-only**, not the consolidated tape |
| Open interest | Simulated | Paper-account contract records, **end-of-day** only |
| News/earnings | Synthetic headlines | Finnhub free (optional): 10-day company news and earnings calendar |
| EBITDA | Simulated | SEC EDGAR XBRL company facts: operating income + D&A, TTM preferred, latest annual fallback |
| Banner | “Sample data · Not market data” | “Delayed · indicative” with live data age in ET |

There is **no truly real-time OPRA feed here**. Free tiers do not provide one, and this app never claims otherwise.

---

## Keys, accounts and what they unlock

Copy `.env.example` to `.env`.

| Variable | Needed for live data? | Where to get it | What it unlocks on the free tier |
| --- | --- | --- | --- |
| `ALPACA_API_KEY_ID` + `ALPACA_API_SECRET_KEY` | **Yes — required** | [app.alpaca.markets/signup](https://app.alpaca.markets/signup) → open a **Paper** account → API Keys | Option chains with bid/ask/last/volume/IV/Greeks (indicative, ~15 min delayed trades), IEX stock snapshots and daily bars, and end-of-day open interest via paper Trading API contracts. Free Basic plan. |
| `FINNHUB_API_KEY` | No — optional | [finnhub.io/register](https://finnhub.io/register) → Dashboard | Company news (10-day window, scored locally by a finance lexicon) and the earnings calendar. Free plan: 60 calls/min. Missing key = news and earnings inputs stay neutral, with a scan note. |
| `SEC_USER_AGENT` | No key needed, but **set it** | No signup. SEC asks automated clients to identify themselves; use `Name email@example.com` | EBITDA from reported XBRL facts (`data.sec.gov` companyfacts). Without a descriptive User-Agent the SEC may reject requests. ETFs (SPY, QQQ, IWM) have no operating-company EBITDA and get a neutral 50. |

Use **paper** Alpaca keys. The app only reads market data and contract metadata; it never places orders and needs no brokerage account. Keep `.env` out of version control (`.gitignore` already excludes it).

Optional overrides in `.env`: `ALPACA_DATA_BASE_URL`, `ALPACA_TRADING_BASE_URL`, `PORT`. `SCAN_CACHE_MS` (env, default `180000`) controls the server-side dataset cache.

### Free APIs we tested and why they were not chosen

| Source | Free-tier reality (checked while building) | Verdict |
| --- | --- | --- |
| **Alpaca** | Basic plan: indicative option snapshots with IV/Greeks, IEX stocks, OI via paper contracts | **Chosen** for chains, quotes and OI |
| **Finnhub** | 60 req/min, company news and earnings calendar; **no options-chain endpoint** | **Chosen** for news/earnings enrichment |
| **SEC EDGAR** | No key; XBRL company facts | **Chosen** for EBITDA |
| Alpha Vantage | 25 requests/day; quotes are EOD; options endpoints are premium (from ~$49.99/mo) | Rejected — daily limit and paid options |
| Polygon / Massive Options Basic | Free but end-of-day, 5 calls/min, no IV/Greeks/OI snapshot features | Rejected — not usable for a live-style scan |
| Tradier sandbox | ~15-min delayed options, but requires a brokerage account, is not standalone market-data access, and data cannot be redistributed | Rejected |
| Yahoo Finance endpoints | Unofficial; returned HTTP 429 from this cloud host; ToS concerns | Rejected |
| Cboe public delayed JSON | Redirected to `cdn-api.cboe.com` and returned Cloudflare 403 from this cloud host | Rejected |
| MarketData.app | Anonymous AAPL-only access; free plan is 100 credits/day, 24h-delayed, and full chains cost credits per contract | Rejected — not enough for a 100-contract scan |
| Mboum / ImpliedOptions free tiers | 500 requests/month; 20 rows per call and 25 calls/day | Rejected — too small for a 28-ticker refresh |

Free tiers change. If Alpaca’s plan or field names change, the server surfaces the provider error in the UI and falls back to sample data rather than inventing numbers.

---

## The Top-Lo algorithm

Top-Lo is a weighted sum of six factor scores. Each factor is scored 0–100; its **weighted points = factor score × normalised weight**. Points are rounded to one decimal, and the Top-Lo score is the sum of those points, so the numbers in the breakdown always add up.

```
Top-Lo = Σ (factor score × weight)      over the six factors
```

Default weights sum to 1.00 and live in **one tweakable place**: [`shared/toplo-config.ts`](shared/toplo-config.ts) (`DEFAULT_WEIGHTS`, `FACTORS`). The same file feeds the server, the UI, the formulas shown in the Method drawer and the `/api/scan?weights=...` API. Weights are normalised automatically, so they do not have to add up to 1.

| Factor | Default weight | What it measures | Factor score (0–100) |
| --- | --- | --- | --- |
| **Theta decay** (T) | 0.18 | Expected daily value loss relative to the premium paid. Slower decay scores higher. | `100 × (1 − min(1, (|theta| ÷ mid) ÷ 0.08))` — 0.5%/day ≈ 94, 4%/day ≈ 50, 8%+/day = 0 |
| **Outcomes & probability** (O) | 0.20 | Modelled odds at expiry from IV and the expected move. | `100 × (0.65 × P(profit) + 0.25 × min(1, P(2×) ÷ 0.30) + 0.10 × (1 − P(total loss)))` |
| **Unusual activity** (U) | 0.22 | Free-data proxy for unusual options activity: volume vs open interest, premium spent, total volume. | `100 × (0.45 × vol/OI score + 0.35 × premium score + 0.20 × volume score)`; vol/OI score `= 1 − e^(−ratio ÷ 0.8)`; premium log-scaled $10k→$5M; volume log-scaled ~32→50,000 |
| **Earnings proximity** (E) | 0.10 | Whether a known earnings date falls inside the contract’s life and how close it is. | Known date inside expiry: 96 (≤7d), 86 (≤14d), 68 (≤30d), 52 (further out); 72 on the day; 30 if earnings fall after expiry; 50 if unknown |
| **News & direction** (S) | 0.15 | Alignment between the contract’s call/put bias and the ticker’s estimated direction. | `clamp(50 + (direction − 50) × bias, 0, 100)` where bias is +1 for a call, −1 for a put |
| **EBITDA quality** (F) | 0.15 | EBITDA margin and EBITDA trend, aligned with the call/put bias. Neutral 50 when unavailable. | `50 + clamp(margin × 100 × 0.9, −35, +35) + clamp(trend × 100 × 0.5, −25, +25)`, mirrored around 50 for puts |

Contract flags and the “Unusual” filter use simple thresholds: unusual = `volume ≥ open interest` **or** premium spent ≥ $1M. Flags also mark volume ≥ 2× OI, premium > $1M/$5M, earnings inside the contract’s life, spread ≤ 5% and IV > 80%.

### Possible outcomes model

- **Lognormal terminal distribution** of the stock at expiry, using the contract’s IV and a 4% annual risk-free rate as the drift (risk-neutral). No dividends, early exercise, fees or slippage are modelled.
- **Probability of profit** = modelled chance the stock settles beyond the breakeven at expiry. **Expected P&L at ask** subtracts the full ask premium per share × 100.
- **Theta per day** uses the contract’s reported theta when available, otherwise Black-Scholes from the mid and IV. **7-day value decay** re-prices the option with 7 fewer days at unchanged spot and IV.
- These are model estimates, not forecasts. A 4% drift assumption and constant IV can be wrong, especially around earnings.

### How the direction score is estimated

```
direction score = 50
  + news tone        (±18)   local finance lexicon, recency-weighted headlines from the last 10 days
  + price momentum   (±12)   0.7 × tanh(5-session return ÷ 6%) + 0.3 × tanh(today’s return ÷ 2.5%)
  + options flow     (±12)   60% call share of premium + 40% call share of volume, centred on 0
  + IV skew          (±8)    −(OTM put IV − OTM call IV) ÷ 10 vol points; pricier puts = defensive tilt
  + EBITDA           (±6)    quality score from margin and trend, mapped to ±1 then scaled
```

The score is clamped to 0–100: **<43 Bearish, 43–47 Lean bearish, 47–53 Neutral, 53–57 Lean bullish, >57 Bullish**. The **expected 7-day move = ATM IV × √(7÷365)** — it sizes the range, not the direction. Missing inputs contribute 0 and are shown as unavailable. Direction contributions are also defined in `shared/toplo-config.ts` (`DIRECTION_CONTRIBUTIONS`).

### Ranking pipeline

1. **Universe:** 28 liquid tickers — AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA, AVGO, AMD, NFLX, MU, PLTR, COIN, MSTR, UBER, JPM, XOM, LLY, UNH, WMT, COST, HD, DIS, ORCL, BA, QQQ, SPY, IWM. Edit `server/universe.ts` to change it.
2. **Chains:** for each ticker, we fetch active contracts expiring in 1–60 days with strikes between 80% and 120% of spot, pick up to three expirations (nearest, ~21 DTE, ~42 DTE), then pull indicative snapshots. Missing IV/Greeks are solved from the mid with Black-Scholes.
3. **Liquidity filter (strict):** DTE 1–60, bid ≥ $0.05, spread ≤ 35% of mid, mid ≥ $0.10, volume ≥ 10, open interest ≥ 25. If fewer than 100 contracts pass, relaxed filters fill the list (bid > 0, spread ≤ 60%, mid ≥ $0.05, volume ≥ 1, OI ≥ 1) and a warning is shown.
4. **Score, sort, cut to 100.** Ties break by volume, ticker, then strike. Ticker cards sort by conviction (distance from neutral plus data coverage).

### Tuning weights

- **In the UI:** open **Method → Tune the weights**, drag sliders, click **Apply & re-rank**. The list re-ranks instantly from the cached dataset; a “Custom weights active · Reset” chip appears. Weights are proportions, so sliders are normalised to 100%.
- **In code:** edit `DEFAULT_WEIGHTS` in `shared/toplo-config.ts` and restart/rebuild. Keep the formula text in `FACTORS` in sync if you change a formula.
- **Over HTTP:** `GET /api/scan?weights=theta:0.18,outcomes:0.2,unusual:0.22,earnings:0.1,sentiment:0.15,fundamentals:0.15` (missing keys use defaults, values capped at 5, then normalised).

---

## API and architecture

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Server status, whether Alpaca/Finnhub keys are visible, disclaimer |
| `GET /api/scan` | Cached scan: `{ meta, contracts, tickers }`. Optional `weights=...`, `refresh=1` (`refresh=1` bypasses the dataset cache) |

- The server caches the dataset for 3 minutes by default (`SCAN_CACHE_MS`). Changing weights re-ranks the cached raw dataset without refetching. The UI refreshes automatically every 2 minutes and has a manual refresh button; weight changes apply immediately.
- Sample mode is instant. A live scan fetches 28 chains concurrently (limit 4), plus stock bars, SEC facts and Finnhub requests, so the first load can take roughly 15–60 seconds. Loading messages explain the progress. If the whole live fetch fails, the response is a sample dataset with the provider error displayed in the UI.

```
shared/
  toplo-config.ts      weights, factor definitions/formulas, direction contributions, disclaimers
  types.ts             API and domain types
server/
  index.ts             Express API + static frontend on port 3000
  engine.ts            live fetch orchestration, caching, fallback, meta building, weight parsing
  scoring.ts           flow aggregates, ATM IV, skew, direction snapshot, contract scores, filters, ranking
  outcomes.ts          lognormal expiry outcomes, POP, theta decay, P&L histogram
  math.ts              normal CDF/PDF, Black-Scholes price/Greeks, IV solver, lognormal quantiles
  news.ts              finance lexicon and recency-weighted headline tone
  sample.ts            deterministic 28-ticker synthetic dataset
  providers/alpaca.ts  option contracts (OI), expiration picking, chain snapshots, stock data
  providers/finnhub.ts earnings calendar, company news, caches
  providers/sec.ts     CIK map, companyfacts, EBITDA extraction (TTM preferred, annual fallback)
  scoring.test.ts      9 unit tests
src/
  App.tsx              page, data fetching, auto-refresh, drawers, banner, weight state
  components/          direction cards, scanner table, charts (SVG), contract/ticker drawers, method drawer
  styles.css           design system and main layout
  styles-detail.css    drawers, detail views, method panel, responsive rules
```

---

## What free data cannot do — read this

- **No real-time OPRA tape.** Alpaca Basic gives indicative option quotes and option trades delayed about 15 minutes. Stock quotes are IEX-only. Do not use this for execution timing.
- **Open interest is end-of-day.** It updates once per session; intraday volume vs OI ratios use yesterday’s OI. The UI shows the OI date.
- **No true sweep or block detection.** “Unusual activity” is a proxy built from volume ÷ open interest, estimated premium (volume × mid × 100) and total volume. It cannot prove a sweep, a block, aggressor side, opening vs closing trades, or who bought. That needs paid trade-level data.
- **Not the whole market.** The scan covers 28 liquid tickers and three expirations per ticker, not every US option. A contract outside the universe or expiry window is never seen.
- **Direction is a tilt, not a forecast.** The news model is a simple local word lexicon, not an LLM or vendor sentiment score. Momentum, flow, skew and EBITDA are heuristics; missing data stays neutral.
- **EBITDA is derived.** EBITDA = operating income + D&A from SEC XBRL facts; company-specific tags or restatements may be missed. ETFs get a neutral score. It is backward-looking and not adjusted for one-offs.
- **Sample mode is fake.** Synthetic prices, volumes, headlines, earnings dates and fundamentals are generated for demonstration and are not quotes for any security. Every score shown in sample mode is computed on synthetic data.
- **No orders, no accounts, no advice.** This app never connects a brokerage for trading. Top-Lo is a research and screening tool, not financial, investment or tax advice. Options are risky and you can lose the full premium. Do your homework and talk to a licensed adviser before trading.

---

## Free API links

- Alpaca (paper account, free market data): <https://app.alpaca.markets/signup>
- Finnhub (free news and earnings): <https://finnhub.io/register>
- SEC EDGAR APIs (no key, set `SEC_USER_AGENT`): <https://www.sec.gov/search-filings/edgar-application-programming-interfaces>
- Alpaca options data docs: <https://docs.alpaca.markets/docs/about-market-data-api>
