import symbols from './ic-symbols.json' with {type: 'json'};

const allowed = new Set(symbols.map(symbol => symbol.toUpperCase()));

export function trackedIC(symbol) {
  return typeof symbol === 'string' && allowed.has(symbol.toUpperCase().split(/[.#+_-]/, 1)[0]);
}
