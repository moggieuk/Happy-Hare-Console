/*
 * Happy Hare Console
 * Parameter links
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A link to a parameter or a macro's variables, wherever on the page it is, is followed by the Runtime
 *       parameters panel to its place in the lists
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `pressed` is a link taken at the press, where the element may have gone by the release.
export type LinkData = Record<string, string | undefined>
type Follow = (event: Event, pressed?: LinkData | null) => void
let follow: Follow | null = null
export function onParameterLink(handler: Follow | null) {
  follow = handler
}
export const followParameterLink: Follow = (event, pressed = null) => follow?.(event, pressed)
