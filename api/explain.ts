import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaudeTool, aiFailed, guard, HOUSE_RULES, type Tool } from './_lib/claude.js';

const TOOL: Tool = {
  name: 'pick_layout',
  description: 'Record the chosen layout and a plain-English explanation for the user.',
  input_schema: {
    type: 'object',
    properties: {
      chosenIndex: { type: 'integer', minimum: 0, description: 'Index of the chosen candidate layout.' },
      headline: { type: 'string', description: 'Max 8 words.' },
      explanation: { type: 'string', description: '3-4 sentences: what changes from their current setup, the main trade-off weighed, and why it wins.' },
      tip: { type: 'string', description: 'One practical sentence about moving the furniture.' },
    },
    required: ['chosenIndex', 'headline', 'explanation', 'tip'],
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { room, current, options, priority } = req.body ?? {};
  if (!room || !current || !Array.isArray(options) || options.length === 0) return res.status(400).json({ error: 'bad_request' });
  try {
    const out = await askClaudeTool(
      'explain',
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
          `Answer by calling ${TOOL.name}.`,
      }],
      TOOL,
    );
    res.status(200).json(out);
  } catch {
    aiFailed(res);
  }
}
