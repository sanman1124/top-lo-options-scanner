export interface UniverseEntry {
  ticker: string;
  company: string;
  sector: string;
}

/**
 * The scanner watches this fixed, liquid US universe. A full-market scan would
 * need thousands of chain requests per refresh, which free tiers cannot support.
 * Edit this list to scan different names (keep it under ~30 for free rate limits).
 */
export const UNIVERSE: UniverseEntry[] = [
  { ticker: 'AAPL', company: 'Apple Inc.', sector: 'Consumer tech' },
  { ticker: 'MSFT', company: 'Microsoft Corp.', sector: 'Software' },
  { ticker: 'NVDA', company: 'NVIDIA Corp.', sector: 'Semiconductors' },
  { ticker: 'AMZN', company: 'Amazon.com Inc.', sector: 'E-commerce & cloud' },
  { ticker: 'GOOGL', company: 'Alphabet Inc.', sector: 'Internet' },
  { ticker: 'META', company: 'Meta Platforms Inc.', sector: 'Internet' },
  { ticker: 'TSLA', company: 'Tesla Inc.', sector: 'Automobiles' },
  { ticker: 'AVGO', company: 'Broadcom Inc.', sector: 'Semiconductors' },
  { ticker: 'AMD', company: 'Advanced Micro Devices', sector: 'Semiconductors' },
  { ticker: 'NFLX', company: 'Netflix Inc.', sector: 'Media' },
  { ticker: 'MU', company: 'Micron Technology', sector: 'Semiconductors' },
  { ticker: 'PLTR', company: 'Palantir Technologies', sector: 'Software' },
  { ticker: 'COIN', company: 'Coinbase Global', sector: 'Crypto & fintech' },
  { ticker: 'MSTR', company: 'Strategy (MicroStrategy)', sector: 'Crypto & software' },
  { ticker: 'UBER', company: 'Uber Technologies', sector: 'Mobility' },
  { ticker: 'JPM', company: 'JPMorgan Chase & Co.', sector: 'Banking' },
  { ticker: 'XOM', company: 'Exxon Mobil Corp.', sector: 'Energy' },
  { ticker: 'LLY', company: 'Eli Lilly and Co.', sector: 'Pharmaceuticals' },
  { ticker: 'UNH', company: 'UnitedHealth Group', sector: 'Health insurance' },
  { ticker: 'WMT', company: 'Walmart Inc.', sector: 'Retail' },
  { ticker: 'COST', company: 'Costco Wholesale', sector: 'Retail' },
  { ticker: 'HD', company: 'Home Depot Inc.', sector: 'Retail' },
  { ticker: 'DIS', company: 'Walt Disney Co.', sector: 'Media' },
  { ticker: 'ORCL', company: 'Oracle Corp.', sector: 'Software & cloud' },
  { ticker: 'BA', company: 'Boeing Co.', sector: 'Aerospace' },
  { ticker: 'QQQ', company: 'Invesco QQQ Trust', sector: 'ETF · Nasdaq 100' },
  { ticker: 'SPY', company: 'SPDR S&P 500 ETF Trust', sector: 'ETF · S&P 500' },
  { ticker: 'IWM', company: 'iShares Russell 2000 ETF', sector: 'ETF · Russell 2000' },
];

export const UNIVERSE_TICKERS = UNIVERSE.map((entry) => entry.ticker);

export const UNIVERSE_BY_TICKER: Record<string, UniverseEntry> = Object.fromEntries(
  UNIVERSE.map((entry) => [entry.ticker, entry]),
);
