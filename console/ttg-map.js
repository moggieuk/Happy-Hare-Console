/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The tool-to-gate mapping chart: tools on the left, gates on the right, a line from each tool to its gate,
// and a bracket for each endless-spool group. The geometry is Mainsail Happy Hare Edition's (MmuTtgMap.vue).

const START_X = 10, START_Y = 8, ROW = 18, GROUP_SPACING = 12, MAP_SPACE = 80, LEADER = 10;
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
// none): the gate is highlighted, and the tool with its arrow where it is mapped to that gate. While the map is `editing` the highlight is on the panel's own `selection` instead: {tool}, {gate} for
// every tool mapped to it, or {tools, gate} for some of them. `interactive` marks the gates as ones that can be
// dragged and the tools as ones that can be picked
export function ttgMapChart({numGates, ttgMap = [], groups = [], tool = -1, gate = -1, editing = false, selection = null, interactive = false}) {
  const drawn = spoolGroups(groups), highlight = editing ? EDITED : SELECTED;
  const count = Array.from({length: numGates}, (_, i) => i);
  const lit = !editing ? (tool >= 0 && ttgMap[tool] === gate ? [tool] : []) : selection?.tools || (selection?.tool !== undefined ? [selection.tool]
    : selection?.gate !== undefined ? count.filter(i => ttgMap[i] === selection.gate) : []);
  const litGate = !editing ? gate : selection?.gate ?? ttgMap[selection?.tool] ?? -1;
  const currentGroup = litGate >= 0 ? groups[litGate] : lit[0] >= 0 && ttgMap[lit[0]] >= 0 ? groups[ttgMap[lit[0]]] : -1;
  const y = row => START_Y+row*ROW+4;
  const badge = (kind, index, {x, width}, text, selected) =>
    `<g data-part="ttg-${kind}" data-${kind}="${index}" class="ttg-badge${selected ? ' lit' : ''}${interactive ? kind === 'gate' ? ' draggable' : ' pickable' : ''}">`
    +`<rect x="${x}" y="${y(index)-BADGE_HEIGHT/2}" width="${width}" height="${BADGE_HEIGHT}" rx="3"${selected ? ` stroke="${highlight}"` : ''}/>`
    +`<text x="${x+width/2}" y="${y(index)+3.5}" text-anchor="middle" font-size="10" fill="${selected ? highlight : 'currentColor'}"${selected ? ' font-weight="bold"' : ''}>${text}</text></g>`;
  const line = from => {
    const selected = lit.includes(from), to = ttgMap[from] ?? -1;
    if (to < 0) return '';
    const x = START_X+28, near = x+LEADER, far = near+MAP_SPACE, d = `M ${x} ${y(from)} L ${near} ${y(from)} L ${far-LEADER} ${y(to)} L ${far} ${y(to)}`;
    return `<path data-tool="${from}" d="${d}" fill="none" stroke="${selected ? highlight : REGULAR}" stroke-width="${selected ? 4 : 2}" marker-start="url(#ttg-square${selected ? '-selected' : ''})" marker-end="url(#ttg-arrow${selected ? '-selected' : ''})"/>`
      +`<path data-part="ttg-pick" data-tool="${from}" d="${d}" fill="none" stroke="transparent" stroke-width="10" pointer-events="stroke"/>`;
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

// What makes the pending edits: the whole map in one command, if any tool's gate is not the one it has
export function ttgEditCommands(ttgMap, edits) {
  const map = mappedWith(ttgMap, edits);
  return map.some((gate, tool) => gate !== ttgMap[tool]) ? [`MMU_TTG_MAP MAP=${map.join(',')} QUIET=1`] : [];
}

// The tools whose arrows go with a dragged gate: those picked that end on it, or every one that does where none
// of them is picked
export function movedTools(gate, ttgMap, selection) {
  const on = ttgMap.flatMap((mapped, tool) => mapped === gate ? [tool] : []);
  const picked = (selection?.tools || (selection?.tool !== undefined ? [selection.tool] : [])).filter(tool => on.includes(tool));
  return picked.length ? picked : on;
}

// What dropping those tools' arrows on a gate changes in `ttgMap`, as {edits, selection}, or null for nothing
export function ttgDrop(tools, gate, ttgMap) {
  if (gate === undefined || !tools.some(tool => ttgMap[tool] !== gate)) return null;
  return {edits: Object.fromEntries(tools.map(tool => [tool, gate])), selection: {tools, gate}};
}

// The label beside a gate for the tools mapped to it: the lowest, with a + where others share the gate
export function gateToolLabel(ttgMap, gate) {
  const tools=(ttgMap || []).flatMap((mapped,tool)=>mapped === gate ? [tool] : []);
  return tools.length ? `T${tools[0]}${tools.length > 1 ? '+' : ''}` : '';
}
