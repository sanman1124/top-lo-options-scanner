import type { NewsItem } from '../shared/types';
import { clamp } from './math';

/**
 * A small, transparent finance lexicon. It is deliberately simple: no ML,
 * no sentiment vendor. The UI shows every headline and its label so the user
 * can judge the input. Headlines are scored; summaries are not.
 */
const POSITIVE = [
  'beat', 'beats', 'exceeded', 'exceeds', 'surge', 'surges', 'soared', 'soars',
  'rally', 'rallies', 'jumped', 'jumps', 'gain', 'gains', 'climbed', 'climbs',
  'strong', 'strength', 'growth', 'grew', 'profit', 'profits', 'raised', 'raises',
  'upgrade', 'upgrades', 'record', 'optimistic', 'upbeat', 'expansion', 'expands',
  'won', 'wins', 'approval', 'approved', 'breakthrough', 'buyback', 'dividend',
  'partnership', 'launches', 'accelerated', 'momentum', 'robust', 'outperformed',
  'tops', 'lifted', 'boost', 'boosts', 'higher', 'recovery', 'rebound', 'demand',
];

const NEGATIVE = [
  'miss', 'misses', 'missed', 'plunge', 'plunges', 'plunged', 'slump', 'slumps',
  'fell', 'falls', 'drop', 'drops', 'dropped', 'downgrade', 'downgrades', 'cut',
  'cuts', 'warning', 'warns', 'warned', 'weak', 'weakness', 'loss', 'losses',
  'lawsuit', 'probe', 'investigation', 'recall', 'bankruptcy', 'delay', 'delays',
  'delayed', 'slowdown', 'fear', 'fears', 'concern', 'concerns', 'halt', 'halted',
  'fraud', 'underperform', 'underperforms', 'layoffs', 'cautious', 'softer',
  'softness', 'pressure', 'struggles', 'sank', 'sinks', 'tumble', 'tumbles',
  'disappointing', 'slashed', 'slashes', 'shortfall', 'lower', 'risk', 'risks',
];

function escapeRegex(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const POSITIVE_RE = new RegExp(`\\b(${POSITIVE.map(escapeRegex).join('|')})\\b`, 'gi');
const NEGATIVE_RE = new RegExp(`\\b(${NEGATIVE.map(escapeRegex).join('|')})\\b`, 'gi');

export function countToneWords(text: string): { positive: number; negative: number } {
  const positive = (text.match(POSITIVE_RE) || []).length;
  const negative = (text.match(NEGATIVE_RE) || []).length;
  return { positive, negative };
}

export function toneLabel(score: number): 'positive' | 'negative' | 'neutral' {
  if (score > 0.12) return 'positive';
  if (score < -0.12) return 'negative';
  return 'neutral';
}

/** Score in [-1, 1]. One positive word with nothing else gives +0.40. */
export function analyzeTone(text: string): { score: number; positive: number; negative: number; label: 'positive' | 'negative' | 'neutral' } {
  const { positive, negative } = countToneWords(text || '');
  const score = clamp((positive - negative) / (positive + negative + 1.5), -1, 1);
  return { score, positive, negative, label: toneLabel(score) };
}

export interface RawNewsArticle {
  headline?: string;
  source?: string;
  url?: string;
  datetime?: number;
}

/** Convert Finnhub-style articles into scored, newest-first items. */
export function buildNewsItems(articles: RawNewsArticle[], nowMs = Date.now(), maxAgeDays = 10, limit = 8): NewsItem[] {
  const cutoff = nowMs - maxAgeDays * 24 * 60 * 60 * 1000;
  const items: NewsItem[] = [];
  for (const article of articles) {
    if (!article || typeof article.headline !== 'string') continue;
    const publishedMs = typeof article.datetime === 'number' ? article.datetime * 1000 : nowMs;
    if (publishedMs < cutoff) continue;
    const tone = analyzeTone(article.headline);
    items.push({
      headline: article.headline.trim(),
      source: article.source || 'Newswire',
      url: article.url || null,
      publishedAt: new Date(publishedMs).toISOString(),
      tone: tone.label,
      toneScore: Number(tone.score.toFixed(3)),
    });
  }
  items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return items.slice(0, limit);
}

/** Recency-weighted average tone in [-1, 1], or null when there is no usable news. */
export function aggregateNewsBias(items: NewsItem[], nowMs = Date.now()): number | null {
  if (items.length === 0) return null;
  let weighted = 0;
  let weights = 0;
  for (const item of items.slice(0, 10)) {
    const ageDays = Math.max(0, (nowMs - Date.parse(item.publishedAt)) / (24 * 60 * 60 * 1000));
    const weight = Math.exp(-ageDays / 4);
    weighted += item.toneScore * weight;
    weights += weight;
  }
  return weights > 0 ? clamp(weighted / weights, -1, 1) : null;
}
