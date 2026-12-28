// Parse once into a function. No property access, arbitrary calls or dynamic JS
// from the source: the parser accepts only numbers, declared names, the
// built-in functions below and arithmetic. The rate laws run millions of times
// in each history, so the parsed tree is emitted as one JavaScript function.
// Its text contains only numeric literals, operators, parentheses and
// references to values the parser itself resolved (readers and helpers),
// never a token copied from the source.
const ops = {
  '+': [1, (a,b) => a+b], '-': [1, (a,b) => a-b],
  '*': [2, (a,b) => a*b], '/': [2, (a,b) => a/b],
  '^': [4, (a,b) => a**b],
};
const infix = { '+': '+', '-': '-', '*': '*', '/': '/', '^': '**' };
const functions = { exp: Math.exp, sqrt: Math.sqrt, log: Math.log, log10: Math.log10, min: Math.min, max: Math.max, tanh: Math.tanh };
export const isBuiltin = name => Object.hasOwn(functions, name);

// Only fold literal arithmetic and readers explicitly marked constant.
// Never evaluate arbitrary readers early or cache trial concentrations.
// A node is either { constant } or { code }, an expression of v.
const constant = value => ({ constant: value });
// Every finite double prints as a literal that reads back as the same
// double. Parenthesise signs so that no operator can merge with them.
function literal(x) {
  if (Object.is(x, -0)) return '(-0)';
  if (Number.isNaN(x)) return '(0/0)';
  if (x === Infinity) return '(1/0)';
  if (x === -Infinity) return '(-1/0)';
  return x < 0 ? '(' + String(x) + ')' : String(x);
}
const code = node => node.constant === undefined ? node.code : literal(node.constant);
function unary(fn, a, emit) {
  return a.constant === undefined ? { code: emit(a.code) } : constant(fn(a.constant));
}
function binary(fn, a, b, emit) {
  if (a.constant !== undefined && b.constant !== undefined) return constant(fn(a.constant, b.constant));
  return { code: emit(code(a), code(b)) };
}

export function expression(source, variables, indices = null, helpers = {}) {
  if (typeof source !== 'string' || source.length > 1024) throw Error('Expected a short geology expression');
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|\S/g) || [];
  // Functions and readers that the emitted code calls, by position.
  const bound = [];
  const call = fn => {
    let k = bound.indexOf(fn);
    if (k < 0) k = bound.push(fn) - 1;
    return 'f' + k;
  };
  const inputs = new Set();
  let pos = 0;
  function fail() { throw Error('Invalid geology expression at token ' + pos + ': ' + source); }
  function expect(symbol) { if (tokens[pos++] !== symbol) fail(); }
  function reader(fn) {
    if (typeof fn !== 'function') fail();
    if (fn.constant !== undefined) return constant(fn.constant);
    // A reader of a single concentration can index the argument directly.
    const node = Number.isSafeInteger(fn.index) && fn.index >= 0 ? { code: 'v[' + fn.index + ']' } : { code: call(fn) + '(v)' };
    if (fn.zero) node.zero = true;
    return node;
  }
  function parse(min = 0) {
    const token = tokens[pos++];
    let left;
    if (token === '(') { left = parse(); expect(')'); }
    else if (token === '-') { left = unary(v => -v, parse(3), a => '(-' + a + ')'); }
    else if (Number.isFinite(Number(token))) { left = constant(Number(token)); }
    else if (Array.isArray(variables) && variables.includes(token)) {
      inputs.add(token);
      const key = indices ? indices[token] : token;
      left = Number.isSafeInteger(key) && key >= 0 ? { code: 'v[' + key + ']' }
        : /^[a-zA-Z_]\w*$/.test(key) ? { code: 'v.' + key } : reader(v => v[key]);
    }
    else if (isBuiltin(token) || Object.hasOwn(helpers, token)) {
      const fn = Object.hasOwn(helpers, token) ? helpers[token] : functions[token], name = call(fn);
      expect('(');
      const a = parse();
      if (fn.length === 2) { expect(','); const b = parse(); left = binary(fn, a, b, (x, y) => name + '(' + x + ',' + y + ')'); }
      else left = unary(fn, a, x => name + '(' + x + ')');
      expect(')');
    } else if (typeof variables === 'function') {
      left = reader(variables(token));
    } else fail();
    while (Object.hasOwn(ops, tokens[pos])) {
      const op = tokens[pos], [priority, fn] = ops[op];
      if (priority < min) break;
      pos++;
      const a = left, b = parse(priority + (op === '^' ? 0 : 1)), symbol = infix[op];
      left = binary(fn, a, b, (x, y) => '(' + x + symbol + y + ')');
      // Structural zero on every finite evaluation, even if another
      // operand is a live reader. Never short-circuit the actual rate.
      const az = a.zero || a.constant === 0, bz = b.zero || b.constant === 0;
      if (op === '*' && (az || bz) || op === '/' && az || (op === '+' || op === '-') && az && bz)
        left.zero = true;
    }
    return left;
  }
  const tree = parse();
  if (pos !== tokens.length) fail();
  const message = 'Non-finite geology expression: ' + source;
  // Bind each function to a local so it is called without a receiver.
  const locals = bound.map((_, k) => `const f${k} = f[${k}];`).join('\n');
  // eslint-disable-next-line no-new-func
  const checked = new Function('f', 'message', `${locals}
return v => {
  const result = ${code(tree)};
  if (!Number.isFinite(result)) throw Error(message);
  return result;
};`)(bound, message);
  checked.inputs = [...inputs];
  checked.zero = tree.constant === 0 || !!tree.zero;
  return checked;
}
