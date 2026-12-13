import test from 'node:test';
import assert from 'node:assert/strict';
import {THEME_SURFACES, ACCENT_ORDER, resolvedAccent, contrast} from '../frontend/src/lib/designTokens.ts';
import {calendarPairs, readableOn} from '../generate-theme-css.mjs';
const check=(ink,bg,ratio,label)=>assert.ok(contrast(ink,bg)>=ratio,`${label}: ${ink} on ${bg} = ${contrast(ink,bg).toFixed(2)} < ${ratio}`);
for(const [id,t] of Object.entries(THEME_SURFACES)){
  test(id+' surface and six accent combinations',()=>{
    const surfaces=[t.canvas,t.panel,t.surface,t.hover];
    for(const bg of surfaces){
      check(t.ink,bg,4.5,id+' text');
      check(t.muted,bg,4.5,id+' secondary');
      check(t.panelInk,bg,4.5,id+' panel text');
      check(readableOn(t.control,surfaces,id==='midnight',3),bg,3,id+' control');
    }
    for(const choice of ACCENT_ORDER){
      const a=resolvedAccent(id,choice);
      for(const bg of [...surfaces,a.soft])check(a.accent,bg,4.5,id+' '+choice);
      check(a.fg,a.accent,4.5,'button'); check(a.fg,a.hover,4.5,'hover');
    }
    for(const [kind,[bg,ink]] of Object.entries(calendarPairs[id==='midnight'?'dark':'light'])){
      check(ink,bg,4.5,kind);
    }
  });
}
