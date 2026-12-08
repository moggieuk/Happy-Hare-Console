/*
 * Happy Hare Console
 * Tool mapping editing
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Editing the tool-to-gate map and the endless-spool groups in their chart
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A click on it begins: on a gate it picks the arrows that end there, on a tool or an arrow that one arrow; dragging a
// gate onto another takes the picked arrows with it. Dragging a gate's group handle onto another's joins the two
// gates, or parts them where they are already together. Edits are held until Return is pressed or nothing has been
// done for a while, then sent together. What an edit means is in ttg-map.ts; this follows the pointer.
import { mappedWith, ttgEditCommands, movedTools, ttgDrop, groupDrop, groupEditCommands } from '../core/ttg-map.ts'
import { swallowClick } from './swallowClick.ts'

const START_PX = 5,
  SETTLE_MS = 4000,
  BADGE = '[data-part="ttg-tool"],[data-part="ttg-gate"]',
  HANDLE = '[data-part="ttg-group"]'
const NS = 'http://www.w3.org/2000/svg'

// `panel` is the card the chart is in: a press anywhere on it begins or keeps up the edit. `ask(apply, keep)` asks
// whether to send the changes or go on editing. `mapOf()` gives the
// printer's map and `groupsOf()` its groups; `editable()` whether they can be changed now; `redraw()` draws the chart
// again from state(); `run(commands)` sends them. `destroy()` lets go of the page
type Edits = Record<number, number>
type Selection = NonNullable<Parameters<typeof movedTools>[2]>
type Timer = ReturnType<typeof setTimeout> | undefined
// What was pressed: a gate's group handle, a tool, or a gate
interface Source {
  group?: number
  tool?: number
  gate?: number
}
interface Parts {
  svg: SVGSVGElement
  panel: HTMLElement
  mapOf(): number[]
  groupsOf(): number[]
  editable(): boolean
  redraw(): void
  run(commands: string[]): void
  ask(apply: () => void, keep: () => void): void
  idleMs?: number
}
interface Pending {
  source: Source | null
  element: Element | null
  x: number
  y: number
}
interface Drag {
  band: SVGPathElement
  from: DOMPoint
  action: { edits: Edits; selection?: Selection } | null
  group?: number
  tools?: number[]
}
export function createTtgEdit({ svg, panel, mapOf, groupsOf, editable, redraw, run, ask, idleMs = 10000 }: Parts) {
  let edits: Edits = {},
    groupEdits: Edits = {},
    history: { edits: Edits; groupEdits: Edits }[] = [],
    selection: Selection | null = null,
    editing = false,
    asking = false,
    untimed = false,
    timer: Timer,
    settle: Timer,
    pending: Pending | null = null,
    drag: Drag | null = null

  const named = (element: HTMLElement | null): Source | null =>
    element?.dataset.part === 'ttg-tool'
      ? { tool: Number(element.dataset.tool) }
      : element
        ? { gate: Number(element.dataset.gate) }
        : null
  const under = (x: number, y: number, selector: string) =>
    document
      .elementsFromPoint(x, y)
      .map((element) => element.closest<HTMLElement>(selector))
      .find((element) => element && svg.contains(element)) || null
  const inChart = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()?.inverse())
  // Once more time has been asked for, the edit lasts until a press outside the panel
  const rest = () => {
    clearTimeout(timer)
    clearTimeout(settle)
    if (!untimed) timer = setTimeout(closeOut, idleMs)
  }
  const pendingCommands = () => [...ttgEditCommands(mapOf(), edits), ...groupEditCommands(groupsOf(), groupEdits)]
  // What was sent stays drawn until the printer has had time to report it, so the chart does not jump back
  function leave(commands: string[], held: boolean) {
    clearTimeout(timer)
    clearTimeout(settle)
    selection = null
    editing = false
    untimed = false
    history = []
    if (!held) {
      edits = {}
      groupEdits = {}
    } else
      settle = setTimeout(() => {
        if (!editing && !drag && !pending) {
          edits = {}
          groupEdits = {}
          redraw()
        }
      }, SETTLE_MS)
    redraw()
    if (commands.length) run(commands)
  }
  // The edit is not ended behind the user's back: with changes to send it is asked whether to, or to go on
  function closeOut() {
    if (!editable() || !pendingCommands().length) return finish(true)
    clearTimeout(timer)
    asking = true
    ask(
      () => {
        asking = false
        finish(true)
      },
      () => {
        asking = false
        untimed = true
        rest()
      },
    )
  }
  function finish(send: boolean) {
    const commands = send && editable() ? pendingCommands() : []
    leave(commands, commands.length > 0)
  }
  // The chart is redrawn under the pointer, so the mark is put on whatever is there now
  function mark(target: Element | null) {
    svg.querySelectorAll('.drop').forEach((marked) => {
      if (marked !== target) marked.classList.remove('drop')
    })
    target?.classList.add('drop')
  }
  function follow(x: number, y: number) {
    if (!drag) return
    const target = under(x, y, drag.group === undefined ? BADGE : HANDLE)
    const action =
      drag.group === undefined
        ? ttgDrop(drag.tools || [], named(target)?.gate, mappedWith(mapOf(), edits))
        : groupDrop(drag.group, target ? Number(target.dataset.gate) : undefined, mappedWith(groupsOf(), groupEdits))
    const shown = JSON.stringify(drag.action) !== JSON.stringify(action)
    drag.action = action
    // The arrows and brackets are drawn as the drop would leave them
    if (shown) redraw()
    mark(action && target ? under(x, y, drag.group === undefined ? BADGE : HANDLE) : null)
    if (!drag.band.isConnected) svg.append(drag.band)
    const to = inChart(x, y)
    drag.band.setAttribute('d', `M ${drag.from.x} ${drag.from.y} L ${to.x} ${to.y}`)
  }
  function begin(x: number, y: number) {
    const { source, element } = pending || {}
    if (!source || !element) return
    pending = null
    clearTimeout(timer)
    clearTimeout(settle)
    const box = element.getBoundingClientRect(),
      band = document.createElementNS(NS, 'path')
    band.setAttribute('class', 'ttg-band')
    drag = { band, from: inChart(box.left + box.width / 2, box.top + box.height / 2), action: null }
    if (source.group !== undefined) drag.group = source.group
    else if (source.gate !== undefined) {
      drag.tools = movedTools(source.gate, mappedWith(mapOf(), edits), selection)
      selection = { tools: drag.tools, gate: source.gate }
    }
    document.body.classList.add('dragging-ttg')
    editing = true
    redraw()
    follow(x, y)
  }
  function end(act: boolean) {
    document.removeEventListener('pointermove', move)
    document.removeEventListener('pointerup', up)
    document.removeEventListener('pointercancel', cancel)
    if (pending) {
      // A press that did not move picks what it was on; one on the chart itself only begins the edit
      if (act) {
        selection = (pending.source?.group === undefined && pending.source) || selection
        editing = true
        rest()
        redraw()
      }
      pending = null
      return
    }
    if (!drag) return
    const { action, group } = drag
    mark(null)
    drag.band.remove()
    drag = null
    document.body.classList.remove('dragging-ttg')
    // Each change can be undone in turn
    if (act && action) history.push({ edits, groupEdits })
    if (act && action && group !== undefined) groupEdits = { ...groupEdits, ...action.edits }
    else if (act && action) {
      edits = { ...edits, ...action.edits }
      selection = action.selection || null
    }
    rest()
    redraw()
    swallowClick()
  }
  // A group handle is dragged, and a gate with arrows on it; a tool is only picked
  const draggable = (source: Source | null) =>
    source?.group !== undefined ||
    (source?.gate !== undefined && movedTools(source.gate, mappedWith(mapOf(), edits), selection).length > 0)
  function move(event: PointerEvent) {
    if (drag) {
      follow(event.clientX, event.clientY)
      event.preventDefault()
      return
    }
    if (
      pending &&
      Math.hypot(event.clientX - pending.x, event.clientY - pending.y) >= START_PX &&
      draggable(pending.source)
    )
      begin(event.clientX, event.clientY)
  }
  const up = () => end(true),
    cancel = () => end(false)
  function down(event: PointerEvent) {
    const target = event.target as Element
    const handle = target.closest<HTMLElement>(HANDLE),
      badge = target.closest<HTMLElement>(BADGE),
      arrow = target.closest<HTMLElement>('path[data-tool]')
    if (event.button !== 0 || drag || pending || target.closest('button') || !editable()) return
    const source = handle
      ? { group: Number(handle.dataset.gate) }
      : badge
        ? named(badge)
        : arrow
          ? { tool: Number(arrow.dataset.tool) }
          : null
    pending = { source, element: handle || badge, x: event.clientX, y: event.clientY }
    event.preventDefault()
    // The press does not move the focus itself, so a box left focused elsewhere would take the keys meant for the edit
    if (!panel.contains(document.activeElement)) (document.activeElement as HTMLElement | null)?.blur?.()
    document.addEventListener('pointermove', move, { passive: false })
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
  }
  panel.addEventListener('pointerdown', down)
  // A press anywhere else ends the edit: where there are changes it only asks, and is not a click on what it was on
  const outside = (event: PointerEvent) => {
    if (!editing || asking || drag || pending || panel.contains(event.target as Node)) return
    if (editable() && pendingCommands().length) {
      event.stopPropagation()
      event.preventDefault()
      swallowClick(400, (target) => target instanceof Element && Boolean(target.closest('dialog')))
    }
    closeOut()
  }
  document.addEventListener('pointerdown', outside, true)
  const key = (event: KeyboardEvent) => {
    if (asking) return
    // Return sends the changes, unless it is being typed into something else on the page
    if (
      event.key === 'Enter' &&
      editing &&
      !drag &&
      !pending &&
      !(
        event.target instanceof Element &&
        event.target.closest('input,textarea,select,button,a,[contenteditable],dialog')
      )
    ) {
      event.preventDefault()
      return finish(true)
    }
    if (event.key !== 'Escape' || !(editing || drag || pending)) return
    end(false)
    finish(false)
  }
  document.addEventListener('keydown', key)
  const previewed = (held: Edits, kind: boolean) =>
    drag?.action && (drag.group !== undefined) === kind ? { ...held, ...drag.action.edits } : held
  return {
    state: () => ({
      editing,
      edits: previewed(edits, false),
      groupEdits: previewed(groupEdits, true),
      selection: drag?.action?.selection || selection,
      edited: editing && history.length > 0,
    }),
    // The map and groups as they were before the last change; the edit goes on
    undo() {
      end(false)
      ;({ edits, groupEdits } = history.pop() || { edits: {}, groupEdits: {} })
      selection = null
      rest()
      redraw()
    },
    // Back to the map and groups Happy Hare is configured with, whatever was being edited
    reset() {
      end(false)
      leave(editable() ? ['MMU_TTG_MAP RESET=1 QUIET=1', 'MMU_ENDLESS_SPOOL RESET=1 QUIET=1'] : [], false)
    },
    destroy() {
      end(false)
      clearTimeout(timer)
      clearTimeout(settle)
      panel.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key)
    },
  }
}
