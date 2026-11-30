import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaudeTool, aiFailed, guard, HOUSE_RULES, type Tool } from './_lib/claude.js';

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'] as const;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Check the decoded bytes really are the claimed image type. */
function looksLike(mediaType: string, image: string): boolean {
  const head = Buffer.from(image.slice(0, 24), 'base64');
  if (mediaType === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (mediaType === 'image/png') return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mediaType === 'image/webp') return head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

const TOOL: Tool = {
  name: 'judge_backdrop',
  description: 'Record a verdict on this photo as a professional video-call backdrop.',
  input_schema: {
    type: 'object',
    properties: {
      score: { type: 'integer', minimum: 0, maximum: 10 },
      verdict: { type: 'string', description: 'One sentence.' },
      distractions: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Up to 3 short items actually visible.' },
      fixes: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'Up to 3 specific, low-cost actions, e.g. "move the laundry basket out of frame to the left".' },
    },
    required: ['score', 'verdict', 'distractions', 'fixes'],
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { image, mediaType, context } = req.body ?? {};
  if (
    typeof image !== 'string' || image.length === 0 || image.length > 4_000_000 ||
    typeof mediaType !== 'string' || !(ALLOWED as readonly string[]).includes(mediaType) ||
    image.length % 4 !== 0 || !B64.test(image) || !looksLike(mediaType, image)
  ) {
    return res.status(400).json({ error: 'bad_image' });
  }
  try {
    const out = await askClaudeTool(
      'backdrop',
      HOUSE_RULES +
        ' You are looking at a photo of what sits behind someone\'s chair — what their video-call guests will see. ' +
        'Describe only what is actually visible. If the photo is not of a room, say so in the verdict and score 0.',
      [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        {
          type: 'text',
          text:
            `Layout context: ${typeof context === 'string' ? context.slice(0, 500) : 'not given'}.\n` +
            `Judge this as a professional video-call backdrop. Answer by calling ${TOOL.name}.`,
        },
      ],
      TOOL,
    );
    res.status(200).json(out);
  } catch {
    aiFailed(res);
  }
}
