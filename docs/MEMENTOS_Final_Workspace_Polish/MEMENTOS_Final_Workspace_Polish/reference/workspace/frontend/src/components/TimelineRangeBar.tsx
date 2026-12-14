import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {formatYyMmDd} from "../lib/displayDate";
import {shiftDay,shiftRange} from "../lib/calendarOccupancy";

export type Schedule={start:string;due:string};
type Edge="move"|"start"|"due";
export {shiftDay,shiftRange};

/** Reuse existing onSave: authorization, conflict checks, recurrence and RPCs stay in the caller. */
export function TimelineRangeBar({dates,position,days,enabled,onSave,handles,children,datesOnly=false,onOpen,onError,...workAttrs}:{
 dates:Schedule;position:(range:Schedule)=>CSSProperties;days:number;enabled:boolean;
 onSave:(range:Schedule,previous:Schedule)=>Promise<void>;handles?:{start?:boolean;due?:boolean};children?:ReactNode;
 datesOnly?:boolean;onOpen?:()=>void;onError?:(error:unknown)=>void;
 "data-work-status"?:string;"data-work-kind"?:string;
}){
 const root=useRef<HTMLSpanElement>(null);
 const input=useRef<{pointer:number;x:number;width:number;mode:Edge;dates:Schedule;moved:boolean;touch:boolean}|null>(null);
 const longTimer=useRef<ReturnType<typeof setTimeout>|null>(null),locked=useRef(false),suppressClick=useRef(false);
 const [preview,setPreview]=useState<Schedule|null>(null),[hover,setHover]=useState(false),[focus,setFocus]=useState(false),[long,setLong]=useState(false),[pending,setPending]=useState(false),[failure,setFailure]=useState("");
 const [anchor,setAnchor]=useState<{left:number;top:number}|null>(null);
 const range=preview??dates, hint=datesOnly&&(hover||focus||long||Boolean(input.current?.moved));
 const label=formatYyMmDd(range.start)+" → "+formatYyMmDd(range.due);
 function clearTimer(){if(longTimer.current!==null){clearTimeout(longTimer.current);longTimer.current=null}}
 useEffect(()=>()=>clearTimer(),[]);
 useEffect(()=>{if(!hint)return;const place=()=>{const r=root.current?.getBoundingClientRect();if(r)setAnchor({left:Math.max(83,Math.min(window.innerWidth-83,r.left+r.width/2)),top:Math.max(36,r.top-8)})};place();window.addEventListener("resize",place);window.addEventListener("scroll",place,true);return()=>{window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true)}},[hint,range.start,range.due]);
 function nextAt(x:number){const p=input.current!;return shiftRange(p.dates,p.mode,Math.round((x-p.x)*days/p.width))}
 async function commit(next:Schedule,previous:Schedule){
   if(locked.current||(next.start===previous.start&&next.due===previous.due)){setPreview(null);return}
   locked.current=true;setPending(true);setFailure("");setPreview(next);
   try{await onSave(next,previous)}catch(error){if(onError)onError(error);else setFailure(error instanceof Error?error.message:"Хадгалж чадсангүй.")}
   finally{locked.current=false;setPending(false);setPreview(null)}
 }
 function cancel(){clearTimer();input.current=null;setPreview(null);setLong(false);suppressClick.current=false}
 return <span ref={root} className={"mementos-timeline-bar"+(datesOnly?" mwr-range":"")} style={{...position(range),touchAction:enabled?"none":undefined}}
  data-schedule-start={range.start} data-schedule-due={range.due} data-pending={pending||undefined} {...workAttrs}
  onPointerEnter={e=>{if(e.pointerType!=="touch")setHover(true)}} onPointerLeave={()=>setHover(false)}
  onFocus={()=>setFocus(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setFocus(false)}}
  onPointerDown={e=>{
    suppressClick.current=false;setLong(false);
    const touch=e.pointerType==="touch";
    if(datesOnly&&touch){clearTimer();longTimer.current=setTimeout(()=>{setLong(true);suppressClick.current=true},400)}
    if(!enabled||locked.current||e.button!==0)return;
    const width=e.currentTarget.parentElement?.clientWidth;if(!width||!days)return;
    const edge=(e.target as HTMLElement).closest<HTMLElement>("[data-date-edge]")?.dataset.dateEdge as Edge|undefined;
    input.current={pointer:e.pointerId,x:e.clientX,width,mode:edge??"move",dates,moved:false,touch};
    e.currentTarget.setPointerCapture(e.pointerId);
  }}
  onPointerMove={e=>{const p=input.current;if(p?.pointer!==e.pointerId)return;if(Math.abs(e.clientX-p.x)>4||p.moved){clearTimer();p.moved=true;suppressClick.current=true;setPreview(nextAt(e.clientX));setHover(true)}}}
  onPointerUp={e=>{clearTimer();const p=input.current;if(p?.pointer===e.pointerId){const next=nextAt(e.clientX);input.current=null;if(p.moved)void commit(next,p.dates);else setPreview(null)}setLong(false);if(e.pointerType==="touch")setHover(false)}}
  onPointerCancel={cancel}
  onLostPointerCapture={()=>{if(input.current)cancel()}}
  onClick={e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();suppressClick.current=false;return}if(onOpen){e.stopPropagation();onOpen()}}}>
   {datesOnly?<button className="mwr-range-open" type="button" aria-label={label} disabled={!onOpen&&!enabled} onKeyDown={e=>{
     if(!enabled||e.target!==e.currentTarget||!["ArrowLeft","ArrowRight"].includes(e.key))return;
     e.preventDefault();void commit(shiftRange(dates,"move",e.key==="ArrowLeft"?-1:1),dates)
   }}/>:children}
   {!datesOnly&&preview?<span className="mementos-timeline-bar-meta">{label}</span>:null}
   {enabled&&(["start","due"] as const).filter(edge=>handles?.[edge]!==false).map(edge=><button key={edge} type="button" data-date-edge={edge} className="timeline-date-handle" aria-label={edge==="start"?"Эхлэх огноог өөрчлөх":"Дуусах огноог өөрчлөх"} onClick={e=>e.stopPropagation()} onKeyDown={e=>{
     if(!["ArrowLeft","ArrowRight"].includes(e.key))return;e.preventDefault();e.stopPropagation();void commit(shiftRange(dates,edge,e.key==="ArrowLeft"?-1:1),dates)
   }}/>)}
   {hint&&anchor&&createPortal(<span className="mwr-gantt-tooltip" role="tooltip" style={{left:anchor.left,top:anchor.top}}>{label}</span>,document.body)}
   {failure&&<span className="mwr-sr" role="alert">{failure}</span>}
 </span>
}
