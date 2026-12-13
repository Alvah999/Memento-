import {useEffect,useRef,useState} from "react";
import {Search,SlidersHorizontal,X} from "lucide-react";
import {defaultWorkspaceFilters,type WorkspaceFilters as Filters} from "./WorkspaceFilterModel";
type Option={id:string;name:string};
export function WorkspaceFilterBar({value,onChange,brands,employees,locale="mn"}:{value:Filters;onChange:(f:Filters)=>void;brands:readonly Option[];employees:readonly Option[];locale?:"mn"|"en"}){
 const mn=locale==="mn",L=(m:string,e:string)=>mn?m:e;
 const [open,setOpen]=useState(false);const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);
 const patch=<K extends keyof Filters>(k:K,v:Filters[K])=>onChange({...value,[k]:v});
 useEffect(()=>{if(!open)return;const close=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false)};document.addEventListener("pointerdown",close);return()=>document.removeEventListener("pointerdown",close)},[open]);
 return <div className="mwr-filterbar" ref={root} onKeyDown={e=>{if(e.key==="Escape"&&open){setOpen(false);trigger.current?.focus();e.stopPropagation()}}}>
  <label className="mwr-search"><Search size={16}/><input aria-label={L("Нэрээр хайх","Search by name")} placeholder={L("Нэрээр хайх…","Search…")} value={value.query} onChange={e=>patch("query",e.target.value)}/></label>
  <select aria-label={L("Төлөв","Status")} value={value.status} onChange={e=>onChange({...value,status:e.target.value,completed:e.target.value==="finished"?true:value.completed})}>{[["all",L("Бүх төлөв","All statuses")],["pending",L("Хүлээгдэж буй","Pending")],["active",L("Идэвхтэй","Active")],["reviewing",L("Хяналт","Reviewing")],["upgrading",L("Засвар","Upgrading")],["finished",L("Дууссан","Finished")]].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
  <select aria-label={L("Эрэмбэлэх","Sort")} value={value.sort} onChange={e=>patch("sort",e.target.value as Filters["sort"])}>{[["deadline",L("Хугацаагаар","Deadline")],["name",L("Нэрээр","Name")],["status",L("Төлөвөөр","Status")],["newest",L("Шинээр","Newest")]].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
  <button type="button" ref={trigger} aria-expanded={open} className="mwr-filter-toggle" onClick={()=>setOpen(v=>!v)}><SlidersHorizontal size={16}/>{L("Шүүлтүүр","Filters")}</button>
  {open&&<section className="mwr-filter-panel" aria-label={L("Нэмэлт шүүлт","Advanced filters")}>
   <div className="mwr-filter-head"><strong>{L("Шүүлтүүр","Filters")}</strong><button type="button" onClick={()=>{setOpen(false);trigger.current?.focus()}} aria-label={L("Хаах","Close")}><X size={16}/></button></div>
   <div className="mwr-dates"><label>{L("Эхлэх","From")}<input type="date" value={value.from} max={value.to||undefined} onChange={e=>patch("from",e.target.value)}/></label><label>{L("Дуусах","To")}<input type="date" value={value.to} min={value.from||undefined} onChange={e=>patch("to",e.target.value)}/></label></div>
   <label>{L("Брэнд","Brand")}<select value={value.brand} onChange={e=>patch("brand",e.target.value)}><option value="">{L("Бүх брэнд","All brands")}</option>{brands.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <label>{L("Ажилтан","Employee")}<select value={value.employee} onChange={e=>patch("employee",e.target.value)}><option value="">{L("Бүгд","All")}</option>{employees.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <label>{L("Төрөл","Category")}<select value={value.kind} onChange={e=>patch("kind",e.target.value as Filters["kind"])}>{[["all",L("Бүгд","All")],["project",L("Төслүүд","Projects")],["task",L("Даалгавар","Tasks")],["event",L("Үйл явдал","Events")],["approval",L("Зөвшөөрөл","Approvals")]].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
   <label className="mwr-check"><input type="checkbox" checked={value.completed} onChange={e=>patch("completed",e.target.checked)}/>{L("Дууссан","Completed")}</label>
   <label className="mwr-check"><input type="checkbox" checked={value.archived} onChange={e=>patch("archived",e.target.checked)}/>{L("Архивласан","Archived")}</label>
   <button type="button" className="mwr-filter-toggle" onClick={()=>onChange({...defaultWorkspaceFilters})}>{L("Цэвэрлэх","Reset")}</button>
  </section>}
 </div>
}
