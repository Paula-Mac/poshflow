import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaude, guard, HOUSE_RULES } from './_lib/claude.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { room, layout, backdrop, currency } = req.body ?? {};
  if (!room || !layout) return res.status(400).json({ error: 'bad_request' });
  try {
    const out = await askClaude(
      HOUSE_RULES,
      [{
        type: 'text',
        text:
          `Room (cm, top of plan = North; ${room.hemisphere} hemisphere — the sun-facing side is ${room.hemisphere === 'southern' ? 'north' : 'south'}): ${JSON.stringify(room)}\n` +
          `Recommended layout: ${JSON.stringify(layout)}\n` +
          (backdrop ? `Backdrop photo critique: ${JSON.stringify(backdrop)}\n` : '') +
          `Suggest exactly 3 "posh on a budget" upgrades that fix gaps in THIS room (light, backdrop, comfort, zoning). Prices in ${currency || 'NZD'}. ` +
          `Return a JSON array of 3 objects {"title": string (max 5 words), "why": one sentence tied to this room, "placement": "N"|"E"|"S"|"W"|"desk" (where it goes), "budget": "under $50"|"under $100"|"under $200"}.`,
      }],
      600,
    );
    res.status(200).json(out);
  } catch (e: any) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
