import type { VercelRequest, VercelResponse } from '@vercel/node';
import { askClaude, guard, HOUSE_RULES } from './_lib/claude.js';

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { image, mediaType, context } = req.body ?? {};
  if (!image || typeof image !== 'string' || image.length > 4_000_000) return res.status(400).json({ error: 'bad_image' });
  try {
    const out = await askClaude(
      HOUSE_RULES +
        ' You are looking at a photo of what sits behind someone\'s chair — what their video-call guests will see. ' +
        'Describe only what is actually visible. If the photo is not of a room, say so in the verdict and score 0.',
      [
        { type: 'image', source: { type: 'base64', media_type: mediaType || 'image/jpeg', data: image } },
        {
          type: 'text',
          text:
            `Layout context: ${context || 'not given'}.\n` +
            'Judge this as a professional video-call backdrop. Return JSON {"score": 0-10, "verdict": one sentence, ' +
            '"distractions": [up to 3 short items you can actually see], "fixes": [up to 3 specific, low-cost actions, e.g. "move the laundry basket out of frame to the left"]}.',
        },
      ],
      600,
    );
    res.status(200).json(out);
  } catch (e: any) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
