import test from 'node:test';
import assert from 'node:assert/strict';
import { RiftEngine, WORLDS, POS, grade } from '../dist/engine.js';
import { applyOperation, forecast, mul, add, sub, div, power, root, log, factorial, MAX_GROUP } from '../dist/operations.js';

function tick(engine, seconds) {
  for (let i = 0; i < Math.ceil(seconds * 20); i++) { engine.step(.05); engine.drainEvents(); }
}
const make = () => { const e = new RiftEngine(); e.rate = 0; e.start(); return e; };

test('all gate operations have exact, bounded, non-negative integer semantics', () => {
  const value = (op,n) => applyOperation(op,n).value;
  assert.equal(value(mul(8,'2³'),3),24);
  assert.equal(value(add(5),3),8);
  assert.equal(value(sub(10),4),0);
  assert.equal(value(div(2),7),3);
  assert.equal(applyOperation(div(2),7).rounded,true);
  assert.equal(value(power(2),15),225);
  assert.equal(value(power(3),4),64);
  assert.equal(value(root,49),7);
  assert.equal(value(root,20),4);
  assert.equal(value(log(2),64),6);
  assert.equal(value(log(2),63),5);
  assert.equal(value(log(10),1000),3);
  assert.equal(value(log(10),999),2);
  assert.equal(value(factorial,6),720);
  assert.equal(value(factorial,9),362880);
  assert.equal(value(factorial,1000000),MAX_GROUP);
  assert.equal(applyOperation(factorial,10).capped,true);
  assert.equal(value(power(3),MAX_GROUP),MAX_GROUP);
  assert.equal(value(add(20),0),0);
  assert.equal(value(factorial,0),0); // empty groups never enter a gate
  assert.equal(value(log(2),0),0);
  assert.deepEqual(forecast(mul(5),power(2),3),{input:3,first:15,output:225,capped:false,rounded:false,zeroed:false});
  assert.equal(forecast(sub(9),add(20),3).output,0);
});

test('gates rotate at the exact game-time boundary without losing the locked queue',()=>{
  const e=make();e.createSeeds(5,0);tick(e,9.95);
  assert.equal(e.rotation,0);assert.equal(e.lanes[0].waiting,5);
  assert.equal(e.lanes[0].operation.label,'×10');
  e.step(.05);
  assert.equal(e.rotation,1);assert.equal(e.lanes[0].operation.label,'×6');
  assert.equal(e.shared.operation.label,'×85');assert.equal(e.lanes[0].remaining,2);
  assert(e.drainEvents().some(event=>event.type==='rotation'&&event.turn===2));
  tick(e,2);e.pause();const remaining=e.secondsToShift;
  tick(e,20);assert.equal(e.secondsToShift,remaining);assert.equal(e.rotation,1);
  e.start();tick(e,8);assert.equal(e.rotation,2);
  assert.equal(e.lanes[0].waiting,5);
});

test('groups use the operation actually displayed at each crossing, including mid-route rotation',()=>{
  const e=new RiftEngine(WORLDS[1]);e.rate=0;e.start();tick(e,3.7);
  e.createSeeds(1,2);tick(e,2.3);
  assert.equal(e.rotation,1);
  // ×2 when crossing the first gate before 5s; ×12 when crossing the shared gate after 5s.
  assert.equal(e.stats.delivered,2*12);
});

test('nonlinear gates act on an entire accumulated queue, not on individual units',()=>{
  const e=new RiftEngine(WORLDS[3]);e.rate=0;e.start();
  e.createSeeds(e.lanes[1].initial,1);tick(e,2.4);
  assert.equal(e.lanes[1].unlocked,true);
  assert.equal(e.stats.delivered,e.lanes[1].initial**2*6);
});

test('normal and bonus sparks use the level group size',()=>{
  const e=new RiftEngine(WORLDS[2]);e.rate=3;e.start();
  tick(e,.9);assert.equal(e.stats.generated,0);tick(e,.15);
  assert.equal(e.stats.generated,3);assert.equal(e.packets[0].count,3);
  e.pause();e.grantRune(8);
  assert.equal(e.stats.bonus,8);
  assert.deepEqual(e.packets.filter(p=>p.bonus).map(p=>p.count),[3,3,2]);
});

test('an open right gate applies both multipliers exactly once', () => {
  const e = make(); e.createSeeds(1, 2); tick(e, 2.3);
  assert.equal(e.stats.delivered, 3 * 99);
});

test('unlock progress persists, the queue is released, and the gate stays open', () => {
  const e = make(); e.createSeeds(6, 0); tick(e, .8);
  assert.equal(e.lanes[0].remaining, 1); assert.equal(e.lanes[0].waiting, 6);
  e.select(2); tick(e, 1.5);
  assert.equal(e.lanes[0].remaining, 1);
  e.createSeeds(1, 0); tick(e, 2.4);
  assert.equal(e.lanes[0].locked, false); assert.equal(e.lanes[0].waiting, 0);
  assert.equal(e.stats.delivered, 7 * 10 * 99);
  e.createSeeds(1, 0); tick(e, 2.4); assert.equal(e.stats.delivered, 8 * 10 * 99);
});

test('centre gate can store and multiply more than a million logical sparks', () => {
  const e = make(); e.createSeeds(50, 1); tick(e, 1);
  assert.equal(e.lanes[1].remaining, 53);
  e.createSeeds(53, 1); tick(e, 2.5);
  assert.equal(e.lanes[1].unlocked, true);
  assert.equal(e.stats.delivered, 103 * 99 * 99);
});

test('destroyed shared gate does not multiply packets, and destroyed branch releases its queue', () => {
  const e = make(); e.breakGate(-1); e.createSeeds(1, 2); tick(e, 2.4);
  assert.equal(e.stats.delivered, 3);
  e.createSeeds(3, 0); tick(e, .8); e.breakGate(0); tick(e, 2);
  assert.equal(e.stats.delivered, 6); assert.equal(e.lanes[0].unlocked, false);
});

test('pausing freezes simulation and rune bonus creates exactly eight seeds', () => {
  const e = make(); e.select(1); e.pause(); e.grantRune(8); tick(e, 1);
  assert.equal(e.elapsed, 0); assert.equal(e.lanes[1].remaining, 103);
  e.start(); tick(e, .8); assert.equal(e.lanes[1].remaining, 95);
  assert.equal(e.stats.bonus, 8);
});

test('unopposed corruption destroys gates and depletes the core', () => {
  const e = make(); tick(e, 120);
  assert.equal(e.status, 'lost'); assert.equal(e.core, 0);
  assert.equal(e.shared.intact, false); assert.equal(e.stats.destroyed, 4);
  assert(e.front >= POS.core - .018);
});

function smart(world, mode = 'standard') {
  const e = new RiftEngine(world, mode); e.start(); e.select(0);
  // A decision every second is human-playable, rather than perfect frame-by-frame
  // optimisation. Anticipate crossing-time operations and maintain a reserve.
  for (let i = 0; i < 20 * 240 && e.status === 'running'; i++) {
    if(i%20===0){
      const best=e.lanes.filter(g=>!g.locked).sort((a,b)=>e.preview(b.index,world.group,true).output-e.preview(a.index,world.group,true).output)[0];
      if(!e.lanes[0].unlocked&&e.front<.37)e.select(0);
      else if(!e.lanes[1].unlocked&&e.front<.315&&(e.blue>e.mediumFlow*2.9||e.lanes[1].remaining<=world.group*2))e.select(1);
      else e.select(best?.index??2);
    }
    e.step(.05); e.drainEvents();
  }
  return e;
}

for (const world of WORLDS) {
  test(`${world.title}: strategic switching can earn a three-star clear`, () => {
    const e = smart(world);
    assert.equal(e.status, 'won', `${e.status} at ${e.elapsed.toFixed(1)}s, remaining ${Math.round(e.red)}, front ${e.front.toFixed(2)}`);
    assert.equal(grade(e), 3);
    assert(e.stats.shifts>=1);
    assert(e.stats.routeChanges>=2);
    assert.equal(grade(smart(world,'cadet')),3);
    console.log(`${world.id}: ${e.elapsed.toFixed(1)}s, ${Math.round(e.stats.delivered).toLocaleString()} sparks`);
  });
  test(`${world.title}: optimal open gate changes during the rotation cycle`,()=>{
    const winners=new Set();
    for(const pattern of world.patterns){
      const outputs=pattern.lanes.map(op=>forecast(op,pattern.shared,world.group).output);
      const max=Math.max(...outputs);
      outputs.forEach((v,i)=>{if(v===max)winners.add(i)});
    }
    assert(winners.size>=2);
    assert.equal(world.questions.length,4);
    assert(world.questions.every(q=>q.correct>=0&&q.correct<q.options.length&&q.zh&&q.instruction));
  });
  test(`${world.title}: blindly camping at the locked centre is not a three-star strategy`,()=>{
    const e=new RiftEngine(world);e.start();e.select(1);tick(e,240);
    assert.notEqual(grade(e),3);
  });
}
