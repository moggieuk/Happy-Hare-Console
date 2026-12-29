/*
 * Happy Hare Console
 * Recording drop
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A recording dropped on a panel loads as one chosen with the Connection panel's button does
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { engine } from './useEngine'
import { recordingFile } from '../core/util.ts'
import { isFlowLogFile, useFlowGraph } from '../stores/flowGraph'

const fileDragged = (event: DragEvent) => [...(event.dataTransfer?.types || [])].includes('Files')

// The panel's own listeners: it is outlined while a file is held over it
export function useRecordingDrop() {
  const flow = useFlowGraph()
  function dragover(event: DragEvent) {
    if (!fileDragged(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'copy'
    ;(event.currentTarget as HTMLElement).classList.add('drop-target')
  }
  function dragleave(event: DragEvent) {
    const panel = event.currentTarget as HTMLElement
    if (!panel.contains(event.relatedTarget as Node | null)) panel.classList.remove('drop-target')
  }
  function drop(event: DragEvent) {
    if (!fileDragged(event)) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).classList.remove('drop-target')
    const file = recordingFile(event.dataTransfer!.files)
    // A log of the sync controller is for the FlowGuard graph, wherever it is dropped
    isFlowLogFile(file).then((log) => (log ? flow.load(file!) : engine().loadRecording(file)))
  }
  return { dragover, dragleave, drop }
}
