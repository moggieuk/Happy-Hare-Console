/*
 * Happy Hare Console
 * Console markup
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Happy Hare output keeps a small allowlist of its markup: color spans, bold and line breaks
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Anything else is shown as the text it is. `tail` is the text of the last piece, which is what a repeat of the line
// is told by.
export function consoleMarkup(text: string) {
  const template = document.createElement('template')
  template.innerHTML = text
  const safe = document.createElement('div')
  const copy = (node: Node, parent: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent ?? ''))
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.tagName === 'SPAN') {
      const span = document.createElement('span')
      const color = node.style.color
      if (
        color &&
        /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([0-9.,% /]+\)|hsla?\([0-9.,% /a-z]+\))$/i.test(color) &&
        CSS.supports('color', color)
      )
        span.style.color = color
      for (const child of node.childNodes) copy(child, span)
      parent.appendChild(span)
    } else if (node.tagName === 'B' || node.tagName === 'STRONG') {
      const bold = document.createElement('strong')
      for (const child of node.childNodes) copy(child, bold)
      parent.appendChild(bold)
    } else if (node.tagName === 'BR') parent.appendChild(document.createElement('br'))
    else parent.appendChild(document.createTextNode(node.outerHTML))
  }
  for (const node of template.content.childNodes) copy(node, safe)
  return { html: safe.innerHTML, tail: safe.lastChild?.textContent ?? '' }
}
