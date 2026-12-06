// Counts are always non-negative integers. Every gate acts on one arriving
// group, not on an accumulated battlefield total.
export const MAX_GROUP = 2_000_000;
const op = (kind, value, label) => Object.freeze({ kind, value, label });
export const mul = (value, expression = String(value)) => op('multiply', value, '×' + expression);
export const add = value => op('add', value, '+' + value);
export const sub = value => op('subtract', value, '−' + value);
export const div = value => op('divide', value, '÷' + value);
export const power = value => op('power', value, value === 2 ? 'n²' : 'n³');
export const root = op('root', 2, '√n');
export const log = base => op('log', base, base === 2 ? 'log₂ n' : 'log₁₀ n');
export const factorial = op('factorial', 0, 'n!');
export const PASS = op('pass', 1, '×1');

export const gateLabel = (operation, intact = true) => intact ? (operation?.label || '×1') : '×1';

export function applyOperation(operation, count, cap = MAX_GROUP) {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  // With no group present, no gate can create energy. This also avoids log(0).
  if (!n) return { value: 0, capped: false, rounded: false, zeroed: false };
  const v = operation?.value;
  let result = n, rounded = false;
  switch (operation?.kind) {
    case 'multiply': result = n * v; break;
    case 'add': result = n + v; break;
    case 'subtract': result = n - v; break;
    case 'divide': result = n / v; rounded = n % v !== 0; break;
    case 'root': result = Math.sqrt(n); rounded = !Number.isInteger(result); break;
    case 'log': {
      // An integer loop gives exact floors even for exact powers of 10 or 2.
      // This avoids floating-point errors at mathematical boundaries.
      let exp = 0, remaining = n;
      while (remaining >= v) { remaining = Math.floor(remaining / v); exp++; }
      result = exp; rounded = v ** exp !== n;
      break;
    }
    case 'power':
      result = 1;
      for (let i = 0; i < v; i++) {
        result *= n;
        if (result > cap) break;
      }
      break;
    case 'factorial':
      result = 1;
      for (let i = 2; i <= n; i++) {
        result *= i;
        if (result > cap) break;
      }
      break;
  }
  return { value: Math.min(cap, Math.max(0, Math.floor(result))), capped: result > cap, rounded, zeroed: result < 0 };
}

export function forecast(first, shared, input, intact = [true, true]) {
  const a = applyOperation(intact[0] ? first : PASS, input);
  const b = applyOperation(intact[1] ? shared : PASS, a.value);
  return { input, first: a.value, output: b.value, capped: a.capped || b.capped, rounded: a.rounded || b.rounded, zeroed: a.zeroed || b.zeroed };
}

export function patternAt(world, seconds) {
  const turn = Math.floor((Math.max(0, seconds) + 1e-8) / world.period);
  return world.patterns[turn % world.patterns.length];
}
