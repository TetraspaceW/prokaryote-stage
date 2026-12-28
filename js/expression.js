// Parse once into closures. No property access, arbitrary calls or dynamic JS.
const ops = {
  '+': [1, (a,b) => a+b], '-': [1, (a,b) => a-b],
  '*': [2, (a,b) => a*b], '/': [2, (a,b) => a/b],
  '^': [4, (a,b) => a**b],
};
const functions = { exp: Math.exp, sqrt: Math.sqrt, log: Math.log, log10: Math.log10, min: Math.min, max: Math.max, tanh: Math.tanh };
export const isBuiltin = name => Object.hasOwn(functions, name);

// Only fold literal arithmetic and readers explicitly marked constant.
// Never evaluate arbitrary readers early or cache trial concentrations.
const constant = value => Object.assign(() => value, { constant: value });
function unary(fn, a) {
  return a.constant === undefined ? v => fn(a(v)) : constant(fn(a.constant));
}
function binary(fn, a, b) {
  const x = a.constant, y = b.constant;
  if (x !== undefined) return y !== undefined ? constant(fn(x, y)) : v => fn(x, b(v));
  return y !== undefined ? v => fn(a(v), y) : v => fn(a(v), b(v));
}

export function expression(source, variables, indices = null, helpers = {}) {
  if (typeof source !== 'string' || source.length > 1024) throw Error('Expected a short geology expression');
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|\S/g) || [];
  const inputs = new Set();
  let pos = 0;
  function fail() { throw Error('Invalid geology expression at token ' + pos + ': ' + source); }
  function expect(symbol) { if (tokens[pos++] !== symbol) fail(); }
  function parse(min = 0) {
    const token = tokens[pos++];
    let left;
    if (token === '(') { left = parse(); expect(')'); }
    else if (token === '-') { left = unary(v => -v, parse(3)); }
    else if (Number.isFinite(Number(token))) { left = constant(Number(token)); }
    else if (Array.isArray(variables) && variables.includes(token)) {
      inputs.add(token);
      const key = indices ? indices[token] : token;
      left = v => v[key];
    }
    else if (isBuiltin(token) || Object.hasOwn(helpers, token)) {
      const fn = Object.hasOwn(helpers, token) ? helpers[token] : functions[token];
      expect('(');
      const a = parse();
      if (fn.length === 2) { expect(','); const b = parse(); left = binary(fn, a, b); }
      else left = unary(fn, a);
      expect(')');
    } else if (typeof variables === 'function') {
      left = variables(token);
      if (typeof left !== 'function') fail();
    } else fail();
    while (Object.hasOwn(ops, tokens[pos])) {
      const op = tokens[pos], [priority, fn] = ops[op];
      if (priority < min) break;
      pos++;
      const a = left, b = parse(priority + (op === '^' ? 0 : 1));
      left = binary(fn, a, b);
      // Structural zero on every finite evaluation, even if another
      // operand is a live reader. Never short-circuit the actual rate.
      const az = a.zero || a.constant === 0, bz = b.zero || b.constant === 0;
      if (op === '*' && (az || bz) || op === '/' && az || (op === '+' || op === '-') && az && bz)
        left.zero = true;
    }
    return left;
  }
  const evaluate = parse();
  if (pos !== tokens.length) fail();
  const checked = v => {
    const result = evaluate(v);
    if (!Number.isFinite(result)) throw Error('Non-finite geology expression: ' + source);
    return result;
  };
  checked.inputs = [...inputs];
  checked.zero = evaluate.constant === 0 || !!evaluate.zero;
  return checked;
}
