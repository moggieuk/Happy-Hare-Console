/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The helpers that touch the page. Everything in util.js is pure.
export const $ = id => document.getElementById(id);

export function options(node, items) {
  node.replaceChildren(
    ...items.map(([value, label]) => {
      const o = document.createElement("option");
      o.value = value;
      o.textContent = label;
      return o;
    }),
  );
}

// Make `parent` hold exactly `nodes`, in order, touching only what differs: nodes already in place stay where they are
export function syncChildren(parent, nodes) {
  const wanted=new Set(nodes);
  for (const child of [...parent.children]) if (!wanted.has(child)) child.remove();
  nodes.forEach((node, index)=>{
    if (parent.children[index]!==node) parent.insertBefore(node, parent.children[index] || null);
  });
}

// A timeline's marks. Their labels alternate below and above the slider, so neighbours do not run together
export function timelineTicks(markers,last) {
  let labelled=0;
  return markers.map(({index,label})=>{
    const tick=document.createElement('span');
    tick.style.left=`${last>0 ? 100*index/last : 0}%`;
    if (label) {
      const text=document.createElement('small');
      text.textContent=label;
      text.classList.toggle('above',labelled++%2===1);
      tick.append(text);
    }
    return tick;
  });
}
