import {useState} from "react";
import {Ellipsis} from "lucide-react";
/** Supply only authorized destinations computed by current legalProjectMove/Task handler. */
export function WorkspaceMoveMenu({title,options,onMove,locale="mn"}:{title:string;options:readonly {value:string;label:string}[];onMove:(value:string)=>void|Promise<void>;locale?:"mn"|"en"}){
 const [open,setOpen]=useState(false);if(!options.length)return null;
 return <div className="mwr-move" onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")setOpen(false)}}>
 <button type="button" aria-label={(locale==="mn"?"Шилжүүлэх ":"Move ")+title} aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Ellipsis size={18}/></button>
 {open&&<div className="mwr-move-options" role="group" aria-label={locale==="mn"?"Шилжүүлэх":"Move"}>{options.map(o=><button key={o.value} type="button" onClick={()=>{setOpen(false);void onMove(o.value)}}>{o.label}</button>)}</div>}
 </div>
}
