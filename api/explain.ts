import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaude, guard, HOUSE_RULES } from './_lib/claude.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { room, current, options, priority } = req.body ?? {};
  if (!room || !Array.isArray(options) || options.length === 0) return res.status(400).json({ error: 'bad_request' });
  try {
    const out = await askClaude(
      HOUSE_RULES,
      [{
        type: 'text',
        text:
          `A remote worker's spare-room office. Their priority: ${priority || 'balanced — daily video calls and focused work'}.\n` +
          `Room (cm, top of plan = North; ${room.hemisphere} hemisphere): ${JSON.stringify(room)}\n` +
          `Their CURRENT desk setup scores ${current.total}/100: ${JSON.stringify(current.rules)}\n` +
          `Candidate layouts from the geometry engine (already checked for fit, door swing and walkway):\n` +
          options.map((o: any, i: number) => `#${i} total ${o.total}/100, desk facing ${o.facing}: ${JSON.stringify(o.rules)}`).join('\n') +
          `\n\nPick the best layout for this person. You may choose a lower-scoring option only if it is within 5 points and clearly better for their priority. ` +
          `Return JSON {"chosenIndex": number, "headline": string (max 8 words), "explanation": string (3-4 sentences: what changes from their current setup, the main trade-off you weighed, and why it wins), "tip": string (one practical sentence about moving the furniture)}.`,
      }],
    );
    res.status(200).json(out);
  } catch (e: any) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
