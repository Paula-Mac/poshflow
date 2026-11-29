const CAP = 10;
const KEY = 'poshflow_ai_calls';

function used(): number {
  try { return Number(sessionStorage.getItem(KEY) || 0); } catch { return 0; }
}
function bump() {
  try { sessionStorage.setItem(KEY, String(used() + 1)); } catch { /* ignore */ }
}

export async function callAI<T>(path: 'explain' | 'backdrop' | 'upgrades', body: unknown): Promise<T> {
  if (used() >= CAP) throw new Error('You have used this session\'s AI checks. Refresh later to try again.');
  bump();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const r = await fetch(`/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Shrink a photo in the browser so it uploads fast and stays under the server limit. */
export async function shrinkImage(file: File, max = 1024): Promise<{ data: string; mediaType: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Could not read that image.'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL('image/jpeg', 0.82);
    return { data: preview.split(',')[1], mediaType: 'image/jpeg', preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}
