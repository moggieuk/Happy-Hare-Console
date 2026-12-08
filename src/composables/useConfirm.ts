/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// Asks before something is done: ConfirmDialog.vue shows the question that is waiting.
import { shallowRef } from 'vue'

export interface Question {
  message: string
  label: string
  cancel: string
  action: () => void
  cancelled?: () => void
}
const waiting = shallowRef<Question | null>(null)

// `action` runs only if it is confirmed, `cancelled` if it is not, however the dialog is closed
export function confirmAction(
  message: string,
  label: string,
  action: () => void,
  { cancel = 'Cancel', cancelled }: { cancel?: string; cancelled?: () => void } = {},
) {
  waiting.value = { message, label, cancel, action, cancelled }
}
export function useConfirm() {
  // Answered once: the dialog's own close event comes after the press, and also when Escape closes it
  function answer(confirmed: boolean) {
    const question = waiting.value
    if (!question) return
    waiting.value = null
    if (confirmed) question.action()
    else question.cancelled?.()
  }
  return { waiting, answer }
}
