// Pure game rules. The renderer is deliberately independent of logical unit counts.
import { WORLDS } from './levels.js?v=5.0.0';
import { applyOperation, forecast, patternAt, PASS } from './operations.js?v=5.0.0';
export { WORLDS };
export const POS = Object.freeze({ top: .065, shared: .515, gate: .645, rope: .725, core: .91, arrival: .465 });
export const LANE_X = Object.freeze([-.66, 0, .66]);
export const SPEED = Object.freeze([.69, .33, .61, .34]);

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export class RiftEngine {
  constructor(world = WORLDS[0], mode = 'standard') {
    this.world = world;
    this.mode = mode;
    this.rate = world.rate * (mode === 'cadet' ? 1.24 : 1);
    this.advance = world.pressure * (mode === 'cadet' ? .72 : 1);
    this.mediumFlow = world.flow;
    this.redInitial = Math.round(this.mediumFlow * world.size * (mode === 'cadet' ? .74 : 1));
    this.red = this.redInitial;
    this.blue = 0;
    this.engaged = 0;
    this.marching = [];
    this.front = world.start;
    this.core = 100;
    this.elapsed = 0;
    this.rotation = 0;
    this.status = 'ready';
    this.selected = 2;
    this.emitterX = LANE_X[2];
    const initial = patternAt(world, 0);
    this.lanes = initial.lanes.map((operation, i) => ({
      index: i, operation, initial: world.costs[i], remaining: world.costs[i], waiting: 0,
      locked: world.costs[i] > 0, intact: true, unlocked: world.costs[i] === 0
    }));
    this.shared = { operation: initial.shared, intact: true };
    this.packets = [];
    this.events = [];
    this.serial = 0;
    this.accumulator = 0;
    this.stats = { generated: 0, bonus: 0, delivered: 0, purified: 0, unlocked: 0, destroyed: 0, peak: 0, answered: 0, largest: 0, shifts: 0, capped: 0, routeChanges: 0 };
  }

  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'running'; }
  pause() { if (this.status === 'running') this.status = 'paused'; }
  select(i, origin = undefined) {
    const next = clamp(Math.round(i), 0, 2);
    if (next !== this.selected && this.status === 'running') this.stats.routeChanges++;
    this.selected = next;
    this.emitterX = Number.isFinite(origin) ? clamp(origin, -.90, .90) : LANE_X[this.selected];
  }
  emit(type, value = {}) { this.events.push({ type, ...value, at: this.elapsed }); }
  drainEvents() { return this.events.splice(0); }

  get secondsToShift() { return Math.max(0, (this.rotation + 1) * this.world.period - this.elapsed); }
  get nextPattern() { return this.world.patterns[(this.rotation + 1) % this.world.patterns.length]; }
  rotateGates() {
    const turn = Math.floor((this.elapsed + 1e-8) / this.world.period);
    if (turn <= this.rotation) return;
    this.rotation = turn;
    const pattern = patternAt(this.world, this.elapsed);
    this.lanes.forEach((lane, i) => { lane.operation = pattern.lanes[i]; });
    this.shared.operation = pattern.shared;
    this.stats.shifts++;
    this.emit('rotation', { turn: this.rotation + 1 });
  }

  // Forecast the selected route under the displayed operations, or at the
  // estimated arrival times for a newly generated open-lane batch.
  preview(index = this.selected, input = this.world.group, timed = false) {
    const lane = this.lanes[index];
    const first = timed ? patternAt(this.world, this.elapsed + SPEED[0] + SPEED[1]).lanes[index] : lane.operation;
    const shared = timed ? patternAt(this.world, this.elapsed + SPEED[0] + SPEED[1] + SPEED[2]).shared : this.shared.operation;
    return { ...forecast(first, shared, input, [lane.intact, this.shared.intact]), firstOp: first, sharedOp: shared };
  }

  queue(lane, phase, count, bonus = false, metadata = {}) {
    if (count <= 0) return;
    const id=++this.serial;
    this.packets.push({ id, lineage: metadata.lineage ?? id, originX: metadata.originX ?? LANE_X[lane], released: Boolean(metadata.released), lane, phase, count, bonus, age: 0, duration: SPEED[phase], previousCount: metadata.count ?? count });
  }

  createSeeds(count = 1, lane = this.selected, bonus = false) {
    const amount = Math.max(0, Math.floor(count));
    if (amount === 0) return;
    this.stats.generated += amount;
    if (bonus) this.stats.bonus += amount;
    this.queue(lane, 0, amount, bonus, { originX: lane === this.selected ? this.emitterX : LANE_X[lane] });
    this.emit('seed', { lane, count: amount, bonus });
  }

  grantRune(count = 8) {
    if (this.status !== 'running' && this.status !== 'paused') return;
    this.stats.answered++;
    for (let left = Math.floor(count); left > 0; left -= this.world.group)
      this.createSeeds(Math.min(left, this.world.group), this.selected, true);
    this.emit('rune', { lane: this.selected, count });
  }

  unlock(lane) {
    if (!lane.locked) return;
    lane.locked = false;
    lane.unlocked = true;
    lane.remaining = 0;
    const count = lane.waiting;
    lane.waiting = 0;
    this.stats.unlocked++;
    this.emit('unlock', { lane: lane.index, count });
    this.queue(lane.index, 1, count, false, { released: true });
  }

  breakGate(laneIndex) {
    if (laneIndex === -1) {
      if (!this.shared.intact) return;
      this.shared.intact = false;
      this.stats.destroyed++;
      this.emit('breach', { lane: -1 });
      return;
    }
    const lane = this.lanes[laneIndex];
    if (!lane.intact) return;
    lane.intact = false;
    this.stats.destroyed++;
    this.emit('breach', { lane: laneIndex });
    if (lane.locked) {
      lane.locked = false;
      this.queue(laneIndex, 1, lane.waiting, false, { released: true });
      lane.waiting = 0;
    }
  }

  completePacket(packet) {
    const lane = this.lanes[packet.lane];
    const count = packet.count;
    switch (packet.phase) {
      case 0:
        if (lane.locked) {
          lane.waiting += count;
          lane.remaining = Math.max(0, lane.remaining - count);
          this.emit('barrier', { lane: packet.lane, remaining: lane.remaining, lineage: packet.lineage, count, packet });
          if (lane.remaining === 0) this.unlock(lane);
        } else {
          this.queue(packet.lane, 1, count, packet.bonus, packet);
        }
        break;
      case 1: {
        const result = applyOperation(lane.intact ? lane.operation : PASS, count);
        if (result.capped) this.stats.capped++;
        if (lane.intact) this.emit('operate', { lane: packet.lane, count: result.value, input: count, operation: lane.operation, lineage: packet.lineage, packet, ...result });
        this.queue(packet.lane, 2, result.value, packet.bonus, packet);
        break;
      }
      case 2: {
        const result = applyOperation(this.shared.intact ? this.shared.operation : PASS, count);
        if (result.capped) this.stats.capped++;
        if (this.shared.intact) this.emit('operate', { lane: -1, count: result.value, input: count, operation: this.shared.operation, lineage: packet.lineage, packet, ...result });
        this.queue(packet.lane, 3, result.value, packet.bonus, packet);
        break;
      }
      case 3:
        this.blue += count;
        // New recruits physically cross the arena before they join the contact
        // line. This prevents a wave from disappearing at the nexus entrance.
        this.marching.push({ count, arrives: this.elapsed + .26 + Math.max(0, POS.arrival - this.front) * 4.5 });
        this.stats.delivered += count;
        this.stats.largest = Math.max(this.stats.largest, count);
        this.stats.peak = Math.max(this.stats.peak, this.blue);
        this.emit('arrival', { lane: packet.lane, count, lineage: packet.lineage, packet });
        break;
    }
  }

  // Each step uses elapsed simulation time rather than frame count. Logical units
  // cancel opposing energy at the shared front; it is never a per-sprite physics loop.
  step(dt) {
    if (this.status !== 'running' || dt <= 0) return;
    dt = Math.min(dt, .1);
    this.elapsed += dt;
    this.rotateGates();
    this.accumulator += dt * this.rate;
    while (this.accumulator >= this.world.group) {
      this.accumulator -= this.world.group;
      this.createSeeds(this.world.group);
    }

    const moving = this.packets;
    this.packets = [];
    for (const p of moving) {
      p.age += dt;
      if (p.age + 1e-8 >= p.duration) this.completePacket(p);
      else this.packets.push(p);
    }

    const marchingNow=[];
    for(const wave of this.marching){if(wave.arrives<=this.elapsed)this.engaged+=wave.count;else marchingNow.push(wave);}
    this.marching=marchingNow;
    const clashRate = this.mediumFlow * .67 + this.engaged * .039;
    const matched = Math.min(this.engaged, this.red, clashRate * dt);
    this.engaged=Math.max(0,this.engaged-matched);
    this.blue=Math.max(0,this.blue-matched);
    this.red -= matched;
    this.stats.purified += matched;
    if (this.red <= .001) {
      this.red = 0;
      this.status = 'won';
      this.emit('win');
      return;
    }

    const remainingRatio = this.red / this.redInitial;
    const resistance = this.mediumFlow * (.68 + remainingRatio * .40);
    const contactPower=this.engaged+Math.max(0,this.blue-this.engaged)*.24;
    const flow = contactPower / (contactPower + resistance);
    this.front = clamp(this.front + this.advance * (1 - 2.55 * flow) * dt, POS.top + .012, .975);

    if (this.front >= POS.shared) this.breakGate(-1);
    // The same moving front presses across all three branch gates.
    for (let i = 0; i < 3; i++) if (this.front >= POS.gate + Math.abs(i - 1) * .01) this.breakGate(i);
    if (this.front >= POS.core - .018) {
      this.core = Math.max(0, this.core - 29 * dt);
      if (this.core <= 0) {
        this.status = 'lost';
        this.emit('lose');
      }
    }
  }
}

export function grade(engine) {
  if (engine.status !== 'won') return 0;
  return 1 + (engine.shared.intact ? 1 : 0) + (engine.lanes[1].unlocked ? 1 : 0);
}

export function formatNumber(n, compact = true) {
  n = Math.max(0, Math.round(n));
  if (!compact || n < 10000) return n.toLocaleString('zh-HK');
  if (n < 100000000) return `${(n / 10000).toFixed(n < 1000000 ? 1 : 0)}萬`;
  return `${(n / 100000000).toFixed(2)}億`;
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
