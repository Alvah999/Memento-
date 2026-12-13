import { WorkTypeIcon } from "./WorkTypeIcon";
import {useState,type CSSProperties} from "react";
import {ChevronDown,ChevronRight,Folder,CheckCircle2} from "lucide-react";
import {clipToMonth,monthLength} from "../lib/calendarOccupancy";
import {TimelineRangeBar,type Schedule} from "./TimelineRangeBar";
import {workStatus} from "./workModel";
export type GanttRow={id:string;kind:"project"|"task";parentId?:string;title:string;status:string;start?:string|null;due?:string|null;editable:boolean;handles?:{start?:boolean;due?:boolean}};
export function WorkspaceGantt({rows,today,onOpen,onSave,onError,locale="mn"}:{
 rows:readonly GanttRow[];today:string;onOpen:(row:GanttRow)=>void;
 onSave:(row:GanttRow,next:Schedule,previous:Schedule)=>Promise<void>;onError:(err:unknown)=>void;locale?:"mn"|"en";
}){
 const [year,setYear]=useState(Number(today.slice(0,4))),[month,setMonth]=useState(Number(today.slice(5,7))-1),[zoom,setZoom]=useState<"day"|"week">("day");
 const [closed,setClosed]=useState<Set<string>>(()=>new Set());const mn=locale==="mn", L=(m:string,e:string)=>mn?m:e;
 const days=monthLength(year,month),prefix=year+"-"+String(month+1).padStart(2,"0")+"-";
 const currentDay=today.startsWith(prefix)?Number(today.slice(8,10)):null;
 const ordered=rows.filter(x=>x.kind==="project").flatMap(p=>[p,...(closed.has(p.id)?[]:rows.filter(x=>x.kind==="task"&&x.parentId===p.id))]);
 ordered.push(...rows.filter(x=>x.kind==="task"&&!rows.some(p=>p.kind==="project"&&p.id===x.parentId)));
 const groups=zoom==="day"?Array.from({length:days},(_,i)=>({day:i+1,span:1})):Array.from({length:Math.ceil(days/7)},(_,i)=>({day:i*7+1,span:Math.min(7,days-i*7)}));
 function toggle(id:string){setClosed(prev=>{const n=new Set(prev);if(n.has(id))n.delete(id);else n.add(id);return n})}
 const style={"--mwr-days":days,"--mwr-day-width":zoom==="day"?"32px":"18px"} as CSSProperties;
 return <section className="mwr-gantt" style={style} aria-label={L("Гантт","Gantt")}>
 <div className="mwr-gantt-controls">
  <select aria-label={L("Гантт жил","Year")} value={year} onChange={e=>setYear(Number(e.target.value))}>{Array.from({length:11},(_,i)=>year-5+i).map(y=><option key={y} value={y}>{y}</option>)}</select>
  <select aria-label={L("Гантт сар","Month")} value={month} onChange={e=>setMonth(Number(e.target.value))}>{Array.from({length:12},(_,i)=><option key={i} value={i}>{i+1} {L("сар","")}</option>)}</select>
  {(["day","week"] as const).map(z=><button type="button" aria-pressed={zoom===z} key={z} onClick={()=>setZoom(z)}>{z==="day"?L("Өдөр","Day"):L("7 хоног","Week")}</button>)}
 </div>
 <div className="mwr-gantt-scroll">
 <div className="mwr-gantt-table">
  <div className="mwr-gantt-head"><div className="mwr-gantt-title">{L("Төсөл / Даалгавар","Project / Task")}</div><div className="mwr-gantt-days">{groups.map(g=><span key={g.day} style={{flex:g.span}}>{g.day}{g.span>1?"–"+(g.day+g.span-1):""}</span>)}</div></div>
  {ordered.map(row=>{
   const clip=row.start&&row.due?clipToMonth({start:row.start,due:row.due},year,month):null;
   return <div className="mwr-gantt-row mementos-timeline-row" key={row.kind+":"+row.id} data-work-kind={row.kind}>
    <div className="mwr-gantt-name mementos-timeline-label">
     {row.kind==="project"?<button type="button" aria-expanded={!closed.has(row.id)} aria-label={L("Дэлгэх / хураах","Expand / collapse")+" "+row.title} onClick={()=>toggle(row.id)}>{closed.has(row.id)?<ChevronRight size={14}/>:<ChevronDown size={14}/>}</button>:<span className="mwr-gantt-indent"/>}
     {row.kind==="project"?<Folder size={15}/>:<CheckCircle2 size={14}/>}
     <button type="button" className="mwr-name-button linkish" onClick={()=>onOpen(row)}><span className="mfp-typed-title"><WorkTypeIcon kind={row.kind}/><span title={row.title}>{row.title}</span></span></button>
    </div>
    <div className="mwr-gantt-track mementos-timeline-track">
      {currentDay&&<span className="mwr-today" style={{left:((currentDay-.5)/days)*100+"%"}}/>}
      {clip&&row.start&&row.due&&<TimelineRangeBar dates={{start:row.start,due:row.due}} days={days} enabled={row.editable}
       handles={{start:clip.realStartInside&&row.handles?.start!==false,due:clip.realDueInside&&row.handles?.due!==false}}
       position={range=>{const c=clipToMonth(range,year,month);if(c)return{left:c.left+"%",width:c.width+"%"};
         return{left:range.start>clip.end?"98%":"0%",width:"2%"}}}
       onSave={(next,previous)=>onSave(row,next,previous)} onError={onError} onOpen={()=>onOpen(row)} datesOnly data-work-kind={row.kind} data-work-status={workStatus(row.status)}/>}
      {!row.start&&!row.due&&<span className="mwr-unscheduled">{L("Хуваарьгүй","Unscheduled")}</span>}
    </div>
   </div>
  })}
 </div></div></section>
}
