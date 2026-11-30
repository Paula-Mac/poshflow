import type { Room, Scored, Wall } from '../lib/scoring';
import { ITEM_LABEL, openingSegment, doorSwing, dirVec, deskRect, walkPath, wardrobeZones, fixedObstacles } from '../lib/scoring';

interface Props {
  room: Room;
  layout: Scored;
  highlight?: Wall | 'desk' | null;
  showPath?: boolean;
}

const PAD = 40;

export default function FloorPlan({ room, layout, highlight, showPath = true }: Props) {
  const W = room.width, L = room.length;
  const p = layout.placement;
  const f = dirVec(p.angle);
  const chair = layout.chair;
  const path = showPath
    ? walkPath(room, [deskRect(p), ...fixedObstacles(room), ...layout.placedItems.map(i => ({ c: { x: i.cx, y: i.cy }, f: dirVec(i.angle), r: { x: -dirVec(i.angle).y, y: dirVec(i.angle).x }, hw: i.w / 2, hd: i.d / 2 }))], chair)
    : null;
  const door = openingSegment(room, room.door);
  const sw = doorSwing(room);
  const sunWall: Wall = room.hemisphere === 'southern' ? 'N' : 'S';

  const swingPath = (() => {
    const r = room.door.width;
    switch (room.door.wall) {
      case 'S': return `M ${door.p1.x} ${L} L ${door.p1.x} ${L - r} A ${r} ${r} 0 0 1 ${door.p1.x + r} ${L}`;
      case 'N': return `M ${door.p1.x} 0 L ${door.p1.x} ${r} A ${r} ${r} 0 0 0 ${door.p1.x + r} 0`;
      case 'W': return `M 0 ${door.p1.y} L ${r} ${door.p1.y} A ${r} ${r} 0 0 1 0 ${door.p1.y + r}`;
      case 'E': return `M ${W} ${door.p1.y} L ${W - r} ${door.p1.y} A ${r} ${r} 0 0 0 ${W} ${door.p1.y + r}`;
    }
  })();

  const hl = (w: Wall) => highlight === w;
  const wallMid: Record<Wall, { x: number; y: number }> = { N: { x: W / 2, y: 12 }, S: { x: W / 2, y: L - 12 }, W: { x: 14, y: L / 2 }, E: { x: W - 14, y: L / 2 } };

  return (
    <svg className="plan" viewBox={`${-PAD} ${-PAD} ${W + PAD * 2} ${L + PAD * 2}`} role="img"
      aria-label={`Floor plan: desk facing ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(p.angle / 45) % 8]}, score ${layout.total} out of 100`}>
      <defs>
        <pattern id="floor" width="20" height="20" patternUnits="userSpaceOnUse">
          <rect width="20" height="20" fill="#F7F2EA" />
          <path d="M0 20 L20 0" stroke="#EFE7DA" strokeWidth="1" />
        </pattern>
        <linearGradient id="sunbeam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F2C46D" stopOpacity="0.35" />
          <stop offset="1" stopColor="#F2C46D" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* compass */}
      <g transform={`translate(${W + PAD - 14}, ${-PAD + 20})`}>
        <circle r="11" fill="#fff" stroke="#D9CFBF" />
        <path d="M0 -8 L3 2 L0 0 L-3 2 Z" fill="#2C302E" />
        <text y="-14" textAnchor="middle" className="plan-tiny">N</text>
      </g>

      <rect x="0" y="0" width={W} height={L} fill="url(#floor)" />

      {/* light coming in from windows */}
      {room.windows.map((w, i) => {
        const s = openingSegment(room, w);
        const depth = w.wall === sunWall ? 120 : 60;
        const t = w.wall === 'N' ? `translate(0,0)` : w.wall === 'S' ? `translate(0,${L}) scale(1,-1)` : w.wall === 'W' ? `rotate(-90) scale(-1,1)` : `translate(${W},0) rotate(90)`;
        const a = w.wall === 'N' || w.wall === 'S' ? s.a : s.a;
        const b = w.wall === 'N' || w.wall === 'S' ? s.b : s.b;
        return <path key={i} transform={t} d={`M ${a} 0 L ${b} 0 L ${b + 25} ${depth} L ${a - 25} ${depth} Z`} fill="url(#sunbeam)" />;
      })}

      {/* walkway */}
      {path && path.length > 1 && (
        <polyline points={path.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#3E5C76" strokeOpacity="0.16" strokeWidth="60" strokeLinecap="round" strokeLinejoin="round" />
      )}

      {/* walls */}
      <rect x="0" y="0" width={W} height={L} fill="none" stroke="#2C302E" strokeWidth="6" />
      {(['N', 'E', 'S', 'W'] as Wall[]).map(w => hl(w) && (
        <circle key={w} cx={wallMid[w].x} cy={wallMid[w].y} r="9" fill="#B8935A" className="pulse" />
      ))}

      {/* windows */}
      {room.windows.map((w, i) => {
        const s = openingSegment(room, w);
        return <line key={i} x1={s.p1.x} y1={s.p1.y} x2={s.p2.x} y2={s.p2.y} stroke="#7FA7C9" strokeWidth="9" />;
      })}

      {/* door */}
      <line x1={door.p1.x} y1={door.p1.y} x2={door.p2.x} y2={door.p2.y} stroke="#F7F2EA" strokeWidth="9" />
      <rect x={sw.x0} y={sw.y0} width={sw.x1 - sw.x0} height={sw.y1 - sw.y0} fill="#2C302E" opacity="0.04" />
      <path d={swingPath} fill="none" stroke="#2C302E" strokeWidth="1.5" strokeDasharray="4 4" />
      <text x={door.center.x} y={door.center.y + (room.door.wall === 'N' ? -12 : room.door.wall === 'S' ? 22 : 4)}
        dx={room.door.wall === 'W' ? -26 : room.door.wall === 'E' ? 26 : 0} textAnchor="middle" className="plan-label">door</text>

      {/* wardrobe (fixed) + the space its doors need */}
      {(() => {
        const z = wardrobeZones(room);
        if (!z) return null;
        const { body: b, front: fr } = z;
        return (
          <g>
            <rect x={fr.x0} y={fr.y0} width={fr.x1 - fr.x0} height={fr.y1 - fr.y0} fill="#8E7A5A" opacity="0.06" stroke="#8E7A5A" strokeWidth="1" strokeDasharray="4 4" />
            <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} rx="3" fill="#CDBFA8" stroke="#8E7A5A" strokeWidth="1.5" />
            <text x={(b.x0 + b.x1) / 2} y={(b.y0 + b.y1) / 2 + 4} textAnchor="middle" className="plan-tiny">wardrobe</text>
          </g>
        );
      })()}

      {/* other furniture */}
      {layout.placedItems.map((it, i) => (
        <g key={i} transform={`translate(${it.cx} ${it.cy}) rotate(${it.angle})`}>
          <rect x={-it.w / 2} y={-it.d / 2} width={it.w} height={it.d} rx="4" fill={it.type === 'bookcase' || it.type === 'tallcabinet' ? '#D9C7A7' : it.type === 'armchair' ? '#C9D3DC' : '#E4DCCF'} stroke="#8E7A5A" strokeWidth="1.5" />
          <text y="4" textAnchor="middle" className="plan-tiny" transform={`rotate(${-it.angle})`}>{ITEM_LABEL[it.type]}</text>
        </g>
      ))}

      {/* desk + chair */}
      <g transform={`translate(${p.cx} ${p.cy}) rotate(${p.angle})`}>
        <rect x={-p.w / 2} y={-p.d / 2} width={p.w} height={p.d} rx="5" fill={highlight === 'desk' ? '#E9D8B6' : '#FFFFFF'} stroke="#2C302E" strokeWidth="2.5" />
        <rect x={-p.w / 4} y={-p.d / 2 + 6} width={p.w / 2} height="5" rx="2" fill="#2C302E" opacity="0.75" />
      </g>
      <circle cx={chair.x} cy={chair.y} r="20" fill="#B8935A" />
      <line x1={chair.x} y1={chair.y} x2={chair.x + f.x * 70} y2={chair.y + f.y * 70} stroke="#B8935A" strokeWidth="4" markerEnd="" />
      <path d={`M ${chair.x + f.x * 80} ${chair.y + f.y * 80} l ${-f.x * 16 + f.y * 9} ${-f.y * 16 - f.x * 9} l ${-f.y * 18} ${f.x * 18} z`} fill="#B8935A" />
      <text x={chair.x} y={chair.y + 4} textAnchor="middle" className="plan-you">you</text>

      {/* scale */}
      <g transform={`translate(0, ${L + 22})`}>
        <line x1="0" x2="100" y1="0" y2="0" stroke="#8C8478" strokeWidth="2" />
        <text x="104" y="4" className="plan-tiny">1 m</text>
      </g>
    </svg>
  );
}
