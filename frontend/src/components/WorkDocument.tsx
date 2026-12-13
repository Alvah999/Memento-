import { useEffect, useId, useRef, useState, type FormEventHandler, type ReactNode } from "react";
import { Folder, CircleCheck, CalendarDays, ChevronDown, Plus, Search, Users, Wallet, Repeat, Flag, Layers } from "lucide-react";
import { toggleSelection, assignmentSelection } from "./overlayIntent";
import "./work-document.css";

type Locale = "mn"|"en";
const copy = {
  mn:{title:"Нэр",description:"Тайлбар бичих...",project:"Төсөл",people:"Гүйцэтгэгч",assign:"Сонгох",search:"Ажилтан хайх",none:"Ажилтан олдсонгүй",additional:"Бусад",tasks:"Даалгавар",add:"Даалгавар нэмэх",files:"Файл нэмэх",save:"Үүсгэх",saving:"Хадгалж байна…",unassigned:"Оноогдоогүй"},
  en:{title:"Name",description:"Add a description…",project:"Project",people:"Assignees",assign:"Select",search:"Search employees",none:"No employees found",additional:"More",tasks:"Tasks",add:"Add task",files:"Add file",save:"Create",saving:"Saving…",unassigned:"Unassigned"}
} as const;

export function PropertyRow({icon,label,children}:{icon?:ReactNode;label:string;children:ReactNode}) {
  return <div className="wd-property">
    <span className="wd-property-label">{icon&&<span aria-hidden="true" className="wd-icon">{icon}</span>}{label}</span>
    <div className="wd-property-content">{children}</div>
  </div>;
}
export function DocumentTitleInput({name="title",value,onChange,placeholder,disabled=false,locale="mn",maxLength=200}:{
  name?:string;value:string;onChange:(value:string)=>void;placeholder?:string;disabled?:boolean;locale?:Locale;maxLength?:number;
}) {
  return <input className="wd-title-input" name={name} aria-label={placeholder??copy[locale].title}
    placeholder={placeholder??copy[locale].title+"…"} value={value} onChange={e=>onChange(e.target.value)}
    maxLength={maxLength} required disabled={disabled}/>;
}
export function DocumentDescription({value,onChange,disabled=false,locale="mn"}:{
  value:string;onChange:(value:string)=>void;disabled?:boolean;locale?:Locale;
}) {
  return <textarea className="wd-description" name="description" value={value} onChange={e=>onChange(e.target.value)}
    aria-label={copy[locale].description} placeholder={copy[locale].description} disabled={disabled} rows={2}/>;
}

/** Controlled multi-person picker. Keep actual roster, photos and assignment validation from caller. */
export type DocumentPerson = {id:string;name:string;position?:string|null};
export function DocumentAssignees({people,value,onChange,disabled=false,locale="mn"}:{
  people:readonly DocumentPerson[];value:readonly string[];onChange:(ids:string[])=>void;disabled?:boolean;locale?:Locale;
}) {
  const t=copy[locale],id=useId(),[open,setOpen]=useState(false),[query,setQuery]=useState("");
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),search=useRef<HTMLInputElement>(null);
  const selected=[...new Set(value)],map=new Map(people.map(p=>[p.id,p]));
  const q=query.trim().toLocaleLowerCase();
  const filtered=people.filter(p=>[p.name,p.position].filter(Boolean).join(" ").toLocaleLowerCase().includes(q));
  useEffect(()=>{if(open) search.current?.focus();},[open]);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(event:PointerEvent)=>{if(root.current&&!root.current.contains(event.target as Node))setOpen(false);};
    document.addEventListener("pointerdown",dismiss);
    return ()=>document.removeEventListener("pointerdown",dismiss);
  },[open]);
  useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
  const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join("").toUpperCase()||"?";
  return <div className="wd-assignees" ref={root} onKeyDown={event=>{
    if(open&&event.key==="Escape"){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();}
  }}>
    <button type="button" className="wd-assignee-trigger" ref={trigger} disabled={disabled} aria-expanded={open}
      aria-controls={open?id:undefined} aria-label={t.people+": "+(selected.map(k=>map.get(k)?.name??t.unassigned).join(", ")||t.unassigned)}
      onClick={()=>{setQuery("");setOpen(v=>!v);}}>
      {selected.length>0?<span className="wd-avatars">{selected.slice(0,3).map(k=><span key={k} className="wd-avatar" title={map.get(k)?.name??t.people}>{initials(map.get(k)?.name??"?")}</span>)}
        {selected.length>3&&<span className="wd-avatar">+{selected.length-3}</span>}</span>:<span className="wd-muted">{t.assign}</span>}
      {!disabled&&<Plus size={15} aria-hidden="true"/>}
    </button>
    {open&&!disabled&&<div className="wd-picker" id={id} role="group" aria-label={t.people}>
      <div className="wd-search"><Search size={15} aria-hidden="true"/><input ref={search} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} onKeyDown={event=>{if(event.key==="Enter")event.preventDefault();}}/></div>
      <div className="wd-picker-list">
        {filtered.map(p=><label key={p.id} className="wd-person"><span className="wd-avatar" aria-hidden="true">{initials(p.name)}</span>
          <span>{p.name}</span><input type="checkbox" checked={selected.includes(p.id)} onChange={()=>onChange(toggleSelection(selected,p.id))}/></label>)}
        {!filtered.length&&<p className="wd-muted">{t.none}</p>}
      </div>
    </div>}
  </div>;
}

/** Keep existing InlineField and mutation handlers for persisted dates; native inputs are for draft creation. */
export function DocumentDateRange({start,due,onStart,onDue,locale="mn",disabled=false,requireStart=false,requireDue=true,min,max}:{
  start:string;due:string;onStart:(value:string)=>void;onDue:(value:string)=>void;locale?:Locale;disabled?:boolean;requireStart?:boolean;requireDue?:boolean;min?:string;max?:string;
}) {
  const l=locale==="mn"?{start:"Эхлэх",due:"Дуусах"}:{start:"Start",due:"Deadline"};
  return <div className="wd-date-range">
    <input aria-label={l.start} title={l.start} type="date" name="start_date" value={start} min={min} max={due||max} required={requireStart} disabled={disabled} onChange={e=>onStart(e.target.value)}/>
    <span aria-hidden="true">→</span>
    <input aria-label={l.due} title={l.due} type="date" name="due_date" value={due} min={start||min} max={max} required={requireDue} disabled={disabled} onChange={e=>onDue(e.target.value)}/>
  </div>;
}
export function DocumentOptional({children,label,locale="mn"}:{children:ReactNode;label?:string;locale?:Locale}){
  return <details className="wd-more"><summary>{label??copy[locale].additional}<ChevronDown size={15} aria-hidden="true"/></summary><div className="wd-more-body">{children}</div></details>;
}
export function DocumentTasks({children,onAdd,locale="mn",disabled=false}:{children:ReactNode;onAdd?:()=>void;locale?:Locale;disabled?:boolean}){
  return <section className="wd-tasks"><h2>{copy[locale].tasks}</h2>{children}
    {onAdd&&<button type="button" className="wd-add" onClick={onAdd} disabled={disabled}><Plus size={15} aria-hidden="true"/>{copy[locale].add}</button>}</section>;
}

/** Presentation shell only: mount inside existing WorkspaceOverlay/Modal, never create another dialog. */
export function WorkDocument({kind,context,title,status,properties,progress,description,tasks,attachments,optional,footer,error,saveStatus}:{
 kind?:"project"|"task";context?:ReactNode;title:ReactNode;status?:ReactNode;properties:ReactNode;progress?:ReactNode;description?:ReactNode;tasks?:ReactNode;attachments?:ReactNode;optional?:ReactNode;footer?:ReactNode;error?:string|null;saveStatus?:ReactNode;
}){
 return <div className="wd-document op-document" data-overlay-kind={kind}>
  {context&&<div className="wd-context">{context}</div>}
  <header className="wd-heading"><div className="wd-title">{kind&&<span className="op-type-mark" aria-hidden="true">{kind==="project"?<Folder size={22}/>:<CircleCheck size={22}/>}</span>}<div className="op-title-content">{title}</div></div>{status&&<div className="wd-status">{status}</div>}</header>
  {error&&<p role="alert" className="wd-error">{error}</p>}
  <div className="wd-properties">{properties}</div>
  {progress&&<div className="wd-progress">{progress}</div>}
  {description&&<div className="wd-block">{description}</div>}
  {tasks&&<div className="wd-block">{tasks}</div>}
  {attachments&&<div className="wd-block wd-files">{attachments}</div>}
  {optional}
  {(footer||saveStatus)&&<footer className="wd-footer">{saveStatus&&<span role="status" className="wd-save-status">{saveStatus}</span>}{footer}</footer>}
 </div>;
}

/** New-task form only. Map controlled fields to the existing validated create handler.
 * Existing handler owns submit, project permissions, deadline proposal, attachment upload,
 * recurrence and save/close. No APIs called here.
 */
export function TaskComposerDocument({projectId,projectName,title,onTitle,people,selectedIds,onSelectedIds,primaryId,start,due,onStart,onDue,description,onDescription,onSubmit,recurrence,optional,attachments,requiredFields,locale="mn",busy=false,error,canAssign=true,canEditDates=true,requireStart=false,requireDue=true,min,max}:{
 projectId:string;projectName:string;title:string;onTitle:(v:string)=>void;people:readonly DocumentPerson[];selectedIds:readonly string[];onSelectedIds:(ids:string[])=>void;primaryId:string;
 start:string;due:string;onStart:(v:string)=>void;onDue:(v:string)=>void;description:string;onDescription:(v:string)=>void;
 onSubmit:FormEventHandler<HTMLFormElement>;recurrence?:ReactNode;optional?:ReactNode;attachments?:ReactNode;requiredFields?:ReactNode;locale?:Locale;busy?:boolean;error?:string|null;
 canAssign?:boolean;canEditDates?:boolean;requireStart?:boolean;requireDue?:boolean;min?:string;max?:string;
}){
 const t=copy[locale];
 const assignment=assignmentSelection(primaryId,selectedIds);
 return <form className="wd-form" onSubmit={onSubmit} aria-busy={busy}>
   <input type="hidden" name="project_id" value={projectId}/>
   <input type="hidden" name="primary_assignee_id" value={assignment.primary}/>
   {assignment.collaborators.map(id=><input key={id} type="hidden" name="collaborator_ids" value={id}/>)}
   <WorkDocument kind="task" context={projectName}
     title={<DocumentTitleInput value={title} onChange={onTitle} disabled={busy} locale={locale} placeholder={locale==="mn"?"Даалгаврын нэр…":"Task name…"}/>}
     properties={<>
       {requiredFields}
       <PropertyRow icon={<Users size={16}/>} label={t.people}><DocumentAssignees people={people} value={selectedIds} onChange={onSelectedIds} disabled={busy||!canAssign} locale={locale}/></PropertyRow>
       <PropertyRow icon={<CalendarDays size={16}/>} label={locale==="mn"?"Хугацаа":"Dates"}><DocumentDateRange start={start} due={due} onStart={onStart} onDue={onDue} disabled={busy||!canEditDates} locale={locale} requireStart={requireStart} requireDue={requireDue} min={min} max={max}/></PropertyRow>
       {recurrence}
     </>}
     description={<DocumentDescription value={description} onChange={onDescription} disabled={busy} locale={locale}/>}
     attachments={attachments}
     optional={optional&&<DocumentOptional locale={locale}>{optional}</DocumentOptional>}
     footer={<button className="btn wd-primary" type="submit" disabled={busy||!title.trim()||!projectId}>{busy?t.saving:t.save}</button>}
     error={error}
   />
 </form>;
}

/** Existing ProjectDetailPage or ProjectIntakeForm fields are passed as live elements.
 * For create, mount within its existing form (WorkDocument is not a form).
 */
export function ProjectDocument({context,title,status,brand,manager,dates,budget,people,progress,description,taskRows,onAddTask,attachments,optional,footer,saveStatus,error,locale="mn"}:{
 context?:ReactNode;title:ReactNode;status?:ReactNode;brand?:ReactNode;manager?:ReactNode;dates:ReactNode;budget?:ReactNode;people?:ReactNode;
 progress?:number|null;description?:ReactNode;taskRows?:ReactNode;onAddTask?:()=>void;attachments?:ReactNode;optional?:ReactNode;footer?:ReactNode;saveStatus?:ReactNode;error?:string|null;locale?:Locale;
}){
 const l=locale==="mn"?{brand:"Брэнд",manager:"Менежер",dates:"Хугацаа",budget:"Төсөв",team:"Баг",progress:"Гүйцэтгэл"}:{brand:"Brand",manager:"Manager",dates:"Dates",budget:"Budget",team:"Team",progress:"Progress"};
 const pct=typeof progress==="number"&&Number.isFinite(progress)?Math.max(0,Math.min(100,progress)):null;
 return <WorkDocument kind="project" context={context} title={title} status={status}
  properties={<>
   {brand&&<PropertyRow icon={<Layers size={16}/>} label={l.brand}>{brand}</PropertyRow>}
   {manager&&<PropertyRow icon={<Users size={16}/>} label={l.manager}>{manager}</PropertyRow>}
   <PropertyRow icon={<CalendarDays size={16}/>} label={l.dates}>{dates}</PropertyRow>
   {budget&&<PropertyRow icon={<Wallet size={16}/>} label={l.budget}>{budget}</PropertyRow>}
   {people&&<PropertyRow icon={<Users size={16}/>} label={l.team}>{people}</PropertyRow>}
  </>}
  progress={pct!==null&&<div className="wd-progress-line"><progress aria-label={l.progress} max={100} value={pct}/><span>{Math.round(pct)}%</span></div>}
  description={description} tasks={(taskRows||onAddTask)&&<DocumentTasks onAdd={onAddTask} locale={locale}>{taskRows}</DocumentTasks>}
  attachments={attachments} optional={optional} footer={footer} error={error} saveStatus={saveStatus}/>;
}

/** Existing TaskDrawer controls; never substitutes its action mutations. */
export function TaskDetailDocument({context,title,status,people,dates,recurrence,priority,description,attachments,optional,footer,saveStatus,error,locale="mn"}:{
 context?:ReactNode;title:ReactNode;status?:ReactNode;people:ReactNode;dates:ReactNode;recurrence?:ReactNode;priority?:ReactNode;description?:ReactNode;
 attachments?:ReactNode;optional?:ReactNode;footer?:ReactNode;saveStatus?:ReactNode;error?:string|null;locale?:Locale;
}){
 const l=locale==="mn"?{people:"Гүйцэтгэгч",dates:"Хугацаа",repeat:"Давталт",priority:"Ач холбогдол"}:{people:"Assignees",dates:"Dates",repeat:"Recurrence",priority:"Priority"};
 return <WorkDocument kind="task" context={context} title={title} status={status}
   properties={<><PropertyRow icon={<Users size={16}/>} label={l.people}>{people}</PropertyRow>
    <PropertyRow icon={<CalendarDays size={16}/>} label={l.dates}>{dates}</PropertyRow>
    {recurrence&&<PropertyRow icon={<Repeat size={16}/>} label={l.repeat}>{recurrence}</PropertyRow>}
    {priority&&<PropertyRow icon={<Flag size={16}/>} label={l.priority}>{priority}</PropertyRow>}</>}
   description={description} attachments={attachments} optional={optional} footer={footer} error={error} saveStatus={saveStatus}/>;
}
