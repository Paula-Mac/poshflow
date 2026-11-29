import { optimise, scoreCurrent, SAMPLE_ROOM, Room } from '../src/lib/scoring';
const show = (label: string, r: Room) => {
  const t0 = Date.now();
  const cur = scoreCurrent(r);
  const best = optimise(r);
  console.log(`\n== ${label} (${Date.now()-t0}ms) current=${cur.total}`, cur.rules.map(x=>`${x.key}:${x.points}`).join(' '));
  for (const b of best) console.log(`  best ${b.total} @ (${b.placement.cx},${b.placement.cy}) ang ${b.placement.angle}`, b.rules.map(x=>`${x.key}:${x.points}`).join(' '), 'items', b.placedItems.map(i=>`${i.type}@${i.cx},${i.cy}`).join(';'), 'unplaced', b.unplaced.length);
};
show('sample', SAMPLE_ROOM);
show('north hemi', { ...SAMPLE_ROOM, hemisphere: 'northern' });
show('big 4x5 two windows', { ...SAMPLE_ROOM, width: 400, length: 500, windows: [{wall:'N',pos:'middle',width:150},{wall:'E',pos:'end',width:100}], door:{wall:'W',pos:'end',width:80}, items:[{type:'bookcase',w:80,d:30},{type:'cabinet',w:50,d:60},{type:'armchair',w:80,d:80}], currentWall:'E' });
show('tiny 2.4x2.4', { ...SAMPLE_ROOM, width: 240, length: 240, currentWall:'E' });
show('6x6 big', { ...SAMPLE_ROOM, width: 600, length: 600 });
