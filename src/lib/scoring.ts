// PoshFlow layout engine — deterministic, no AI.
// Coordinates in cm. Origin top-left of the plan. x grows East, y grows South.
// The top edge of the plan is the North wall.

export type Wall = 'N' | 'E' | 'S' | 'W';
export type Pos = 'start' | 'middle' | 'end';
export type Hemisphere = 'southern' | 'northern';

export interface Opening { wall: Wall; pos: Pos; width: number }
export interface Item { type: 'bookcase' | 'cabinet' | 'tallcabinet' | 'armchair'; w: number; d: number }
/** 'cabinet' = low 2-drawer unit that lives under or beside the desk; 'tallcabinet' stands against a wall. */
export const ITEM_LABEL: Record<Item['type'], string> = { bookcase: 'bookcase', cabinet: '2-drawer cabinet', tallcabinet: 'tall filing cabinet', armchair: 'armchair' };
const isTall = (t: Item['type']) => t === 'bookcase' || t === 'tallcabinet';

export interface Room {
  width: number;   // East–West, cm
  length: number;  // North–South, cm
  hemisphere: Hemisphere;
  door: Opening;
  windows: Opening[];
  desk: { w: number; d: number };
  items: Item[];
  currentWall: Wall; // wall the desk is against now (user faces it)
  /** Built-in or freestanding wardrobe against a wall. Fixed: the engine never moves it. */
  wardrobe?: Opening | null;
  /** Sliding doors need less space in front than hinged (outward-opening) doors. Default sliding. */
  wardrobeDoors?: 'sliding' | 'hinged';
}

export interface Vec { x: number; y: number }

export interface Placement {
  cx: number; cy: number; // desk centre
  angle: number;          // facing direction in degrees: 0 = North, 90 = East, 180 = South, 270 = West
  w: number; d: number;
}

export interface RuleResult { key: RuleKey; label: string; points: number; max: number; reason: string }
export type RuleKey = 'door' | 'backing' | 'glare' | 'backdrop' | 'walkway';

export interface Scored {
  placement: Placement;
  chair: Vec;
  total: number;
  rules: RuleResult[];
  placedItems: PlacedItem[];
  unplaced: Item[];
}

export interface PlacedItem extends Item { cx: number; cy: number; angle: number }

const CELL = 10;
const CHAIR_GAP = 35;      // chair centre behind the desk's user edge
const CLEARANCE = 90;      // space needed behind the desk for the chair
const WALK_RADIUS = 37;    // half of a 75 cm walkway
export const WARDROBE_DEPTH = 60;   // typical wardrobe depth
export const WARDROBE_FRONT = { sliding: 50, hinged: 70 }; // space kept clear to reach in / swing the doors

// ---------- geometry helpers ----------
const rad = (deg: number) => (deg * Math.PI) / 180;
export const dirVec = (angle: number): Vec => ({ x: Math.sin(rad(angle)), y: -Math.cos(rad(angle)) });
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Vec) => Math.hypot(v.x, v.y);
const angleBetween = (a: Vec, b: Vec) => {
  const c = (a.x * b.x + a.y * b.y) / (len(a) * len(b) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
};

export function wallLength(room: Room, wall: Wall) {
  return wall === 'N' || wall === 'S' ? room.width : room.length;
}

/** Segment of an opening: start/end points along the wall, plus centre. */
export function openingSegment(room: Room, o: Opening) {
  const L = wallLength(room, o.wall);
  const frac = o.pos === 'start' ? 0.2 : o.pos === 'middle' ? 0.5 : 0.8;
  const half = Math.min(o.width, L - 10) / 2;
  let c = frac * L;
  c = Math.max(half + 5, Math.min(L - half - 5, c));
  const a = c - half, b = c + half;
  const pt = (t: number): Vec => {
    switch (o.wall) {
      case 'N': return { x: t, y: 0 };
      case 'S': return { x: t, y: room.length };
      case 'W': return { x: 0, y: t };
      case 'E': return { x: room.width, y: t };
    }
  };
  return { a, b, center: pt(c), p1: pt(a), p2: pt(b) };
}

/** Rectangle of the door swing (inside the room). */
export function doorSwing(room: Room) {
  const s = openingSegment(room, room.door);
  const w = room.door.width;
  switch (room.door.wall) {
    case 'N': return { x0: s.a, y0: 0, x1: s.b, y1: w };
    case 'S': return { x0: s.a, y0: room.length - w, x1: s.b, y1: room.length };
    case 'W': return { x0: 0, y0: s.a, x1: w, y1: s.b };
    case 'E': return { x0: room.width - w, y0: s.a, x1: room.width, y1: s.b };
  }
}

/** Wardrobe body and the clear zone in front of it (axis-aligned, cm). */
export function wardrobeZones(room: Room) {
  if (!room.wardrobe) return null;
  const s = openingSegment(room, room.wardrobe);
  const D = WARDROBE_DEPTH, F = WARDROBE_FRONT[room.wardrobeDoors ?? 'sliding'], W = room.width, L = room.length;
  switch (room.wardrobe.wall) {
    case 'N': return { body: { x0: s.a, y0: 0, x1: s.b, y1: D }, front: { x0: s.a, y0: D, x1: s.b, y1: D + F } };
    case 'S': return { body: { x0: s.a, y0: L - D, x1: s.b, y1: L }, front: { x0: s.a, y0: L - D - F, x1: s.b, y1: L - D } };
    case 'W': return { body: { x0: 0, y0: s.a, x1: D, y1: s.b }, front: { x0: D, y0: s.a, x1: D + F, y1: s.b } };
    case 'E': return { body: { x0: W - D, y0: s.a, x1: W, y1: s.b }, front: { x0: W - D - F, y0: s.a, x1: W - D, y1: s.b } };
  }
}

/** True when the wardrobe would sit in the door's swing (an impossible room). */
export function wardrobeBlocksDoor(room: Room) {
  const z = wardrobeZones(room);
  if (!z) return false;
  const s = doorSwing(room), b = z.body;
  return b.x0 < s.x1 && s.x0 < b.x1 && b.y0 < s.y1 && s.y0 < b.y1;
}

/** Oriented rectangle: centre, half sizes along facing (depth) and across (width). */
export interface ORect { c: Vec; f: Vec; r: Vec; hw: number; hd: number }
function orect(c: Vec, angle: number, w: number, d: number): ORect {
  const f = dirVec(angle);
  return { c, f, r: { x: -f.y, y: f.x }, hw: w / 2, hd: d / 2 };
}
function inORect(p: Vec, o: ORect, pad = 0) {
  const v = sub(p, o.c);
  const along = v.x * o.f.x + v.y * o.f.y;
  const across = v.x * o.r.x + v.y * o.r.y;
  return Math.abs(along) <= o.hd + pad && Math.abs(across) <= o.hw + pad;
}
function corners(o: ORect): Vec[] {
  const pts: Vec[] = [];
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
    pts.push({ x: o.c.x + o.f.x * o.hd * sa + o.r.x * o.hw * sb, y: o.c.y + o.f.y * o.hd * sa + o.r.y * o.hw * sb });
  }
  return pts;
}
function rectsOverlap(a: ORect, b: ORect) {
  // Separating axis test for two oriented rectangles
  const axes = [a.f, a.r, b.f, b.r];
  const ca = corners(a), cb = corners(b);
  for (const ax of axes) {
    const pa = ca.map(p => p.x * ax.x + p.y * ax.y), pb = cb.map(p => p.x * ax.x + p.y * ax.y);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
function axisRect(x0: number, y0: number, x1: number, y1: number): ORect {
  return orect({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, 0, x1 - x0, y1 - y0);
}
type Box = { x0: number; y0: number; x1: number; y1: number };
const boxRect = (b: Box) => axisRect(b.x0, b.y0, b.x1, b.y1);
/** Fixed obstacles nobody can walk through (currently: the wardrobe body). */
export function fixedObstacles(room: Room): ORect[] {
  const z = wardrobeZones(room);
  return z ? [boxRect(z.body)] : [];
}
/** Distance along a ray to the wardrobe body, if it is hit before maxT. */
function rayHitsWardrobe(room: Room, p: Vec, v: Vec, maxT: number): number | null {
  const z = wardrobeZones(room);
  if (!z) return null;
  const b = boxRect(z.body);
  for (let t = 0; t < maxT; t += 5) if (inORect({ x: p.x + v.x * t, y: p.y + v.y * t }, b)) return t;
  return null;
}

export function deskRect(p: Placement) { return orect({ x: p.cx, y: p.cy }, p.angle, p.w, p.d); }
export function chairPoint(p: Placement): Vec {
  const f = dirVec(p.angle);
  const back = p.d / 2 + CHAIR_GAP;
  return { x: p.cx - f.x * back, y: p.cy - f.y * back };
}
function clearanceRect(p: Placement): ORect {
  const f = dirVec(p.angle);
  const off = p.d / 2 + CLEARANCE / 2;
  return orect({ x: p.cx - f.x * off, y: p.cy - f.y * off }, p.angle, p.w, CLEARANCE);
}

/** Cast a ray from p in direction v; return the first wall hit and distance. */
function castRay(room: Room, p: Vec, v: Vec): { wall: Wall; t: number; along: number } {
  const hits: { wall: Wall; t: number; along: number }[] = [];
  if (v.y < -1e-9) { const t = -p.y / v.y; hits.push({ wall: 'N', t, along: p.x + v.x * t }); }
  if (v.y > 1e-9) { const t = (room.length - p.y) / v.y; hits.push({ wall: 'S', t, along: p.x + v.x * t }); }
  if (v.x < -1e-9) { const t = -p.x / v.x; hits.push({ wall: 'W', t, along: p.y + v.y * t }); }
  if (v.x > 1e-9) { const t = (room.width - p.x) / v.x; hits.push({ wall: 'E', t, along: p.y + v.y * t }); }
  hits.sort((a, b) => a.t - b.t);
  return hits[0];
}
function openingAt(room: Room, wall: Wall, along: number, margin = 15): 'door' | 'window' | null {
  if (room.door.wall === wall) {
    const s = openingSegment(room, room.door);
    if (along >= s.a - margin && along <= s.b + margin) return 'door';
  }
  for (const w of room.windows) if (w.wall === wall) {
    const s = openingSegment(room, w);
    if (along >= s.a - margin && along <= s.b + margin) return 'window';
  }
  return null;
}
function rayHitsItem(p: Vec, v: Vec, items: PlacedItem[], maxT: number) {
  for (let t = 0; t < maxT; t += 5) {
    const q = { x: p.x + v.x * t, y: p.y + v.y * t };
    for (const it of items) if (inORect(q, orect({ x: it.cx, y: it.cy }, it.angle, it.w, it.d))) return { item: it, t };
  }
  return null;
}

const sunWall = (h: Hemisphere): Wall => (h === 'southern' ? 'N' : 'S');
const wallName: Record<Wall, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };

// ---------- the five rules ----------
function ruleDoor(room: Room, p: Placement, chair: Vec): RuleResult {
  const f = dirVec(p.angle);
  const door = openingSegment(room, room.door).center;
  const a = angleBetween(f, sub(door, chair));
  const dist = len(sub(door, chair));
  let points: number, reason: string;
  if (a <= 10 && dist <= 150) { points = 18; reason = 'You face the door, but it is right in front of you — movement will pull your eye.'; }
  else if (a <= 45) { points = 25; reason = 'The door is comfortably in view without being in your face.'; }
  else if (a <= 90) { points = 15; reason = 'The door is at the edge of your view — you can catch it from the corner of your eye.'; }
  else if (a <= 135) { points = 5; reason = 'The door is mostly behind you; you will turn when someone comes in.'; }
  else { points = 0; reason = 'Your back is to the door.'; }
  return { key: 'door', label: 'Door in view', points, max: 25, reason };
}

function ruleBacking(room: Room, p: Placement, chair: Vec, items: PlacedItem[]): RuleResult {
  const back = dirVec(p.angle + 180);
  const hit = castRay(room, chair, back);
  const blocker = rayHitsItem(chair, back, items.filter(i => isTall(i.type)), Math.min(hit.t, 120));
  const wd = rayHitsWardrobe(room, chair, back, Math.min(hit.t, 120));
  let points: number, reason: string;
  if (blocker) { points = 20; reason = `Your ${ITEM_LABEL[blocker.item.type]} sits right behind you — solid backing.`; }
  else if (wd !== null) { points = 20; reason = 'Your wardrobe is behind you — solid backing, with room left to open its doors.'; }
  else {
    const op = openingAt(room, hit.wall, hit.along, 5);
    if (op === 'window') { points = 0; reason = 'There is a window directly behind your chair.'; }
    else if (op === 'door') { points = 0; reason = 'The doorway is directly behind your chair.'; }
    else if (hit.t <= 120) { points = 20; reason = `A solid ${wallName[hit.wall]} wall is close behind you.`; }
    else { points = 8; reason = `Open floor behind you — the nearest wall is ${(hit.t / 100).toFixed(1)} m away.`; }
  }
  return { key: 'backing', label: 'Solid wall behind', points, max: 20, reason };
}

function ruleGlare(room: Room, p: Placement, chair: Vec): RuleResult {
  if (room.windows.length === 0) return { key: 'glare', label: 'Screen glare', points: 20, max: 20, reason: 'No windows, so no daylight glare — plan good lighting instead.' };
  const f = dirVec(p.angle);
  let sum = 0, wsum = 0;
  let worst = { a: 90, wall: 'N' as Wall };
  // How harsh is the light through each window? Sun-facing = direct sun most of the day,
  // east/west = low morning/afternoon sun, shade side = soft indirect light.
  const sun = sunWall(room.hemisphere);
  const shade: Wall = sun === 'N' ? 'S' : 'N';
  const exposure = (wall: Wall) => (wall === sun ? 'sun' : wall === shade ? 'shade' : 'low');
  const table = {
    sun:   { side: 20, front: 4,  behind: 0, diag: 12, weight: 1.5 },
    low:   { side: 20, front: 7,  behind: 2, diag: 14, weight: 1.2 },
    shade: { side: 20, front: 14, behind: 9, diag: 17, weight: 0.8 },
  };
  let worstPts = 99;
  for (const w of room.windows) {
    const c = openingSegment(room, w).center;
    const a = angleBetween(f, sub(c, chair));
    const t = table[exposure(w.wall)];
    const s = a >= 60 && a <= 120 ? t.side : a < 45 ? t.front : a > 135 ? t.behind : t.diag;
    sum += s * t.weight; wsum += t.weight;
    if (s < worstPts) { worstPts = s; worst = { a, wall: w.wall }; }
  }
  const points = Math.round(sum / wsum);
  const kind = exposure(worst.wall);
  const light = kind === 'sun' ? ' — your sunny side' : kind === 'low' ? ' — low morning/afternoon sun' : ' — soft, indirect light';
  let reason: string;
  if (points >= 18) reason = 'Daylight comes from the side — bright room, no glare on your screen.';
  else if (worst.a < 60) reason = `You face the ${wallName[worst.wall]} window${light}${kind === 'shade' ? ', so it is bearable' : ', so you will squint'}.`;
  else reason = `The ${wallName[worst.wall]} window is behind you${light}${kind === 'shade' ? ' — mild reflections' : ' — it will glare on your screen'}.`;
  return { key: 'glare', label: 'Screen glare', points, max: 20, reason };
}

function ruleBackdrop(room: Room, p: Placement, chair: Vec, items: PlacedItem[]): RuleResult {
  const centre = p.angle + 180;
  let openingRays = 0, centreOpening: string | null = null, centreDist = 0, bookcaseInFrame = false, wardrobeCentre = false;
  for (let k = -3; k <= 3; k++) {
    const v = dirVec(centre + k * 10);
    const hit = castRay(room, chair, v);
    const blocker = rayHitsItem(chair, v, items, hit.t);
    if (blocker) { if (blocker.item.type === 'bookcase') bookcaseInFrame = true; if (k === 0) centreDist = blocker.t; continue; }
    const wd = rayHitsWardrobe(room, chair, v, hit.t);
    if (wd !== null) { if (k === 0) { centreDist = wd; wardrobeCentre = true; } continue; }
    const op = openingAt(room, hit.wall, hit.along, 0);
    if (op) { openingRays++; if (k === 0) centreOpening = op; }
    if (k === 0) centreDist = hit.t;
  }
  let points: number, reason: string;
  if (centreOpening || openingRays >= 3) { points = 0; reason = `Callers would see the ${centreOpening ?? 'window or door'} behind you${centreOpening === 'window' ? ' — and you would be backlit' : ''}.`; }
  else if (openingRays > 0) { points = 10; reason = 'The edge of a window or doorway is in your video frame.'; }
  else if (bookcaseInFrame) { points = 15; reason = 'Your bookcase makes a tidy, professional call backdrop.'; }
  else if (wardrobeCentre && centreDist >= 80) { points = 12; reason = 'Callers will see your wardrobe doors — plain and tidy, if a little flat.'; }
  else if (centreDist >= 80 && centreDist <= 250) { points = 15; reason = 'A plain wall at a flattering distance behind you on calls.'; }
  else if (centreDist < 80) { points = 12; reason = 'The wall behind you is very close — callers will see a tight, flat frame.'; }
  else { points = 8; reason = 'Callers will see the open room behind you.'; }
  return { key: 'backdrop', label: 'Video call backdrop', points, max: 15, reason };
}

// ---------- grid + walkway ----------
interface Grid { nx: number; ny: number; blocked: Uint8Array }
function buildGrid(room: Room, obstacles: ORect[], pad: number): Grid {
  const nx = Math.ceil(room.width / CELL), ny = Math.ceil(room.length / CELL);
  const blocked = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = { x: (i + 0.5) * CELL, y: (j + 0.5) * CELL };
    // keep the walking centre-line away from walls too
    if (q.x < pad - 5 || q.y < pad - 5 || q.x > room.width - pad + 5 || q.y > room.length - pad + 5) { blocked[j * nx + i] = 1; continue; }
    for (const o of obstacles) if (inORect(q, o, pad)) { blocked[j * nx + i] = 1; break; }
  }
  return { nx, ny, blocked };
}
function cellOf(p: Vec, g: Grid) {
  return { i: Math.max(0, Math.min(g.nx - 1, Math.floor(p.x / CELL))), j: Math.max(0, Math.min(g.ny - 1, Math.floor(p.y / CELL))) };
}
/** Is there a 75 cm path from the door to the chair? Returns the path cells when found. */
export function walkPath(room: Room, obstacles: ORect[], chair: Vec): Vec[] | null {
  const g = buildGrid(room, obstacles, WALK_RADIUS);
  const s = openingSegment(room, room.door).center;
  const inward: Record<Wall, Vec> = { N: { x: 0, y: 1 }, S: { x: 0, y: -1 }, W: { x: 1, y: 0 }, E: { x: -1, y: 0 } };
  const iv = inward[room.door.wall];
  const start = cellOf({ x: s.x + iv.x * (WALK_RADIUS + 5), y: s.y + iv.y * (WALK_RADIUS + 5) }, g);
  const goal = cellOf(chair, g);
  const N = g.nx * g.ny;
  const prev = new Int32Array(N).fill(-2);
  const q = new Int32Array(N);
  let head = 0, tail = 0;
  const si = start.j * g.nx + start.i, gi = goal.j * g.nx + goal.i;
  g.blocked[si] = 0; // the doorway itself is always enterable
  // the chair cell and its neighbours are the destination; allow reaching within 30 cm of it
  const reachR = 3;
  const isGoal = (idx: number) => { const i = idx % g.nx, j = (idx / g.nx) | 0; return Math.abs(i - goal.i) <= reachR && Math.abs(j - goal.j) <= reachR; };
  prev[si] = -1; q[tail++] = si;
  while (head < tail) {
    const cur = q[head++];
    if (isGoal(cur)) {
      const path: Vec[] = [];
      for (let c = cur; c !== -1; c = prev[c]) path.push({ x: ((c % g.nx) + 0.5) * CELL, y: (((c / g.nx) | 0) + 0.5) * CELL });
      void gi;
      return path.reverse();
    }
    const ci = cur % g.nx, cj = (cur / g.nx) | 0;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [di, dj] of nb) {
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.ny) continue;
      const n = nj * g.nx + ni;
      if (prev[n] !== -2 || g.blocked[n]) continue;
      prev[n] = cur; q[tail++] = n;
    }
  }
  return null;
}

function ruleWalkway(room: Room, p: Placement, chair: Vec, items: PlacedItem[]): RuleResult {
  const obstacles = [deskRect(p), ...fixedObstacles(room), ...items.map(i => orect({ x: i.cx, y: i.cy }, i.angle, i.w, i.d))];
  const ok = walkPath(room, obstacles, chair) !== null;
  return ok
    ? { key: 'walkway', label: 'Clear walkway', points: 20, max: 20, reason: 'A clear 75 cm path runs from the door to your chair.' }
    : { key: 'walkway', label: 'Clear walkway', points: 0, max: 20, reason: 'You would have to squeeze past furniture to reach your chair.' };
}

// ---------- validity ----------
function insideRoom(room: Room, o: ORect, tol = 1) {
  return corners(o).every(c => c.x >= -tol && c.y >= -tol && c.x <= room.width + tol && c.y <= room.length + tol);
}
export function isValid(room: Room, p: Placement) {
  const desk = deskRect(p), clear = clearanceRect(p);
  if (!insideRoom(room, desk) || !insideRoom(room, clear)) return false;
  const sw = doorSwing(room);
  const swing = axisRect(sw.x0, sw.y0, sw.x1, sw.y1);
  if (rectsOverlap(desk, swing) || rectsOverlap(clear, swing)) return false;
  const wz = wardrobeZones(room);
  if (wz) {
    // desk and chair space must stay off the wardrobe and the space its doors need
    for (const b of [boxRect(wz.body), boxRect(wz.front)]) if (rectsOverlap(desk, b) || rectsOverlap(clear, b)) return false;
  }
  return true;
}

// ---------- scoring ----------
export function scorePlacement(room: Room, p: Placement, items: PlacedItem[] = []): Omit<Scored, 'placedItems' | 'unplaced'> {
  const chair = chairPoint(p);
  const rules = [
    ruleDoor(room, p, chair),
    ruleBacking(room, p, chair, items),
    ruleGlare(room, p, chair),
    ruleBackdrop(room, p, chair, items),
    ruleWalkway(room, p, chair, items),
  ];
  return { placement: p, chair, rules, total: rules.reduce((s, r) => s + r.points, 0) };
}

/** Where the desk is now: against the chosen wall, facing it, centred (shifted off the door swing if needed). */
export function currentPlacement(room: Room): Placement {
  const { w, d } = room.desk;
  const angle = { N: 0, E: 90, S: 180, W: 270 }[room.currentWall];
  const L = wallLength(room, room.currentWall);
  const candidates: number[] = [];
  for (let t = w / 2; t <= L - w / 2; t += 5) candidates.push(t);
  candidates.sort((a, b) => Math.abs(a - L / 2) - Math.abs(b - L / 2));
  const make = (t: number): Placement => {
    switch (room.currentWall) {
      case 'N': return { cx: t, cy: d / 2, angle, w, d };
      case 'S': return { cx: t, cy: room.length - d / 2, angle, w, d };
      case 'W': return { cx: d / 2, cy: t, angle, w, d };
      case 'E': return { cx: room.width - d / 2, cy: t, angle, w, d };
    }
  };
  for (const t of candidates) { const p = make(t); if (isValid(room, p)) return p; }
  return make(L / 2);
}

/** Place the other furniture against walls, keeping the walkway and door clear. */
export function placeItems(room: Room, p: Placement): { placed: PlacedItem[]; unplaced: Item[] } {
  const placed: PlacedItem[] = [];
  const unplaced: Item[] = [];
  const chair = chairPoint(p);
  const sw = doorSwing(room);
  const fixed: ORect[] = [deskRect(p), clearanceRect(p), axisRect(sw.x0, sw.y0, sw.x1, sw.y1)];
  const wz = wardrobeZones(room);
  if (wz) fixed.push(boxRect(wz.body), boxRect(wz.front));
  // the low 2-drawer cabinet tucks under or beside the desk, so it takes no wall space
  const order = room.items.filter(i => i.type !== 'cabinet').sort((a, b) => (a.type === 'bookcase' ? -1 : b.type === 'bookcase' ? 1 : 0));
  // aim point for the bookcase: straight behind the chair on the wall
  const back = dirVec(p.angle + 180);
  const backHit = castRay(room, chair, back);
  const aim = { x: chair.x + back.x * backHit.t, y: chair.y + back.y * backHit.t };

  for (const it of order) {
    let best: { item: PlacedItem; cost: number } | null = null;
    for (const wall of ['N', 'E', 'S', 'W'] as Wall[]) {
      const L = wallLength(room, wall);
      const angle = { N: 180, E: 270, S: 0, W: 90 }[wall]; // faces into the room
      for (let t = it.w / 2; t <= L - it.w / 2; t += 10) {
        const c: Vec = wall === 'N' ? { x: t, y: it.d / 2 } : wall === 'S' ? { x: t, y: room.length - it.d / 2 }
          : wall === 'W' ? { x: it.d / 2, y: t } : { x: room.width - it.d / 2, y: t };
        const r = orect(c, angle, it.w, it.d);
        if (fixed.some(f => rectsOverlap(r, f))) continue;
        if (placed.some(o => rectsOverlap(r, orect({ x: o.cx, y: o.cy }, o.angle, o.w, o.d)))) continue;
        // tall furniture: keep it out of window spans
        if (isTall(it.type) && openingAt(room, wall, t - it.w / 2, 0) === 'window') continue;
        if (isTall(it.type) && openingAt(room, wall, t + it.w / 2, 0) === 'window') continue;
        if (isTall(it.type) && openingAt(room, wall, t, 0) === 'window') continue;
        const cand: PlacedItem = { ...it, cx: c.x, cy: c.y, angle };
        const obstacles = [deskRect(p), ...fixedObstacles(room), ...placed.map(o => orect({ x: o.cx, y: o.cy }, o.angle, o.w, o.d)), r];
        if (!walkPath(room, obstacles, chair)) continue;
        const cost = it.type === 'bookcase' ? len(sub(c, aim)) : -len(sub(c, chair)) * 0.2 + len(sub(c, openingSegment(room, room.door).center)) * -0.1;
        if (!best || cost < best.cost) best = { item: cand, cost };
      }
    }
    if (best) placed.push(best.item); else unplaced.push(it);
  }
  return { placed, unplaced };
}

/** Try every desk spot and direction; return the best few, fully scored with furniture placed. */
export function optimise(room: Room, topN = 3): Scored[] {
  const area = room.width * room.length;
  const step = area > 250000 ? 20 : 10;
  const pre: { p: Placement; s: number; tie: number }[] = [];
  for (let angle = 0; angle < 360; angle += 45) {
    for (let cy = 0; cy <= room.length; cy += step) for (let cx = 0; cx <= room.width; cx += step) {
      const p: Placement = { cx, cy, angle, w: room.desk.w, d: room.desk.d };
      if (!isValid(room, p)) continue;
      const chair = chairPoint(p);
      const s = ruleDoor(room, p, chair).points + ruleBacking(room, p, chair, []).points + ruleGlare(room, p, chair).points + ruleBackdrop(room, p, chair, []).points;
      // tie-break: prefer desks tucked near a wall rather than floating mid-room
      const edges = corners(deskRect(p));
      const tie = Math.min(...edges.map(e => Math.min(e.x, e.y, room.width - e.x, room.length - e.y)));
      pre.push({ p, s, tie });
    }
  }
  pre.sort((a, b) => b.s - a.s || a.tie - b.tie);
  const results: Scored[] = [];
  for (const c of pre) {
    if (results.length >= topN) break;
    if (results.some(r => r.placement.angle === c.p.angle && Math.hypot(r.placement.cx - c.p.cx, r.placement.cy - c.p.cy) < 60)) continue;
    const base = scorePlacement(room, c.p, []);
    if (base.rules.find(r => r.key === 'walkway')!.points === 0) continue;
    const { placed, unplaced } = placeItems(room, c.p);
    const full = scorePlacement(room, c.p, placed);
    results.push({ ...full, placedItems: placed, unplaced });
  }
  results.sort((a, b) => b.total - a.total);
  return results;
}

export function scoreCurrent(room: Room): Scored {
  const p = currentPlacement(room);
  return { ...scorePlacement(room, p, []), placedItems: [], unplaced: [] };
}

export const SAMPLE_ROOM: Room = {
  width: 300,
  length: 320,
  hemisphere: 'southern',
  door: { wall: 'S', pos: 'start', width: 80 },
  windows: [{ wall: 'N', pos: 'middle', width: 120 }, { wall: 'W', pos: 'start', width: 100 }],
  desk: { w: 140, d: 70 },
  items: [{ type: 'bookcase', w: 80, d: 30 }],
  currentWall: 'N',
};
