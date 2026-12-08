/*
 * Happy Hare Console
 * Tool mapping chart
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The tool-to-gate mapping chart: tools on the left, gates on the right, a line from each tool to its
 *       gate, and a bracket for each endless-spool group
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The geometry is Mainsail Happy Hare Edition's (MmuTtgMap.vue).
import { GATE_EMPTY } from './constants.ts'
import { t } from './i18n.ts'
import { escape } from './util.ts'

const START_X = 8,
  START_Y = 8,
  ROW = 18,
  GROUP_SPACING = 11,
  MAP_SPACE = 48,
  LEADER = 10
// How far a line's square stands off the tool's badge, and its arrowhead off the gate's
const BADGE_GAP = 6
const GATE_X = START_X + LEADER + MAP_SPACE + LEADER + 34 + 2 * BADGE_GAP,
  GROUP_X = GATE_X + 15
// Room is kept for a bracket for every pair of gates, and no fewer than this many, so that a new group resizes nothing
const FEWEST_GROUPS = 6
const BADGE_WIDTH = 26,
  BADGE_HEIGHT = 13
const TOOL_BADGE = { x: START_X - 8, width: BADGE_WIDTH },
  GATE_BADGE = { x: GATE_X - 16, width: BADGE_WIDTH }
const REGULAR = '#808080',
  SELECTED = '#2ca9bc',
  EDITED = '#e0a030'
const ORDER_FADE = [1, 0.55]

// What is picked while the map is edited: a tool, a gate (every tool mapped to it), or some of a gate's tools
interface Selection {
  tool?: number
  tools?: number[]
  gate?: number
}
type Edits = Record<number, number> | null | undefined

// Endless-spool groups of more than one gate: [[group id, gates in order]], by group id. A group that is not a whole
// number is not one: the ids go into the chart's markup
export function spoolGroups(groups: number[] | null | undefined) {
  const byGroup = new Map<number, number[]>()
  ;(groups || []).forEach((group, gate) => {
    if (Number.isInteger(group)) byGroup.set(group, [...(byGroup.get(group) || []), gate])
  })
  return [...byGroup].filter(([, gates]) => gates.length > 1).sort(([a], [b]) => a - b)
}

// The other gates of `gate`'s group in the order Happy Hare takes them when it runs out: ascending, round past the
// last gate, leaving out the empty ones (get_next_endless_spool_gate in Happy Hare)
export function spoolOrder(
  groups: number[],
  gate: number,
  gateStatus: (number | undefined)[] | null | undefined,
  numGates: number,
) {
  return Array.from({ length: Math.max(0, numGates - 1) }, (_, i) => (gate + i + 1) % numGates).filter(
    (check) => groups[check] === groups[gate] && gateStatus?.[check] !== GATE_EMPTY,
  )
}

// The gate a group is in use on, where its order starts: the printer's gate if it is one of them, else the lowest
// that a tool is mapped to, else the lowest
export const groupStart = (gates: number[], gate: number, ttgMap: number[]) =>
  gates.includes(gate) ? gate : (gates.find((member) => ttgMap.includes(member)) ?? gates[0])

// {viewBox, markup}: the chart's contents for an <svg>. `tool` and `gate` are the printer's selected ones (-1 for
// none): the gate is highlighted, and the tool with its arrow where it is mapped to that gate. While the map is `editing` the highlight is on the panel's own `selection` instead: {tool}, {gate} for
// every tool mapped to it, or {tools, gate} for some of them. `interactive` marks the gates as ones that can be
// dragged and the tools as ones that can be picked; with `groupsEditable` each gate has a handle for its group while editing
export function ttgMapChart({
  numGates,
  ttgMap = [],
  groups = [],
  gateStatus = [],
  tool = -1,
  gate = -1,
  editing = false,
  selection = null,
  interactive = false,
  groupsEditable = false,
}: {
  numGates: number
  ttgMap?: number[]
  groups?: number[]
  gateStatus?: (number | undefined)[]
  tool?: number
  gate?: number
  editing?: boolean
  selection?: Selection | null
  interactive?: boolean
  groupsEditable?: boolean
}) {
  const drawn = spoolGroups(groups),
    highlight = editing ? EDITED : SELECTED
  const count = Array.from({ length: numGates }, (_, i) => i)
  const lit = !editing
    ? tool >= 0 && ttgMap[tool] === gate
      ? [tool]
      : []
    : selection?.tools ||
      (selection?.tool !== undefined
        ? [selection.tool]
        : selection?.gate !== undefined
          ? count.filter((i) => ttgMap[i] === selection.gate)
          : [])
  const litGate = !editing ? gate : (selection?.gate ?? ttgMap[selection?.tool ?? -1] ?? -1)
  const currentGroup = litGate >= 0 ? groups[litGate] : lit[0] >= 0 && ttgMap[lit[0]] >= 0 ? groups[ttgMap[lit[0]]] : -1
  const y = (row: number) => START_Y + row * ROW + 4
  const badge = (
    kind: 'tool' | 'gate',
    index: number,
    { x, width }: { x: number; width: number },
    text: string,
    selected: boolean,
  ) =>
    `<g data-part="ttg-${kind}" data-${kind}="${index}" class="ttg-badge${selected ? ' lit' : ''}${interactive ? (kind === 'gate' ? ' draggable' : ' pickable') : ''}">` +
    `<rect x="${x}" y="${y(index) - BADGE_HEIGHT / 2}" width="${width}" height="${BADGE_HEIGHT}" rx="3"${selected ? ` stroke="${highlight}"` : ''}/>` +
    `<text x="${x + width / 2}" y="${y(index) + 3.5}" text-anchor="middle" font-size="10" fill="${selected ? highlight : 'currentColor'}"${selected ? ' font-weight="bold"' : ''}>${text}</text></g>`
  const line = (from: number) => {
    const selected = lit.includes(from),
      to = ttgMap[from] ?? -1
    if (to < 0) return ''
    // The arrowhead stops short of the gate's badge, as the square stands off the tool's
    const x = START_X + 25 + BADGE_GAP,
      near = x + LEADER,
      far = near + MAP_SPACE - 4,
      d = `M ${x} ${y(from)} L ${near} ${y(from)} L ${far - LEADER} ${y(to)} L ${far} ${y(to)}`
    return (
      `<path data-tool="${from}" d="${d}" fill="none" stroke="${selected ? highlight : REGULAR}" stroke-width="${selected ? 4 : 2}" marker-start="url(#ttg-square${selected ? '-selected' : ''})" marker-end="url(#ttg-arrow${selected ? '-selected' : ''})"/>` +
      `<path data-part="ttg-pick" data-tool="${from}" d="M ${x - 8}${d.slice(d.indexOf(' ', 2))}" fill="none" stroke="transparent" stroke-width="10" pointer-events="stroke"/>`
    )
  }
  // The highlighted tools are drawn last, so their lines lie over the others
  const tools = [...count.filter((i) => !lit.includes(i)), ...count.filter((i) => lit.includes(i))]
  const rows = tools
    .map(
      (i) =>
        badge('tool', i, TOOL_BADGE, `T${i}`, lit.includes(i)) +
        badge('gate', i, GATE_BADGE, `#${i}`, i === litGate) +
        line(i),
    )
    .join('')
  // Each bracket shows the order its gates are taken in: a square on the gate in use, or the one picked while
  // editing, and arrowheads on the others, bright on the first to be taken and dimmed on the rest. Its line is as
  // strong as the strongest gate it leads to from the one in use, and the strongest parts are drawn last
  const brackets = drawn
    .map(([group, gates], column) => {
      const x = GROUP_X + column * GROUP_SPACING,
        current = group === currentGroup,
        color = current ? highlight : REGULAR
      const start = groupStart(gates, editing && gates.includes(litGate) ? litGate : gate, ttgMap),
        order = spoolOrder(groups, start, gateStatus, numGates)
      // The first to be taken is bright and the rest dimmed alike, as is an empty gate, which is passed over
      const strength = (member: number) =>
        member === start
          ? 1
          : ORDER_FADE[Math.min(order.includes(member) ? order.indexOf(member) : Infinity, ORDER_FADE.length - 1)]
      const faded = (opacity: number) => (opacity < 1 ? ` opacity="${opacity}"` : '')
      // In the picked gate's group the way to the next gate is thicker as well
      const thick = (opacity: number) => (current && opacity === 1 ? 3 : 2)
      const spine = gates.slice(1).map((member, i) => {
        const opacity = Math.max(...(gates[i] >= start ? gates.slice(i + 1) : gates.slice(0, i + 1)).map(strength))
        return {
          opacity,
          markup: `<path data-part="ttg-spine" d="M ${x + 5} ${y(gates[i])} L ${x + 5} ${y(member)}" fill="none" stroke="${color}" stroke-width="${thick(opacity)}" stroke-linecap="square"${faded(opacity)}/>`,
        }
      })
      const ticks = gates.map((member) => ({
        opacity: strength(member),
        markup:
          `<path data-part="ttg-tick" data-gate="${member}" d="M ${x + 5} ${y(member)} L ${x + 2} ${y(member)}" fill="none" stroke="${color}" stroke-width="${thick(strength(member))}"` +
          ` marker-end="url(#ttg-tick-${member === start ? 'square' : 'arrow'}${current ? '-selected' : ''})"${faded(strength(member))}/>`,
      }))
      return (
        `<g data-group="${group}">` +
        [...spine, ...ticks]
          .sort((a, b) => a.opacity - b.opacity)
          .map((piece) => piece.markup)
          .join('') +
        `<text x="${x}" y="${START_Y + numGates * ROW + 2}" font-size="8" fill="${color}"${current ? ' font-weight="bold"' : ''}>${group}</text></g>`
      )
    })
    .join('')
  // The handles stand clear of the gates, past the last bracket there could be
  const width = GROUP_X + Math.max(FEWEST_GROUPS, numGates >> 1) * GROUP_SPACING + 12,
    handleX = width - 6,
    bottom = START_Y + numGates * ROW
  const handles =
    editing && groupsEditable
      ? count
          .map(
            (i) =>
              `<g data-part="ttg-group" data-gate="${i}" class="ttg-handle">` +
              `<rect x="${handleX - 6}" y="${y(i) - 6}" width="12" height="12" fill="transparent"/><rect x="${handleX - 3}" y="${y(i) - 3}" width="6" height="6"/></g>`,
          )
          .join('')
      : ''
  const marker = (id: string, color: string, refX: number, shape: string) =>
    `<marker id="${id}" markerWidth="7" markerHeight="7" refX="${refX}" refY="3.5" orient="auto" markerUnits="userSpaceOnUse" fill="${color}">${shape}</marker>`
  const smallMarker = (id: string, color: string, shape: string) =>
    `<marker id="${id}" markerWidth="5" markerHeight="5" refX="0" refY="2.5" orient="auto" markerUnits="userSpaceOnUse" fill="${color}">${shape}</marker>`
  const defs = [
    [REGULAR, ''],
    [highlight, '-selected'],
  ]
    .map(
      ([color, suffix]) =>
        marker(`ttg-square${suffix}`, color, 7, '<rect width="7" height="7"/>') +
        marker(`ttg-arrow${suffix}`, color, 0, '<polygon points="0 0, 7 3.5, 0 7"/>') +
        smallMarker(`ttg-tick-square${suffix}`, color, '<rect width="5" height="5"/>') +
        smallMarker(`ttg-tick-arrow${suffix}`, color, '<polygon points="0 0, 5 2.5, 0 5"/>'),
    )
    .join('')
  const caption = drawn.length
    ? `<text x="${width}" y="${bottom + 12}" text-anchor="end" font-size="7" fill="${REGULAR}" opacity="0.8">${escape(t('Panels.ToolMapping.Groups'))}</text>`
    : ''
  return {
    viewBox: `0 0 ${width} ${bottom + (drawn.length ? 15 : 6)}`,
    markup: `<defs>${defs}</defs>${rows}${brackets}${caption}${handles}`,
  }
}

// The map as it would be with the pending edits, {tool: gate}, made: they lie over the live map, so that a change
// made elsewhere meanwhile is kept
export const mappedWith = (ttgMap: number[] | null | undefined, edits: Edits) =>
  (ttgMap || []).map((gate, tool) => edits?.[tool] ?? gate)

// What makes the pending edits: the whole map in one command, if any tool's gate is not the one it has
export function ttgEditCommands(ttgMap: number[], edits: Edits) {
  const map = mappedWith(ttgMap, edits)
  return map.some((gate, tool) => gate !== ttgMap[tool]) ? [`MMU_TTG_MAP MAP=${map.join(',')} QUIET=1`] : []
}

// The tools whose arrows go with a dragged gate: those picked that end on it, or every one that does where none
// of them is picked
export function movedTools(gate: number, ttgMap: number[], selection: Selection | null | undefined) {
  const on = ttgMap.flatMap((mapped, tool) => (mapped === gate ? [tool] : []))
  const picked = (selection?.tools || (selection?.tool !== undefined ? [selection.tool] : [])).filter((tool) =>
    on.includes(tool),
  )
  return picked.length ? picked : on
}

// What dropping those tools' arrows on a gate changes in `ttgMap`, as {edits, selection}, or null for nothing
export function ttgDrop(tools: number[], gate: number | undefined, ttgMap: number[]) {
  if (gate === undefined || !tools.some((tool) => ttgMap[tool] !== gate)) return null
  return { edits: Object.fromEntries(tools.map((tool) => [tool, gate])), selection: { tools, gate } }
}

// What dropping a gate's group handle on another gate's changes in `groups`, as {edits}, or null for nothing. The two
// are joined: one on its own joins the other's group whichever was dragged, else the dragged gate moves to the
// other's. Where they are already together the dragged gate leaves for a group of its own, under any unused number
export function groupDrop(gate: number, target: number | undefined, groups: number[]) {
  if (target === undefined || target === gate) return null
  const alone = (member: number) => groups.filter((group) => group === groups[member]).length === 1
  if (groups[target] !== groups[gate])
    return !alone(gate) && alone(target) ? { edits: { [target]: groups[gate] } } : { edits: { [gate]: groups[target] } }
  const used = groups.filter((_, other) => other !== gate)
  return { edits: { [gate]: used.includes(gate) ? groups.findIndex((_, free) => !used.includes(free)) : gate } }
}

// What makes pending group edits: the whole list in one command, if any gate's group is not the one it has
export function groupEditCommands(groups: number[], edits: Edits) {
  const list = mappedWith(groups, edits)
  return list.some((group, gate) => group !== groups[gate])
    ? [`MMU_ENDLESS_SPOOL GROUPS=${list.join(',')} QUIET=1`]
    : []
}

// The label beside a gate for the tools mapped to it: the lowest, with a + where others share the gate
export function gateToolLabel(ttgMap: number[] | null | undefined, gate: number) {
  const tools = (ttgMap || []).flatMap((mapped, tool) => (mapped === gate ? [tool] : []))
  return tools.length ? `T${tools[0]}${tools.length > 1 ? '+' : ''}` : ''
}
