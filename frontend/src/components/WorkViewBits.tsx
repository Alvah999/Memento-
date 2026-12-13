import { WorkTypeIcon } from "./WorkTypeIcon";
import type { ReactNode } from "react";
import { formatYyMmDd } from "../lib/displayDate";
import { safeProgress,workStatus,type WorkPerson } from "./workModel";
import "./work-final.css";
export type WorkLocale="mn"|"en";
const labels = {
  mn:{pending:"Хүлээгдэж буй",active:"Идэвхтэй",reviewing:"Хяналтад",upgrading:"Засварт",finished:"Дууссан"},
  en:{pending:"Pending",active:"Active",reviewing:"Reviewing",upgrading:"Upgrading",finished:"Finished"}
};
export function statusLabel(status:string,locale:WorkLocale="mn") {
  const key=workStatus(status);return key?labels[locale][key]:status;
}
export function WorkStatusDot({status,locale="mn"}:{status:string;locale?:WorkLocale}) {
  return <span className="wf-dot" data-work-status={workStatus(status)} role="img" aria-label={statusLabel(status,locale)} title={statusLabel(status,locale)}/>;
}
export function WorkPeople({people=[],locale="mn"}:{people?:readonly WorkPerson[];locale?:WorkLocale}) {
  const unique=[...new Map(
    people
      .filter((p)=>Boolean((p.id||"").trim()||(p.name||"").trim()))
      .map((p)=>[(p.id||"").trim()||`name:${(p.name||"").trim()}`,p]),
  ).values()];
  if(!unique.length) return <span className="wf-no-person" title={locale==="mn"?"Оноогдоогүй":"Unassigned"}>—</span>;
  const names=unique.map(p=>p.name).join(", ");
  return <span className="wf-people" role="img" aria-label={names} title={names}>
    {unique.slice(0,3).map((p,i)=>{
      const key=(p.id||"").trim()||`person-${i}-${(p.name||"").trim()||"?"}`;
      return <span key={key} className="wf-avatar" aria-hidden="true">
        {p.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase()||"?"}
      </span>;
    })}{unique.length>3&&<span key="overflow" className="wf-avatar" aria-hidden="true">+{unique.length-3}</span>}
  </span>;
}
export function WorkDate({date,overdue=false,soon=false,locale="mn"}:{date?:string|null;overdue?:boolean;soon?:boolean;locale?:WorkLocale}) {
  return <span className="wf-date" data-overdue={overdue||undefined} data-soon={!overdue&&soon||undefined} title={overdue?(locale==="mn"?"Хоцорсон":"Overdue"):undefined}>
    {date?formatYyMmDd(date):"—"}{overdue&&<span className="wf-sr"> · {locale==="mn"?"Хоцорсон":"Overdue"}</span>}
  </span>;
}
export function WorkProgress({value,locale="mn"}:{value?:number|null;locale?:WorkLocale}) {
  const pct=safeProgress(value);
  return <span className="wf-progress">
    {pct!==null&&<progress max={100} value={pct} aria-label={locale==="mn"?"Гүйцэтгэл":"Progress"}/>}
    <span>{pct===null?"—":Math.round(pct)+"%"}</span>
  </span>;
}
/** Use inside EXISTING draggable card root. Keep all root handlers and controls. */
export function WorkCardContent({kind,title,context,date,people,progress,overdue,soon,taskCount,locale="mn"}:{
  kind?:"project"|"task";title:string;context?:string;date?:string|null;people?:readonly WorkPerson[];progress?:number|null;overdue?:boolean;soon?:boolean;taskCount?:number;locale?:WorkLocale;
}) {
  return <span className="wf-card-content">
    <strong className="wf-title">{kind&&<WorkTypeIcon kind={kind}/>}<span className="mfp-title-text" title={title}>{title}</span></strong>
    {(context||taskCount!==undefined)&&<span className="wf-context" title={context}>{context}{context&&taskCount!==undefined?" · ":""}{taskCount!==undefined?`${taskCount} ${locale==="mn"?"ажил":"tasks"}`:""}</span>}
    {progress!==undefined&&<WorkProgress value={progress} locale={locale}/>}
    <span className="wf-card-footer">{people!==undefined&&<WorkPeople people={people} locale={locale}/>}<WorkDate date={date} overdue={overdue} soon={soon} locale={locale}/></span>
  </span>;
}
/** Put inside existing TimelineRangeBar; never replace resize handles/geometry. */
export function WorkTimelineLabel({title}:{title:string}) {return <span className="wf-bar-label" title={title}>{title}</span>;}
/** Put inside existing calendar button; preserve real drag/click handlers. */
export function WorkCalendarLabel({title,milestone,locale="mn"}:{title:string;milestone?:"start"|"finish"|"both";locale?:WorkLocale}) {
  const labels=locale==="mn"?{start:"Эхлэх",finish:"Дуусах",both:"Эхлэх / Дуусах"}:{start:"Start",finish:"Finish",both:"Start / Finish"};
  return <span className="wf-cal-label" title={milestone?title+" · "+labels[milestone]:title}>
    {milestone&&<span aria-hidden="true" className="wf-marker">{milestone==="start"?"◌":milestone==="finish"?"●":"◆"}</span>}
    <span className="wf-ellipsis">{title}</span>{milestone&&<span className="wf-sr"> · {labels[milestone]}</span>}
  </span>;
}
export function WorkColumnHeading({status,count,locale="mn",children}:{status:string;count:number;locale?:WorkLocale;children?:ReactNode}) {
  return <header className="wf-column-heading" data-work-status={workStatus(status)}><strong>{children??statusLabel(status,locale)}</strong><span>{count}</span></header>;
}