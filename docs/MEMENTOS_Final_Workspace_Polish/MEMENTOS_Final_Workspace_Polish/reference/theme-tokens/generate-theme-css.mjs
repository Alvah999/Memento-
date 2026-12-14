import {THEME_SURFACES, contrast, mix, resolvedAccent} from './frontend/src/lib/designTokens.ts';
import {writeFileSync} from 'node:fs';
const path=new URL('./frontend/src/components/complete-themes.css', import.meta.url);
const light={project:['#704BA8','#FFFFFF'],task:['#DCEBFF','#173F79'],event:['#D9F1E4','#23583D'],approval:['#FFF0CD','#754B02']};
const dark={project:['#9B7BD4','#171820'],task:['#2A4A6E','#E6F1FF'],event:['#28543F','#D9F1E4'],approval:['#604817','#FFF0CD']};
export const calendarPairs={light,dark};
const baseStatus={pending:'#64748B',active:'#2563EB',reviewing:'#D97706',upgrading:'#9333EA',finished:'#16A34A',urgent:'#DC2626'};
export function readableOn(base, backgrounds, isDark, ratio=4.5){
  for(let i=0;i<=100;i++){
    const color=mix(base,isDark?'#FFFFFF':'#000000',i/100);
    if(backgrounds.every(bg=>contrast(color,bg)>=ratio)) return color;
  }
  throw new Error('No readable shade');
}
let out='/* MEMENTOS: import last after workspace-refinement.css. Color only. */\n';
for(const [id,t] of Object.entries(THEME_SURFACES)){
  const d=id==='midnight', c=d?dark:light, surfaces=[t.canvas,t.panel,t.surface,t.hover];
  const a=resolvedAccent(id,'lavender');
  const values={
    'bg-canvas':t.canvas,'bg-panel':t.panel,'panel-ink':t.panelInk,
    'bg-surface':t.surface,'bg-surface-subtle':t.panel,'bg-surface-hover':t.hover,
    'text-primary':t.ink,'text-secondary':t.muted,'text-muted':t.muted,
    'border-hairline':t.border,'border-strong':t.border,'control-border':readableOn(t.control,surfaces,d,3),
    'accent':a.accent,'accent-hover':a.hover,'accent-soft':a.soft,'accent-fg':a.fg,'accent-ring':a.accent,'white':'var(--bg-surface)','surface':'var(--bg-surface)',
    'ink':'var(--text-primary)','ink-soft':'var(--text-secondary)',
    'line':'var(--border-hairline)','line-strong':'var(--border-strong)',
    'mementos-canvas':'var(--bg-canvas)','mementos-surface':'var(--bg-surface)','mementos-soft':'var(--bg-surface-subtle)',
    'table-head':'var(--bg-panel)','day-cell':'var(--bg-surface)','purple-mist':'var(--bg-canvas)','purple-soft':'var(--bg-surface-subtle)',
    'logo-border':'var(--control-border)','logo-container-bg':'var(--bg-panel)',
    'logo-plate':d?'#F4F4F8':'#141414','logo-mark':d?'#141414':'#FFFFFF',
    'chip-project':'var(--mwr-project)','chip-task':'var(--mwr-task)','chip-meeting':'var(--mwr-event)','chip-approval':'var(--mwr-approval)',
    'error-bg':d?'#48252D':'#FFF1F2','error-ink':d?'#FFCCD4':'#9F1239',
  };
  for(const [kind,[bg,ink]] of Object.entries(c)){values['mwr-'+kind]=bg;values['mwr-'+kind+'-ink']=ink;}
  for(const [role,color] of Object.entries(baseStatus)){
    const bg=mix(t.surface,color,d?.16:.10);
    values['semantic-'+role+'-bg']=bg;
    values['semantic-'+role+'-ink']=readableOn(color,[bg,...surfaces],d);
  }
  const selectors=[`html[data-mementos-theme="${id}"]`,`html[data-theme="${id}"]`];
  if(id==='lavender') selectors.unshift(':root');
  out+=selectors.join(',\n')+' {\n  color-scheme: '+(d?'dark':'light')+';\n'+Object.entries(values).map(([k,v])=>'  --'+k+': '+v+';').join('\n')+'\n}\n';
}
out+=`
/* Reuse the shell, navigation, logo geometry and layout. */
html[data-mementos-theme] :is(body,.shell){background:var(--bg-canvas);color:var(--text-primary)}
html[data-mementos-theme] :is(.side,.top){background:var(--bg-panel);color:var(--panel-ink);border-color:var(--border-hairline)}
html[data-mementos-theme] .side :is(.mementos-home-mark,.nav-group-toggle,.nav-group-panel a,nav>a,.mementos-word,.nav-section-label){color:var(--panel-ink)}
html[data-mementos-theme] .side :is(a.active,a[aria-current="page"]){background:var(--accent-soft);color:var(--accent)}
html[data-mementos-theme] .mementos-m{background:var(--logo-container-bg);box-shadow:inset 0 0 0 1px var(--logo-border)}
html[data-mementos-theme] .mementos-logo-stack .logo-plate{fill:var(--logo-plate)}
html[data-mementos-theme] .mementos-logo-stack .logo-mark{fill:var(--logo-mark)}
html[data-mementos-theme] :is(.card,.panel-surface,.brand-menu,.auth-panel,.modal,.list-panel,.stat-card){background:var(--bg-surface);color:var(--text-primary);border-color:var(--border-hairline)}
html[data-mementos-theme] :is(input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]):not([type=file]),select,textarea){background-color:var(--bg-surface);color:var(--text-primary);border-color:var(--control-border)}
html[data-mementos-theme] :is(input,textarea)::placeholder{color:var(--text-muted);opacity:1}
html[data-mementos-theme] :is(.muted,.empty){color:var(--text-secondary)}
html[data-mementos-theme] :is(.btn:not(.ghost):not(.danger),.mementos-brand-add:hover,.mark i){color:var(--accent-fg)}
html[data-mementos-theme] .btn.danger{background:#B91C1C;color:#FFFFFF}
html[data-mementos-theme] .error{background:var(--error-bg);color:var(--error-ink)}
html[data-mementos-theme] :is(button,a,input,select,textarea,[tabindex]):focus-visible{outline:2px solid var(--accent-ring);outline-offset:2px}

/* Shared Calendar (/calendar and embedded Projects tab). No event logic changes. */
html[data-mementos-theme] :is(.cal .day,.mementos-week-day){background:var(--bg-surface);color:var(--text-primary);border-color:var(--border-hairline)}
html[data-mementos-theme] .cal .day[data-outside-month="true"]{background:var(--bg-panel)}
html[data-mementos-theme] .cal>strong,html[data-mementos-theme] .cal-legend{color:var(--text-primary)}
html[data-mementos-theme] .cal .day[data-outside-month="true"]>b{color:var(--text-muted)}
html[data-mementos-theme] .cal .day li{background:transparent;color:inherit}
html[data-mementos-theme] .cal-chip{opacity:1;color:var(--text-primary);background:var(--bg-panel)}
html[data-mementos-theme] .cal-chip.is-task{opacity:1}
html[data-mementos-theme] .cal-chip :is(strong,span){color:inherit}
html[data-mementos-theme] .cal-chip[data-calendar-kind="project"]{background:var(--mwr-project);color:var(--mwr-project-ink);font-weight:700}
html[data-mementos-theme] .cal-chip[data-calendar-kind="task"]{background:var(--mwr-task);color:var(--mwr-task-ink);font-weight:500}
html[data-mementos-theme] .cal-chip:is([data-calendar-kind="event"],[data-calendar-kind="meeting"]){background:var(--mwr-event);color:var(--mwr-event-ink)}
html[data-mementos-theme] .cal-chip[data-calendar-kind="approval"]{background:var(--mwr-approval);color:var(--mwr-approval-ink)}
html[data-mementos-theme] :is(.cal-chip,.mwr-range):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
html[data-mementos-theme] .schedule-drop-target{border-color:var(--accent)}
html[data-mementos-theme] .heat-mid{background:var(--semantic-reviewing-bg);color:var(--semantic-reviewing-ink)}
html[data-mementos-theme] :is(.heat-high,.heat-high.conflict){background:var(--semantic-urgent-bg);color:var(--semantic-urgent-ink)}
/* Use these pairs for existing badges; retain their status text and shape. */
`;
for(const [role,classes] of Object.entries({pending:'.st-planned,.st-todo',active:'.st-in_progress',reviewing:'.st-review,.st-in_review',upgrading:'.st-revision',finished:'.st-done'})){
  out+=`html[data-mementos-theme] .badge:is(${classes}){background:var(--semantic-${role}-bg);color:var(--semantic-${role}-ink)}\n`;
}
writeFileSync(path,out);
