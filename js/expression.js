// Parse once into closures. No property access, arbitrary calls or dynamic JS.
const ops = {
  '+': [1, (a,b) => a+b], '-': [1, (a,b) => a-b],
  '*': [2, (a,b) => a*b], '/': [2, (a,b) => a/b],
  '^': [4, (a,b) => a**b],
};
const functions = { exp: Math.exp, sqrt: Math.sqrt, log: Math.log, min: Math.min, max: Math.max, tanh: Math.tanh };
export const isBuiltin = name => Object.hasOwn(functions, name);

export function expression(source, variables, indices = null, helpers = {}) {
  if (typeof source !== 'string' || source.length > 1024) throw Error('Expected a short geology expression');
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|\S/g) || [];
  let pos = 0;
  function fail() { throw Error('Invalid geology expression at token ' + pos + ': ' + source); }
  function expect(symbol) { if (tokens[pos++] !== symbol) fail(); }
  function parse(min = 0) {
    const token = tokens[pos++];
    let left;
    if (token === '(') { left = parse(); expect(')'); }
    else if (token === '-') { const arg = parse(3); left = v => -arg(v); }
    else if (Number.isFinite(Number(token))) { const n = Number(token); left = () => n; }
    else if (Array.isArray(variables) && variables.includes(token)) {
      const key = indices ? indices[token] : token;
      left = v => v[key];
    }
    else if (isBuiltin(token) || Object.hasOwn(helpers, token)) {
      const fn = Object.hasOwn(helpers, token) ? helpers[token] : functions[token];
      expect('(');
      const a = parse();
      if (fn.length === 2) { expect(','); const b = parse(); left = v => fn(a(v), b(v)); }
      else left = v => fn(a(v));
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
      left = v => fn(a(v), b(v));
    }
    return left;
  }
  const evaluate = parse();
  if (pos !== tokens.length) fail();
  return v => {
    const result = evaluate(v);
    if (!Number.isFinite(result)) throw Error('Non-finite geology expression: ' + source);
    return result;
  };
}
