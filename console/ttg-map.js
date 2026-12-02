/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The tool-to-gate mapping chart: tools on the left, gates on the right, a line from each tool to its gate,
// and a bracket for each endless-spool group. The geometry is Mainsail Happy Hare Edition's (MmuTtgMap.vue).

const START_X = 10, START_Y = 8, ROW = 16, GROUP_SPACING = 12, MAP_SPACE = 80, LEADER = 10;
const GATE_X = START_X+LEADER+MAP_SPACE+LEADER+40, GROUP_X = GATE_X+14;
const TOOL_BADGE = {x: START_X-6, width: 22}, GATE_BADGE = {x: GATE_X-16, width: 24}, BADGE_HEIGHT = 13;
const REGULAR = '#808080', SELECTED = '#2ca9bc', EDITED = '#e0a030';

// Endless-spool groups of more than one gate: [[group id, gates in order]], by group id
export function spoolGroups(groups) {
  const byGroup = new Map();
  (groups || []).forEach((group, gate) => byGroup.set(group, [...(byGroup.get(group) || []), gate]));
  return [...byGroup].filter(([, gates]) => gates.length > 1).sort(([a], [b]) => a-b);
}

// {viewBox, markup}: the chart's contents for an <svg>. `tool` and `gate` are the printer's selected ones (-1 for
// none). While the map is `editing` the highlight is on the panel's own `selection` instead: {tool}, {gate} for
// every tool mapped to it, or {tools, gate} for some of them. `interactive` marks the badges as ones that can be dragged
export function ttgMapChart({numGates, ttgMap = [], groups = [], tool = -1, gate = -1, editing = false, selection = null, interactive = false}) {
  const drawn = spoolGroups(groups), highlight = editing ? EDITED : SELECTED;
  const count = Array.from({length: numGates}, (_, i) => i);
  const lit = !editing ? [tool] : selection?.tools || (selection?.tool !== undefined ? [selection.tool]
    : selection?.gate !== undefined ? count.filter(i => ttgMap[i] === selection.gate) : []);
  const litGate = !editing ? gate : selection?.gate ?? ttgMap[selection?.tool] ?? -1;
  const currentGroup = litGate >= 0 ? groups[litGate] : lit[0] >= 0 && ttgMap[lit[0]] >= 0 ? groups[ttgMap[lit[0]]] : -1;
  const y = row => START_Y+row*ROW+4;
  const badge = (kind, index, {x, width}, text, selected) =>
    `<g data-part="ttg-${kind}" data-${kind}="${index}" class="ttg-badge${selected ? ' lit' : ''}${interactive ? ' interactive' : ''}">`
    +`<rect x="${x}" y="${y(index)-BADGE_HEIGHT/2}" width="${width}" height="${BADGE_HEIGHT}" rx="3"${selected ? ` stroke="${highlight}"` : ''}/>`
    +`<text x="${x+width/2}" y="${y(index)+3.5}" text-anchor="middle" font-size="10" fill="${selected ? highlight : 'currentColor'}"${selected ? ' font-weight="bold"' : ''}>${text}</text></g>`;
  const line = from => {
    const selected = lit.includes(from), to = ttgMap[from] ?? -1;
    if (to < 0) return '';
    const x = START_X+28, near = x+LEADER, far = near+MAP_SPACE;
    return `<path data-tool="${from}" d="M ${x} ${y(from)} L ${near} ${y(from)} L ${far-LEADER} ${y(to)} L ${far} ${y(to)}" fill="none" stroke="${selected ? highlight : REGULAR}" stroke-width="${selected ? 4 : 2}" marker-start="url(#ttg-square${selected ? '-selected' : ''})" marker-end="url(#ttg-arrow${selected ? '-selected' : ''})"/>`;
  };
  // The highlighted tools are drawn last, so their lines lie over the others
  const tools = [...count.filter(i => !lit.includes(i)), ...count.filter(i => lit.includes(i))];
  const rows = tools.map(i => badge('tool', i, TOOL_BADGE, `T${i}`, lit.includes(i))+badge('gate', i, GATE_BADGE, `#${i}`, i === litGate)+line(i)).join('');
  const brackets = drawn.map(([group, gates], column) => {
    const x = GROUP_X+column*GROUP_SPACING, color = group === currentGroup ? highlight : REGULAR;
    const ticks = gates.map((member, i) => `M ${x+5} ${y(member)} L ${x} ${y(member)}`
      +(i ? ` M ${x+5} ${y(gates[i-1])} L ${x+5} ${y(member)}` : '')).join(' ');
    return `<g data-group="${group}"><path d="${ticks}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`
      +`<text x="${x}" y="${START_Y+numGates*ROW+2}" font-size="8" fill="${color}"${group === currentGroup ? ' font-weight="bold"' : ''}>${String.fromCharCode(65+group)}</text></g>`;
  }).join('');
  const marker = (id, color, refX, shape) =>
    `<marker id="${id}" markerWidth="7" markerHeight="7" refX="${refX}" refY="3.5" orient="auto" markerUnits="userSpaceOnUse" fill="${color}">${shape}</marker>`;
  const defs = [[REGULAR, ''], [highlight, '-selected']].map(([color, suffix]) =>
    marker(`ttg-square${suffix}`, color, 7, '<rect width="7" height="7"/>')
    +marker(`ttg-arrow${suffix}`, color, 0, '<polygon points="0 0, 7 3.5, 0 7"/>')).join('');
  return {viewBox: `0 0 ${GROUP_X+drawn.length*GROUP_SPACING} ${START_Y+numGates*ROW+6}`, markup: `<defs>${defs}</defs>${rows}${brackets}`};
}

// The map as it would be with the pending edits, {tool: gate}, made: they lie over the live map, so that a change
// made elsewhere meanwhile is kept
export const mappedWith = (ttgMap, edits) => (ttgMap || []).map((gate, tool) => edits?.[tool] ?? gate);

// What makes the pending edits: one command for each tool whose gate is not the one it has
export const ttgEditCommands = (ttgMap, edits) => Object.entries(edits || {}).map(([tool, gate]) => [Number(tool), gate])
  .filter(([tool, gate]) => ttgMap?.[tool] !== gate).sort(([a], [b]) => a-b)
  .map(([tool, gate]) => `MMU_TTG_MAP TOOL=${tool} GATE=${gate} QUIET=1`);

// What dropping one badge on another changes in `ttgMap`, as {edits, selection}, or null for nothing. The arrows
// of what is dragged go with it: a gate's to the gate it is dropped on, a tool's to the tool it is dropped on, which
// gives up its own in return as every tool has a gate. Across the chart a tool is mapped to a gate
export function ttgDrop(source, target, ttgMap = []) {
  if (!source || !target) return null;
  const changed = (edits, selection) => Object.entries(edits).some(([tool, gate]) => ttgMap[tool] !== gate) ? {edits, selection} : null;
  if (source.gate !== undefined && target.gate !== undefined) {
    const tools = ttgMap.flatMap((gate, tool) => gate === source.gate ? [tool] : []);
    return changed(Object.fromEntries(tools.map(tool => [tool, target.gate])), {tools, gate: target.gate});
  }
  if (source.tool !== undefined && target.tool !== undefined)
    return changed({[target.tool]: ttgMap[source.tool], [source.tool]: ttgMap[target.tool]}, {tool: target.tool});
  const tool = source.tool ?? target.tool;
  return changed({[tool]: source.gate ?? target.gate}, {tool});
}

// The label beside a gate for the tools mapped to it: the lowest, with a + where others share the gate
export function gateToolLabel(ttgMap, gate) {
  const tools=(ttgMap || []).flatMap((mapped,tool)=>mapped === gate ? [tool] : []);
  return tools.length ? `T${tools[0]}${tools.length > 1 ? '+' : ''}` : '';
}
