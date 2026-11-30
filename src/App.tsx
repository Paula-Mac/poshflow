import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  SAMPLE_ROOM, optimise, scoreCurrent, wallLength, wardrobeBlocksDoor, ITEM_LABEL,
  type Room, type Wall, type Pos, type Item, type Scored, type Opening,
} from './lib/scoring';
import FloorPlan from './components/FloorPlan';
import { callAI, shrinkImage } from './lib/ai';
import { supabase } from './lib/supabase';

type Screen = 'home' | 'setup' | 'results' | 'rooms' | 'privacy';
type Units = 'metric' | 'imperial';

const WALLS: Wall[] = ['N', 'E', 'S', 'W'];
const WALL_NAME: Record<Wall, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const OPPOSITE: Record<Wall, Wall> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const LEFT_OF: Record<Wall, Wall> = { N: 'W', E: 'N', S: 'E', W: 'S' }; // wall on your left when facing a direction
const POS_NAME: Record<Pos, string> = { start: 'Left / top', middle: 'Middle', end: 'Right / bottom' };
const FACING = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const facingName = (angle: number) => FACING[Math.round(angle / 45) % 8];
const LS_ROOM = 'poshflow_room';

function loadRoom(): Room | null {
  try { const s = localStorage.getItem(LS_ROOM); return s ? (JSON.parse(s) as Room) : null; } catch { return null; }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => (loadRoom() ? 'results' : 'home'));
  const [room, setRoom] = useState<Room>(() => loadRoom() ?? SAMPLE_ROOM);
  const [units, setUnits] = useState<Units>('metric');
  const [session, setSession] = useState<Session | null>(null);
  const [isSample, setIsSample] = useState(() => !loadRoom());
  // Each screen change adds a browser history entry, so the phone's back gesture
  // and the browser back button step back through PoshFlow instead of leaving it.
  const go = (s: Screen) => { try { history.pushState({ poshflow: s }, ''); } catch { /* ignore */ } setScreen(s); window.scrollTo(0, 0); };
  useEffect(() => {
    try { history.replaceState({ poshflow: screen }, ''); } catch { /* ignore */ }
    const onPop = (e: PopStateEvent) => { const s = e.state?.poshflow as Screen | undefined; setScreen(s ?? 'home'); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // My rooms and Privacy are only reached through go(), so the previous history entry is always a PoshFlow screen.
  const back = () => { if (history.state?.poshflow && history.length > 1) history.back(); else go(loadRoom() ? 'results' : 'home'); };

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (screen === 'results') { try { localStorage.setItem(LS_ROOM, JSON.stringify(room)); } catch { /* ignore */ } }
  }, [screen, room]);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [screen]);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go('home')} aria-label="PoshFlow home">
          <span className="brand-mark" aria-hidden>◱</span> PoshFlow
        </button>
        <nav>
          {supabase && session && <button className="link" onClick={() => go('rooms')}>My rooms</button>}
          <button className="link" onClick={() => go('privacy')}>Privacy</button>
        </nav>
      </header>

      {screen === 'home' && (
        <Home
          onSample={() => { setRoom(SAMPLE_ROOM); setIsSample(true); go('results'); }}
          onSetup={() => { setIsSample(false); go('setup'); }}
        />
      )}
      {screen === 'setup' && (
        <Setup room={room} units={units} setUnits={setUnits}
          onDone={r => { setRoom(r); setIsSample(false); go('results'); }}
          onBack={() => go('home')} />
      )}
      {screen === 'results' && (
        <Results room={room} setRoom={setRoom} isSample={isSample} session={session}
          onEdit={() => go('setup')} onRooms={() => go('rooms')} />
      )}
      {screen === 'rooms' && <MyRooms session={session} onBack={back} onOpen={r => { setRoom(r); setIsSample(false); go('results'); }} />}
      {screen === 'privacy' && <Privacy session={session} onBack={back} />}

      <footer className="foot">
        PoshFlow · AI Home Office Makeover Blueprint · Layout guidance only. Check your measurements before moving heavy furniture.
      </footer>
    </div>
  );
}

/* ---------------- Home ---------------- */
function Home({ onSample, onSetup }: { onSample: () => void; onSetup: () => void }) {
  return (
    <main className="home">
      <p className="eyebrow">AI Home Office Makeover Blueprint</p>
      <h1>Make your desk work as hard as you do.</h1>
      <p className="lede">
        Crunching numbers, creating or on camera, where you sit shapes how you look and feel.
        PoshFlow tries every layout your room allows, before you lift a thing, and shows you your desk's best spot
        using the furniture you already own. <strong>Is your desk working for you?</strong>
      </p>
      <div className="cta">
        <button className="btn primary" onClick={onSample}>See a sample room</button>
        <button className="btn ghost" onClick={onSetup}>Score my room</button>
      </div>
      <p className="micro">No sign-up · Your photos are never stored</p>

      <section className="how">
        <div><span>1</span><h3>Measure your room</h3><p>Size, door, windows and the furniture you own. Custom sizes welcome.</p></div>
        <div><span>2</span><h3>We try every layout</h3><p>Every spot your desk could go, scored on five rules that usually pull against each other. No heavy lifting, no scuffed walls.</p></div>
        <div><span>3</span><h3>Get your blueprint</h3><p>Your before and after score, a floor plan, and why it works, in plain English.</p></div>
      </section>
    </main>
  );
}

/* ---------------- Setup ---------------- */
function Setup({ room, units, setUnits, onDone, onBack }: {
  room: Room; units: Units; setUnits: (u: Units) => void; onDone: (r: Room) => void; onBack: () => void;
}) {
  const [step, setStep] = useState(0);
  const [r, setR] = useState<Room>(room);
  const [locMsg, setLocMsg] = useState('');
  const [facing, setFacing] = useState<Wall | null>(null);
  const big = units === 'metric' ? 100 : 30.48;   // cm per m / ft
  const small = units === 'metric' ? 1 : 2.54;    // cm per cm / in
  const bigU = units === 'metric' ? 'm' : 'ft';
  const smallU = units === 'metric' ? 'cm' : 'in';
  const show = (cm: number, k: number, dp = 1) => +(cm / k).toFixed(dp);

  const useLocation = () => {
    if (!navigator.geolocation) { setLocMsg('Location is not available on this device — choose below.'); return; }
    setLocMsg('Finding your hemisphere…');
    navigator.geolocation.getCurrentPosition(
      p => {
        const h = p.coords.latitude < 0 ? 'southern' : 'northern';
        setR({ ...r, hemisphere: h });
        setLocMsg(`Got it — ${h} hemisphere, so your sunny side is ${h === 'southern' ? 'north' : 'south'}.`);
      },
      () => setLocMsg('No problem — just choose your hemisphere below.'),
      { timeout: 8000 },
    );
  };

  const setOpening = (which: 'door' | number, o: Partial<Opening>) => {
    if (which === 'door') setR({ ...r, door: { ...r.door, ...o } });
    else setR({ ...r, windows: r.windows.map((w, i) => (i === which ? { ...w, ...o } : w)) });
  };
  const toggleItem = (type: Item['type'], def: Item) => {
    const has = r.items.some(i => i.type === type);
    setR({ ...r, items: has ? r.items.filter(i => i.type !== type) : [...r.items, def] });
  };
  const setItem = (type: Item['type'], k: 'w' | 'd', v: number) =>
    setR({ ...r, items: r.items.map(i => (i.type === type ? { ...i, [k]: v } : i)) });

  const roomOk = r.width >= 180 && r.length >= 180 && r.width <= 1200 && r.length <= 1200;
  const wardrobeClash = wardrobeBlocksDoor(r);
  const wardrobeOk = !r.wardrobe || (r.wardrobe.width >= 50 && r.wardrobe.width <= wallLength(r, r.wardrobe.wall));
  const deskOk = r.desk.w >= 60 && r.desk.d >= 40 && r.desk.w <= 300 && r.desk.d <= 150;

  return (
    <main className="setup">
      <div className="dots" aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}</div>

      {step === 0 && (
        <section className="card">
          <h2>Your room</h2>
          <div className="seg" role="group" aria-label="Units">
            <button className={units === 'metric' ? 'on' : ''} onClick={() => setUnits('metric')}>Metres</button>
            <button className={units === 'imperial' ? 'on' : ''} onClick={() => setUnits('imperial')}>Feet</button>
          </div>
          <div className="row2">
            <label>Width (west → east wall)
              <span className="unit"><input type="number" inputMode="decimal" step="0.1" value={show(r.width, big)}
                onChange={e => setR({ ...r, width: Math.round(+e.target.value * big) })} />{bigU}</span>
            </label>
            <label>Length (north → south wall)
              <span className="unit"><input type="number" inputMode="decimal" step="0.1" value={show(r.length, big)}
                onChange={e => setR({ ...r, length: Math.round(+e.target.value * big) })} />{bigU}</span>
            </label>
          </div>
          {!roomOk && <p className="warn">Rooms between 1.8 m and 12 m each way work best.</p>}

          <h3>Where in the world?</h3>
          <p className="hint">Sunlight comes from the north in the southern hemisphere and from the south in the northern. It decides where glare comes from.</p>
          <button className="btn ghost small" onClick={useLocation}>📍 Use my location</button>
          {locMsg && <p className="hint">{locMsg}</p>}
          <div className="seg" role="group" aria-label="Hemisphere">
            <button className={r.hemisphere === 'southern' ? 'on' : ''} onClick={() => setR({ ...r, hemisphere: 'southern' })}>Southern (NZ, AU…)</button>
            <button className={r.hemisphere === 'northern' ? 'on' : ''} onClick={() => setR({ ...r, hemisphere: 'northern' })}>Northern (US, UK…)</button>
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="card">
          <h2>Door and windows</h2>
          <details className="orient" open>
            <summary>Not sure which wall is which?</summary>
            <ol>
              <li>Stand in the doorway, facing into the room.</li>
              <li>Open your phone's compass (iPhone: the Compass app; Android: Google Maps, tap the blue dot) and see which way you're facing.</li>
              <li>Tap it below. We'll set your door and tell you which wall is which.</li>
            </ol>
            <div className="seg four" role="group" aria-label="Direction you face from the doorway">
              {WALLS.map(w => <button key={w} className={facing === w ? 'on' : ''}
                onClick={() => { setFacing(w); setR({ ...r, door: { ...r.door, wall: OPPOSITE[w] } }); }}>{WALL_NAME[w]}</button>)}
            </div>
            {facing && <p className="map">
              Facing in from the door: the wall <b>ahead</b> is {WALL_NAME[facing]}, on your <b>left</b> is {WALL_NAME[LEFT_OF[facing]]},
              on your <b>right</b> is {WALL_NAME[OPPOSITE[LEFT_OF[facing]]]}, and the door is on the {WALL_NAME[OPPOSITE[facing]]} wall.
              Use the same walls for your windows and wardrobe.
            </p>}
          </details>
          <p className="hint">North is at the top of the plan. On the north and south walls, positions run left to right. On the east and west walls, top to bottom.</p>
          <OpeningPicker label="Door" value={r.door} onChange={o => setOpening('door', o)} />
          {r.windows.map((w, i) => (
            <div key={i} className="opening">
              <OpeningPicker label={`Window ${i + 1}`} value={w} onChange={o => setOpening(i, o)} />
              <button className="link small" onClick={() => setR({ ...r, windows: r.windows.filter((_, j) => j !== i) })}>Remove window</button>
            </div>
          ))}
          {r.windows.length < 3 && (
            <button className="btn ghost small" onClick={() => setR({ ...r, windows: [...r.windows, { wall: 'E', pos: 'middle', width: 120 }] })}>+ Add a window</button>
          )}
          <MiniPlan room={r} />
        </section>
      )}

      {step === 2 && (
        <section className="card">
          <h2>Your furniture</h2>
          <p className="hint">Use your real sizes. Cut-down or custom pieces are fine.</p>
          <div className="furn">
            <strong>Desk</strong>
            <label>Width<span className="unit"><input type="number" inputMode="decimal" value={show(r.desk.w, small, 0)}
              onChange={e => setR({ ...r, desk: { ...r.desk, w: Math.round(+e.target.value * small) } })} />{smallU}</span></label>
            <label>Depth<span className="unit"><input type="number" inputMode="decimal" value={show(r.desk.d, small, 0)}
              onChange={e => setR({ ...r, desk: { ...r.desk, d: Math.round(+e.target.value * small) } })} />{smallU}</span></label>
          </div>
          {!deskOk && <p className="warn">Desks between 60–300 cm wide and 40–150 cm deep work best.</p>}
          {([
            ['bookcase', 'Bookcase', { type: 'bookcase', w: 80, d: 30 }],
            ['cabinet', '2-drawer filing cabinet (under or beside the desk)', { type: 'cabinet', w: 45, d: 60 }],
            ['tallcabinet', 'Tall filing cabinet (stands against a wall)', { type: 'tallcabinet', w: 47, d: 62 }],
            ['armchair', 'Armchair', { type: 'armchair', w: 80, d: 80 }],
          ] as [Item['type'], string, Item][]).map(([type, label, def]) => {
            const it = r.items.find(i => i.type === type);
            return (
              <div className="furn" key={type}>
                <label className="check"><input type="checkbox" checked={!!it} onChange={() => toggleItem(type, def)} /> {label}</label>
                {it && <>
                  <label>Width<span className="unit"><input type="number" inputMode="decimal" value={show(it.w, small, 0)} onChange={e => setItem(type, 'w', Math.round(+e.target.value * small))} />{smallU}</span></label>
                  <label>Depth<span className="unit"><input type="number" inputMode="decimal" value={show(it.d, small, 0)} onChange={e => setItem(type, 'd', Math.round(+e.target.value * small))} />{smallU}</span></label>
                </>}
              </div>
            );
          })}
          <div className="furn">
            <label className="check"><input type="checkbox" checked={!!r.wardrobe}
              onChange={() => setR({ ...r, wardrobe: r.wardrobe ? null : { wall: 'E', pos: 'middle', width: 180 } })} /> Wardrobe</label>
            {r.wardrobe && <label>Width<span className="unit"><input type="number" inputMode="decimal" value={show(r.wardrobe.width, small, 0)}
              onChange={e => setR({ ...r, wardrobe: { ...r.wardrobe!, width: Math.round(+e.target.value * small) } })} />{smallU}</span></label>}
          </div>
          {r.wardrobe && <>
            <p className="hint">Wardrobes stay put. We keep your desk and chair clear of it, with room to open the doors.</p>
            {facing && <p className="hint">From the doorway: {WALL_NAME[LEFT_OF[facing]]} is on your left, {WALL_NAME[OPPOSITE[LEFT_OF[facing]]]} on your right, {WALL_NAME[facing]} straight ahead.</p>}
            <OpeningPicker label="Wardrobe" value={r.wardrobe} onChange={o => setR({ ...r, wardrobe: { ...r.wardrobe!, ...o } })} />
            <div className="seg" role="group" aria-label="Wardrobe doors">
              <button className={(r.wardrobeDoors ?? 'sliding') === 'sliding' ? 'on' : ''} onClick={() => setR({ ...r, wardrobeDoors: 'sliding' })}>Sliding doors</button>
              <button className={r.wardrobeDoors === 'hinged' ? 'on' : ''} onClick={() => setR({ ...r, wardrobeDoors: 'hinged' })}>Doors open outwards</button>
            </div>
            {wardrobeClash && <p className="warn">The wardrobe sits where your room door swings open — move it along the wall or to another wall.</p>}
            {!wardrobeOk && <p className="warn">Wardrobes between 50 cm and the length of the wall work best.</p>}
            <MiniPlan room={r} />
          </>}
          <h3>Where is your desk now?</h3>
          <p className="hint">Pick the wall it's pushed against. We'll assume you face that wall.</p>
          <div className="seg four" role="group" aria-label="Current desk wall">
            {WALLS.map(w => <button key={w} className={r.currentWall === w ? 'on' : ''} onClick={() => setR({ ...r, currentWall: w })}>{WALL_NAME[w]}</button>)}
          </div>
        </section>
      )}

      <div className="nav">
        <button className="btn ghost" onClick={() => (step === 0 ? onBack() : setStep(step - 1))}>Back</button>
        {step < 2
          ? <button className="btn primary" disabled={step === 0 && !roomOk} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="btn primary" disabled={!deskOk || wardrobeClash || !wardrobeOk} onClick={() => onDone(r)}>Show me the best spot</button>}
      </div>
    </main>
  );
}

function OpeningPicker({ label, value, onChange }: { label: string; value: Opening; onChange: (o: Partial<Opening>) => void }) {
  return (
    <fieldset className="picker">
      <legend>{label}</legend>
      <div className="seg four" role="group" aria-label={`${label} wall`}>
        {WALLS.map(w => <button key={w} className={value.wall === w ? 'on' : ''} onClick={() => onChange({ wall: w })}>{WALL_NAME[w]}</button>)}
      </div>
      <div className="seg" role="group" aria-label={`${label} position`}>
        {(['start', 'middle', 'end'] as Pos[]).map(p => <button key={p} className={value.pos === p ? 'on' : ''} onClick={() => onChange({ pos: p })}>{POS_NAME[p]}</button>)}
      </div>
    </fieldset>
  );
}

function MiniPlan({ room }: { room: Room }) {
  const cur = useMemo(() => scoreCurrent(room), [room]);
  return <div className="mini"><FloorPlan room={room} layout={cur} showPath={false} /></div>;
}

/* ---------------- Results ---------------- */
interface Explain { chosenIndex: number; headline: string; explanation: string; tip: string }
interface Backdrop { score: number; verdict: string; distractions: string[]; fixes: string[] }
interface Upgrade { title: string; why: string; placement: Wall | 'desk'; budget: string }

function summarise(s: Scored) {
  return { total: s.total, facing: facingName(s.placement.angle), rules: s.rules.map(r => ({ rule: r.label, points: `${r.points}/${r.max}`, reason: r.reason })) };
}

function Results({ room, setRoom, isSample, session, onEdit, onRooms }: {
  room: Room; setRoom: (r: Room) => void; isSample: boolean; session: Session | null; onEdit: () => void; onRooms: () => void;
}) {
  const current = useMemo(() => scoreCurrent(room), [room]);
  const options = useMemo(() => optimise(room, 3), [room]);
  const [ai, setAi] = useState<Explain | null>(null);
  const [aiState, setAiState] = useState<'loading' | 'done' | 'fallback'>('loading');
  const [view, setView] = useState<'after' | 'before'>('after');
  const [backdrop, setBackdrop] = useState<Backdrop | null>(null);
  const [highlight, setHighlight] = useState<Wall | 'desk' | null>(null);

  useEffect(() => {
    if (options.length === 0) return;
    let live = true;
    setAi(null); setAiState('loading');
    callAI<Explain>('explain', {
      room: { width: room.width, length: room.length, hemisphere: room.hemisphere, door: room.door, windows: room.windows, desk: room.desk, wardrobe: room.wardrobe ?? null, wardrobeDoors: room.wardrobe ? (room.wardrobeDoors ?? 'sliding') : null },
      current: summarise(current),
      options: options.map(summarise),
      priority: 'daily video calls plus focused work',
    })
      .then(res => { if (!live) return; const i = Math.min(Math.max(0, Number(res.chosenIndex) || 0), options.length - 1); setAi({ ...res, chosenIndex: i }); setAiState('done'); })
      .catch(() => { if (live) setAiState('fallback'); });
    return () => { live = false; };
  }, [options, current, room]);

  if (options.length === 0) {
    return (
      <main className="results">
        <section className="card">
          <h2>That room is a tight squeeze</h2>
          <p>We couldn't fit your desk with a 90 cm chair space and a clear path from the door. Try a narrower desk, or check the room size, door position{room.wardrobe ? ' and wardrobe' : ''}.</p>
          <button className="btn primary" onClick={onEdit}>Edit my room</button>
        </section>
      </main>
    );
  }

  const chosen = options[ai?.chosenIndex ?? 0];
  const shown = view === 'after' ? chosen : current;
  const gain = chosen.total - current.total;

  return (
    <main className="results">
      {isSample && <p className="banner">This is a sample room: 3.0 × 3.2 m, with the desk pushed against the north window. <button className="link" onClick={onEdit}>Try my own room →</button></p>}

      <section className="score card">
        <div className="score-row">
          <div><p className="eyebrow">Now</p><p className="num before">{current.total}</p></div>
          <div className="arrow" aria-hidden>→</div>
          <div><p className="eyebrow">PoshFlow</p><p className="num after">{chosen.total}</p></div>
        </div>
        <p className="score-sub">{gain > 0 ? `+${gain} points by moving the desk you already own.` : 'Good news: your desk is already close to the best spot this room allows.'}</p>
      </section>

      <section className="card">
        <div className="seg" role="group" aria-label="Plan view">
          <button className={view === 'before' ? 'on' : ''} onClick={() => setView('before')}>Now</button>
          <button className={view === 'after' ? 'on' : ''} onClick={() => setView('after')}>Recommended</button>
        </div>
        <FloorPlan room={room} layout={shown} highlight={highlight} />
        <p className="legend"><i className="lg-win" /> window <i className="lg-walk" /> walkway <i className="lg-you" /> you, facing {facingName(shown.placement.angle)}</p>
        <div className="seg hemi" role="group" aria-label="Hemisphere">
          <button className={room.hemisphere === 'southern' ? 'on' : ''} onClick={() => setRoom({ ...room, hemisphere: 'southern' })}>Southern hemisphere</button>
          <button className={room.hemisphere === 'northern' ? 'on' : ''} onClick={() => setRoom({ ...room, hemisphere: 'northern' })}>Northern hemisphere</button>
        </div>
      </section>

      <section className="card why">
        <p className="eyebrow">Why this layout {aiState === 'done' && <span className="ai-tag">AI</span>}</p>
        {aiState === 'loading' && <p className="shimmer">Weighing up your door, light and call backdrop…</p>}
        {aiState === 'done' && ai && <>
          <h2>{ai.headline}</h2>
          <p>{ai.explanation}</p>
          {ai.tip && <p className="tip"><strong>Moving tip:</strong> {ai.tip}</p>}
        </>}
        {aiState === 'fallback' && <>
          <h2>Door in view, light from the side</h2>
          <p>We tried every spot your desk could go in this room, and this one came out on top across all five rules. The breakdown below shows where every point comes from.</p>
        </>}
      </section>

      <section className="card">
        <h2>Score breakdown</h2>
        <ul className="rules">
          {chosen.rules.map((r, i) => {
            const before = current.rules[i];
            return (
              <li key={r.key}>
                <div className="rule-head"><span>{r.label}</span><span className="pts">{before.points} → <b>{r.points}</b>/{r.max}</span></div>
                <div className="bar"><span className="b0" style={{ width: `${(before.points / r.max) * 100}%` }} /><span className="b1" style={{ width: `${(r.points / r.max) * 100}%` }} /></div>
                <p className="reason">{r.reason}</p>
              </li>
            );
          })}
        </ul>
        {room.items.some(i => i.type === 'cabinet') && <p className="hint">Your 2-drawer cabinet tucks under or beside the desk, so it isn't drawn on the plan.</p>}
        {chosen.unplaced.length > 0 && <p className="warn">Couldn't fit: {chosen.unplaced.map(u => ITEM_LABEL[u.type]).join(', ')} — without blocking the walkway. Consider another room for it.</p>}
      </section>

      <BackdropCheck room={room} chosen={chosen} onResult={setBackdrop} />
      <Upgrades room={room} chosen={chosen} backdrop={backdrop} onHighlight={setHighlight} />
      <SaveBlock room={room} current={current} chosen={chosen} ai={ai} backdrop={backdrop} session={session} onRooms={onRooms} />

      <button className="btn ghost wide" onClick={onEdit}>Edit room details</button>
    </main>
  );
}

function BackdropCheck({ room, chosen, onResult }: { room: Room; chosen: Scored; onResult: (b: Backdrop) => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [res, setRes] = useState<Backdrop | null>(null);
  const [preview, setPreview] = useState('');
  const [err, setErr] = useState('');
  const [lastFile, setLastFile] = useState<File | null>(null);

  const onFile = async (f: File | undefined | null) => {
    if (!f) return;
    setLastFile(f);
    setState('loading'); setErr('');
    try {
      const img = await shrinkImage(f);
      setPreview(img.preview);
      const behind = chosen.rules.find(r => r.key === 'backdrop')?.reason;
      const out = await callAI<Backdrop>('backdrop', {
        image: img.data, mediaType: img.mediaType,
        context: `Recommended desk faces ${facingName(chosen.placement.angle)}; layout engine says: ${behind}. ${room.hemisphere} hemisphere.`,
      });
      setRes(out); onResult(out); setState('done');
    } catch (e: any) {
      setErr(e?.message?.includes('session') ? e.message : 'We couldn\'t check that photo just now — please try again.');
      setState('error');
    }
  };

  return (
    <section className="card">
      <p className="eyebrow">Video call backdrop <span className="ai-tag">AI</span></p>
      <h2>What will callers see from your new spot?</h2>
      <p className="hint">Before you move anything, stand where your chair goes in the recommended layout, face the way the arrow points, then turn around and photograph the wall behind you. We'll show you how it will look on calls and what to fix.</p>
      <label className="btn primary file">
        {state === 'done' ? 'Check another photo' : state === 'error' ? 'Use a different photo' : 'Photograph my new backdrop'}
        <input type="file" accept="image/*" capture="environment"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; onFile(f); }} />
      </label>
      <p className="micro">🔒 Your photo is only used for this check and is never stored.</p>
      {preview && <img className="preview" src={preview} alt="Your backdrop photo" />}
      {state === 'loading' && <p className="shimmer">Looking at what your callers will see…</p>}
      {state === 'error' && <>
        <p className="warn">{err}</p>
        {lastFile && <button className="btn ghost small" onClick={() => onFile(lastFile)}>Try this photo again</button>}
      </>}
      {state === 'done' && res && (
        <div className="backdrop-res">
          <p className="bd-score"><b>{res.score}</b>/10</p>
          <p className="verdict">{res.verdict}</p>
          {res.distractions?.length > 0 && <><h3>Distracting</h3><ul>{res.distractions.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          {res.fixes?.length > 0 && <><h3>Quick fixes</h3><ul className="fixes">{res.fixes.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
        </div>
      )}
    </section>
  );
}

/** Built-in upgrades used when the AI call fails — chosen from the room's weakest rules. */
function fallbackUpgrades(room: Room, chosen: Scored): Upgrade[] {
  const WALL_AT: Wall[] = ['N', 'E', 'S', 'W'];
  const faced = WALL_AT[Math.round(chosen.placement.angle / 90) % 4];
  const behind = WALL_AT[(WALL_AT.indexOf(faced) + 2) % 4];
  const windowWall: Wall | 'desk' =
    room.windows.find(w => w.wall === faced)?.wall ?? room.windows[0]?.wall ?? faced;

  const ideas: Record<string, Upgrade[]> = {
    glare: [{ title: 'Sheer blind or curtain', why: 'Softens daylight on your screen without darkening the room.', placement: windowWall, budget: 'under $100' }],
    backdrop: [
      { title: 'Warm lamp behind you', why: 'Adds depth and a warm glow to what callers see behind you.', placement: behind, budget: 'under $100' },
      { title: 'Tall plant in frame', why: 'Breaks up a plain or busy backdrop and makes it feel considered.', placement: behind, budget: 'under $50' },
    ],
    backing: [{ title: 'Bookcase or folding screen', why: 'Gives you a solid, tidy wall behind your chair instead of open floor.', placement: behind, budget: 'under $200' }],
    door: [{ title: 'Small angled desk mirror', why: 'Lets you see the door without turning round.', placement: 'desk', budget: 'under $50' }],
    walkway: [{ title: 'Wall hooks and slim storage', why: 'Gets bags and clutter off the floor so the path to your chair stays clear.', placement: behind, budget: 'under $50' }],
  };
  const extras: Upgrade[] = [
    { title: 'Warm desk lamp', why: 'Even, front-on light flatters you on calls on dark afternoons.', placement: 'desk', budget: 'under $50' },
    { title: 'Cable tidy tray', why: 'Hides the cable tangle so your desk looks calm and finished.', placement: 'desk', budget: 'under $50' },
    { title: 'Textured rug under desk', why: 'Softens echo on calls and zones the desk as its own space.', placement: 'desk', budget: 'under $100' },
  ];

  const weakest = [...chosen.rules]
    .filter(r => r.points < r.max)
    .sort((a, b) => (b.max - b.points) - (a.max - a.points));
  const out: Upgrade[] = [];
  for (const r of weakest) for (const u of ideas[r.key] ?? []) if (out.length < 3 && !out.some(o => o.title === u.title)) out.push(u);
  for (const u of extras) if (out.length < 3) out.push(u);
  return out;
}

function Upgrades({ room, chosen, backdrop, onHighlight }: { room: Room; chosen: Scored; backdrop: Backdrop | null; onHighlight: (w: Wall | 'desk' | null) => void }) {
  const [items, setItems] = useState<Upgrade[] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [active, setActive] = useState<number | null>(null);

  const run = async () => {
    setState('loading');
    try {
      const out = await callAI<Upgrade[]>('upgrades', {
        room: { width: room.width, length: room.length, hemisphere: room.hemisphere, door: room.door, windows: room.windows, items: room.items, wardrobe: room.wardrobe ?? null, wardrobeDoors: room.wardrobe ? (room.wardrobeDoors ?? 'sliding') : null },
        layout: summarise(chosen),
        backdrop,
        currency: room.hemisphere === 'southern' ? 'NZD' : 'USD',
      });
      const good = Array.isArray(out) ? out.filter(u => u && u.title && u.why).slice(0, 3) : [];
      setItems(good.length > 0 ? good : fallbackUpgrades(room, chosen)); setState('done');
    } catch { setItems(fallbackUpgrades(room, chosen)); setState('done'); }
  };

  return (
    <section className="card">
      <p className="eyebrow">Posh on a budget <span className="ai-tag">AI</span></p>
      <h2>Three affordable upgrades for this room</h2>
      {state === 'idle' && <><p className="hint">Small touches chosen for your room's light, backdrop and layout{backdrop ? ', and your photo' : ''}.</p>
        <button className="btn primary" onClick={run}>Show my upgrades</button></>}
      {state === 'loading' && <p className="shimmer">Picking upgrades for your room…</p>}
      {state === 'error' && <><p className="warn">We couldn't fetch suggestions just now.</p><button className="btn ghost small" onClick={run}>Try again</button></>}
      {state === 'done' && items && (
        <div className="upgrades">
          {items.map((u, i) => (
            <button key={i} className={`upgrade ${active === i ? 'on' : ''}`}
              onClick={() => { const n = active === i ? null : i; setActive(n); onHighlight(n === null ? null : u.placement); }}>
              <span className="budget">{u.budget}</span>
              <strong>{u.title}</strong>
              <span>{u.why}</span>
              <span className="where">📍 {u.placement === 'desk' ? 'On your desk' : `${WALL_NAME[u.placement as Wall] ?? ''} wall`} — tap to see on the plan</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function SaveBlock({ room, current, chosen, ai, backdrop, session, onRooms }: {
  room: Room; current: Scored; chosen: Scored; ai: Explain | null; backdrop: Backdrop | null; session: Session | null; onRooms: () => void;
}) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [name, setName] = useState('My home office');
  const [busy, setBusy] = useState(false);
  if (!supabase) return null;

  const sendLink = async () => {
    setBusy(true); setMsg('');
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    setMsg(error ? error.message : 'Check your email for a sign-in link. Your room will be waiting when you come back.');
  };
  const save = async () => {
    setBusy(true); setMsg('');
    const { error } = await supabase!.from('rooms').insert({
      user_id: session!.user.id,
      name,
      room,
      current_layout: { placement: current.placement, rules: current.rules },
      recommended_layout: { placement: chosen.placement, rules: chosen.rules, items: chosen.placedItems },
      before_score: current.total,
      after_score: chosen.total,
      explanation: ai?.explanation ?? null,
      backdrop_critique: backdrop,
    });
    setBusy(false);
    setMsg(error ? `Couldn't save: ${error.message}` : 'Saved to My rooms.');
  };

  return (
    <section className="card save">
      <h2>Save my blueprint</h2>
      {!session ? <>
        <p className="hint">Optional. We'll email you a one-tap sign-in link, no password needed.</p>
        <div className="inline">
          <input type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email" />
          <button className="btn primary" disabled={busy || !email.includes('@')} onClick={sendLink}>Email me a link</button>
        </div>
      </> : <>
        <div className="inline">
          <input value={name} onChange={e => setName(e.target.value)} aria-label="Room name" />
          <button className="btn primary" disabled={busy} onClick={save}>Save</button>
        </div>
        <button className="link" onClick={onRooms}>View my rooms →</button>
      </>}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

/* ---------------- My rooms + privacy ---------------- */
interface SavedRoom { id: string; name: string; room: Room; before_score: number; after_score: number; created_at: string }

function MyRooms({ session, onOpen, onBack }: { session: Session | null; onOpen: (r: Room) => void; onBack: () => void }) {
  const [rows, setRows] = useState<SavedRoom[] | null>(null);
  useEffect(() => {
    if (!supabase || !session) return;
    supabase.from('rooms').select('id,name,room,before_score,after_score,created_at').order('created_at', { ascending: false })
      .then(({ data }) => setRows((data as SavedRoom[]) ?? []));
  }, [session]);
  if (!supabase || !session) return <main className="results"><button className="link backlink" onClick={onBack}>← Back</button><section className="card"><h2>My rooms</h2><p>Sign in from a results page to save rooms.</p></section></main>;
  return (
    <main className="results">
      <button className="link backlink" onClick={onBack}>← Back</button>
      <section className="card">
        <h2>My rooms</h2>
        {rows === null && <p className="shimmer">Loading…</p>}
        {rows?.length === 0 && <p className="hint">Nothing saved yet.</p>}
        <ul className="saved">
          {rows?.map(r => (
            <li key={r.id}><button onClick={() => onOpen(r.room)}>
              <strong>{r.name}</strong><span>{r.before_score} → {r.after_score}</span>
              <em>{new Date(r.created_at).toLocaleDateString()}</em>
            </button></li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function Privacy({ session, onBack }: { session: Session | null; onBack: () => void }) {
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(false);
  const del = async () => {
    if (!supabase || !session) return;
    const { error } = await supabase.from('rooms').delete().eq('user_id', session.user.id);
    if (!error) { await supabase.auth.signOut(); try { localStorage.removeItem(LS_ROOM); } catch { /* ignore */ } }
    setMsg(error ? error.message : 'All your saved rooms have been deleted and you are signed out.');
    setConfirm(false);
  };
  return (
    <main className="results">
      <button className="link backlink" onClick={onBack}>← Back</button>
      <section className="card">
        <h2>Privacy</h2>
        <ul className="plain">
          <li>You can use PoshFlow without an account. Room details stay in your browser.</li>
          <li>Backdrop photos are sent once to our AI provider for the check and are <b>never stored</b>.</li>
          <li>If you sign in and save, we store your room details, layouts and backdrop critique (text only) so you can come back to them.</li>
          <li>Your location is only used in your browser to work out your hemisphere. It is not saved.</li>
        </ul>
        {supabase && session && <>
          {!confirm
            ? <button className="btn ghost" onClick={() => setConfirm(true)}>Delete my data</button>
            : <div className="confirm"><p>This permanently deletes every room you've saved. Continue?</p>
                <button className="btn danger" onClick={del}>Yes, delete everything</button>
                <button className="btn ghost" onClick={() => setConfirm(false)}>Cancel</button></div>}
          <button className="link" onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </>}
        {msg && <p className="hint">{msg}</p>}
      </section>
    </main>
  );
}
