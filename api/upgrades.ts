import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaudeTool, aiFailed, guard, HOUSE_RULES, type Tool } from './_lib/claude.js';

const TOOL: Tool = {
  name: 'suggest_upgrades',
  description: 'Record exactly 3 low-cost "posh on a budget" upgrades for this room.',
  input_schema: {
    type: 'object',
    properties: {
      upgrades: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Max 5 words.' },
            why: { type: 'string', description: 'One sentence tied to this room.' },
            placement: { type: 'string', enum: ['N', 'E', 'S', 'W', 'desk'], description: 'Where it goes.' },
            budget: { type: 'string', enum: ['under $50', 'under $100', 'under $200'] },
          },
          required: ['title', 'why', 'placement', 'budget'],
        },
      },
    },
    required: ['upgrades'],
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { room, layout, backdrop, currency } = req.body ?? {};
  if (!room || !layout) return res.status(400).json({ error: 'bad_request' });
  try {
    const out = (await askClaudeTool(
      'upgrades',
      HOUSE_RULES,
      [{
        type: 'text',
        text:
          `Room (cm, top of plan = North; ${room.hemisphere} hemisphere — the sun-facing side is ${room.hemisphere === 'southern' ? 'north' : 'south'}): ${JSON.stringify(room)}\n` +
          `Recommended layout: ${JSON.stringify(layout)}\n` +
          (backdrop ? `Backdrop photo critique: ${JSON.stringify(backdrop)}\n` : '') +
          `Suggest exactly 3 "posh on a budget" upgrades that fix gaps in THIS room (light, backdrop, comfort, zoning). Prices in ${currency || 'NZD'}. ` +
          `Answer by calling ${TOOL.name}.`,
      }],
      TOOL,
    )) as { upgrades?: unknown } | unknown[];
    // The frontend expects a bare array of 3.
    const list = Array.isArray(out) ? out : (out as { upgrades?: unknown }).upgrades;
    if (!Array.isArray(list) || list.length === 0) throw new Error('empty');
    res.status(200).json(list.slice(0, 3));
  } catch {
    aiFailed(res);
  }
}
