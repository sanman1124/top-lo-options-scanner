import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISCLAIMER } from '../shared/toplo-config';
import { parseWeightsQuery, scan } from './engine';
import { errorMessage } from './util';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use(express.json());

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    time: new Date().toISOString(),
    alpacaKeys: Boolean(process.env.ALPACA_API_KEY_ID && process.env.ALPACA_API_SECRET_KEY),
    finnhubKey: Boolean(process.env.FINNHUB_API_KEY),
    disclaimer: DISCLAIMER,
  });
});

app.get('/api/scan', async (req: Request, res: Response) => {
  try {
    const weights = parseWeightsQuery(req.query.weights);
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const started = Date.now();
    const payload = await scan(weights, force);
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
    console.log(
      `[scan] mode=${payload.meta.mode} returned=${payload.meta.returned} scanned=${payload.meta.scannedContracts} ` +
        `eligible=${payload.meta.eligibleContracts} in ${Date.now() - started}ms`,
    );
  } catch (error) {
    console.error('[scan] failed:', error);
    res.status(500).json({ error: 'Scan failed', detail: errorMessage(error) });
  }
});

const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req: Request, res: Response) => {
    res
      .status(503)
      .type('text/plain')
      .send('Top-Lo frontend is not built yet. Run "npm run build" first, or use "npm run dev".');
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server] unhandled error:', error);
  res.status(500).json({ error: 'Server error', detail: errorMessage(error) });
});

app.listen(PORT, '0.0.0.0', () => {
  const live = Boolean(process.env.ALPACA_API_KEY_ID && process.env.ALPACA_API_SECRET_KEY);
  console.log(`Top-Lo listening on http://localhost:${PORT} (${live ? 'live mode: Alpaca keys present' : 'sample mode: no Alpaca keys'})`);
});
