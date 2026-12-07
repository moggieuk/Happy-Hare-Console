/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// Spool style picker, realism toggle and view angle/spacing sliders. The caller says when each has changed.
import {$} from './dom.js';
import {renderSpool} from '../scene/spool.js';

export function initSpoolPicker() {
  function spoolPreview(style,idPrefix) {
    return `<svg viewBox="0 0 40 44" aria-hidden="true"><g transform="translate(14 22)">${renderSpool({
      idPrefix,style,color:'36ad79',fillPercent:90,shadowStyle:$('spool-realism').checked ? 'blur' : 'crisp',windingLines:$('spool-realism').checked,viewAngle:77*Math.PI/180,
    })}</g></svg>`;
  }
  function selectSpoolPreview(style) {
    // The summary has its own resources; cloning an option would duplicate SVG IDs.
    $('spool-style-current').innerHTML=spoolPreview(style,'spool-preview-current');
  }
  for (const [value,name] of [['cardboard-windowed','Cardboard · windowed'],['dark-windowed','Black plastic · windowed'],['cardboard-solid','Cardboard · solid'],['dark-solid','Black plastic · solid']]) {
    const label=document.createElement('label');
    label.className='spool-style-choice';
    label.dataset.tooltip=name;
    label.innerHTML=`<input type="radio" name="spool-style" value="${value}" aria-label="${name}" ${value==='cardboard-windowed' ? 'checked' : ''}>${spoolPreview(value,`spool-preview-${value}`)}`;
    if (value==='cardboard-windowed') selectSpoolPreview(value);
    $('spool-style-grid').append(label);
  }
  return {
    style(value) { selectSpoolPreview(value); $('spool-style-menu').open=false; },
    realism() {
      for (const label of $('spool-style-grid').children) {
        const style=label.querySelector('input').value;
        label.querySelector('svg').outerHTML=spoolPreview(style,`spool-preview-${style}`);
      }
      selectSpoolPreview(document.querySelector('input[name=spool-style]:checked').value);
    },
    slider(id) { $(`${id}-value`).value=$(id).value+(id==='spool-angle' ? '°' : ''); },
  };
}
