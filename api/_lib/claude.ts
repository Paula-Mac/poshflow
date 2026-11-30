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

export interface Tool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

type ContentOut = { type: string; text?: string; name?: string; input?: unknown };

async function callMessages(body: Record<string, unknown>, key: string) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  return { ok: r.ok, status: r.status, raw };
}

/**
 * Ask Claude to answer by calling a single tool, and return that tool's input.
 * The tool's input_schema guarantees the shape, so there is no text-to-JSON parsing.
 * Upstream error details are logged server-side only; callers get a short code.
 */
export async function askClaudeTool(
  label: string,
  system: string,
  content: Block[],
  tool: Tool,
  maxTokens = 1500,
): Promise<unknown> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('missing_key');
  const base = {
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content }],
    tools: [tool],
  };

  // Forced tool use first. Some model configurations reject a forced tool_choice
  // (e.g. when extended thinking is on), so retry once with "auto" on a 400.
  let resp = await callMessages({ ...base, tool_choice: { type: 'tool', name: tool.name } }, key);
  if (resp.status === 400) {
    console.warn(`[${label}] forced tool_choice rejected, retrying with auto: ${resp.raw.slice(0, 300)}`);
    resp = await callMessages({ ...base, tool_choice: { type: 'auto' } }, key);
  }
  if (!resp.ok) {
    console.error(`[${label}] anthropic_${resp.status}: ${resp.raw.slice(0, 500)}`);
    throw new Error('ai_unavailable');
  }

  const data = JSON.parse(resp.raw) as { stop_reason?: string; content: ContentOut[]; usage?: unknown };
  console.log(`[${label}] stop_reason=${data.stop_reason} usage=${JSON.stringify(data.usage ?? {})}`);

  const use = data.content.find(c => c.type === 'tool_use' && c.name === tool.name);
  if (use && use.input && typeof use.input === 'object') return use.input;

  // Last resort: the model answered in text instead of calling the tool.
  const text = data.content.filter(c => c.type === 'text').map(c => c.text).join('');
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  if (m) {
    try { return JSON.parse(m[0]); } catch { /* fall through */ }
  }
  console.error(`[${label}] no tool_use in reply (stop_reason=${data.stop_reason}): ${text.slice(0, 300)}`);
  throw new Error('ai_unavailable');
}

export function guard(req: VercelRequest, res: VercelResponse): boolean {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return false; }
  if (rateLimited(req)) { res.status(429).json({ error: 'Too many requests — try again later.' }); return false; }
  return true;
}

/** Generic client-facing error: never pass upstream text through. */
export function aiFailed(res: VercelResponse) {
  res.status(502).json({ error: 'ai_unavailable' });
}

export const HOUSE_RULES =
  'You are PoshFlow, a calm, practical home-office layout adviser. Write in plain, warm English for a non-designer. ' +
  'Never make health, brainwave, cortisol or feng shui claims. Never invent measurements that were not given. ' +
  'Always answer by calling the tool provided.';
