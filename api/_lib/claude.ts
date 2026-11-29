import type { VercelRequest, VercelResponse } from '@vercel/node';

const hits = new Map<string, { n: number; t: number }>();
const LIMIT = 30; // AI calls per IP per hour (per server instance)

export function rateLimited(req: VercelRequest): boolean {
  const ip = String(req.headers['x-forwarded-for'] ?? 'local').split(',')[0].trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 3600_000) { hits.set(ip, { n: 1, t: now }); return false; }
  h.n += 1;
  return h.n > LIMIT;
}

type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

export async function askClaude(system: string, content: Block[], maxTokens = 700): Promise<unknown> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('missing_key');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!r.ok) throw new Error(`anthropic_${r.status}: ${(await r.text()).slice(0, 300)}`);
  const data = (await r.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.filter(c => c.type === 'text').map(c => c.text).join('');
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error('no_json');
  return JSON.parse(m[0]);
}

export function guard(req: VercelRequest, res: VercelResponse): boolean {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return false; }
  if (rateLimited(req)) { res.status(429).json({ error: 'Too many requests — try again later.' }); return false; }
  return true;
}

export const HOUSE_RULES =
  'You are PoshFlow, a calm, practical home-office layout adviser. Write in plain, warm English for a non-designer. ' +
  'Never make health, brainwave, cortisol or feng shui claims. Never invent measurements that were not given. ' +
  'Reply with JSON only, no prose around it.';
