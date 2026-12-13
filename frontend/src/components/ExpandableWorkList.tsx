import { WorkTypeIcon } from "./WorkTypeIcon";
import { useId, useMemo, type ReactNode } from "react";
import { groupWorkTasks,workStatus,type WorkProject,type WorkTask } from "./workModel";
import { WorkDate,WorkPeople,WorkProgress,WorkStatusDot,statusLabel,type WorkLocale } from "./WorkViewBits";
type Props = {
  projects:readonly WorkProject[];tasks:readonly WorkTask[];
  expanded:ReadonlySet<string>;onToggle:(projectId:string)=>void;
  onOpenProject:(id:string)=>void;onOpenTask:(id:string)=>void;
  canAddTask:(project:WorkProject)=>boolean;onAddTask:(projectId:string)=>void;
  locale?:WorkLocale;projectActions?:(project:WorkProject)=>ReactNode;taskActions?:(task:WorkTask)=>ReactNode;
  /** Use only if the task page already admits authorized rows whose project is outside current filter. */
  showUngrouped?:boolean;
};
export function ExpandableWorkList(props:Props) {
  const {projects,tasks,expanded,onToggle,onOpenProject,onOpenTask,canAddTask,onAddTask,locale="mn",projectActions,taskActions,showUngrouped=false}=props;
  const {groups,ungrouped}=useMemo(()=>groupWorkTasks(projects,tasks),[projects,tasks]);
  const id=useId();
  const c=locale==="mn"?{expand:"Дэлгэх",collapse:"Хураах",add:"Даалгавар нэмэх",empty:"Даалгавар байхгүй.",noProjects:"Төсөл байхгүй.",other:"Бусад даалгавар",tasks:"даалгавар"}:{expand:"Expand",collapse:"Collapse",add:"Add task",empty:"No tasks.",noProjects:"No projects.",other:"Other tasks",tasks:"tasks"};
  const renderTask=(task:WorkTask)=><li key={task.id} className="wf-list-task">
    <button type="button" className="wf-list-task-open" onClick={()=>onOpenTask(task.id)}>
      <WorkStatusDot status={task.status} locale={locale}/>
      <span className="wf-list-name mfp-typed-title"><WorkTypeIcon kind="task"/><span title={task.title}>{task.title}</span></span>
      <WorkPeople people={task.people} locale={locale}/>
      <span className="wf-list-task-status">{statusLabel(task.status,locale)}</span>
      <WorkDate date={task.due} overdue={task.overdue} soon={task.soon} locale={locale}/>
    </button>{taskActions?.(task)}
  </li>;
  return <div className="wf-expandable-list mwr-list">
    <div className="mwr-list-head" aria-hidden="true"><span/><span>{locale==="mn"?"Төслийн нэр":"Project"}</span><span>{locale==="mn"?"Хугацаа":"Deadline"}</span><span>{locale==="mn"?"Төлөв":"Status"}</span><span>{locale==="mn"?"Явц":"Progress"}</span><span/></div>
    {!projects.length&&!showUngrouped&&<p className="wf-empty">{c.noProjects}</p>}
    {projects.map((project,index)=>{
      const items=groups.get(project.id)??[];
      const open=expanded.has(project.id),panelId=id+"-"+index;
      return <section key={project.id} className="wf-list-project" data-work-status={workStatus(project.status)}>
        <div className="wf-project-line">
          <button type="button" className="wf-expand" onClick={()=>onToggle(project.id)} aria-expanded={open}
            aria-controls={panelId} aria-label={(open?c.collapse:c.expand)+" · "+project.name}>
            <span aria-hidden="true">{open?"⌄":"›"}</span>
          </button>
          <button type="button" className="wf-project-open" onClick={()=>onOpenProject(project.id)}>
            <WorkStatusDot status={project.status} locale={locale}/>
            <span className="wf-list-name mfp-typed-title"><WorkTypeIcon kind="project"/><span title={project.name}>{project.name}</span></span>
            <span className="wf-task-count" aria-label={items.length+" "+c.tasks}>{project.taskCount??items.length}</span>
          </button>
          <WorkDate date={project.due} overdue={project.overdue} soon={project.soon} locale={locale}/>
          <span className="wf-list-status">{statusLabel(project.status,locale)}</span>
          <WorkProgress value={project.progress} locale={locale}/>
          {projectActions?.(project)}
        </div>
        <div id={panelId} hidden={!open} className="wf-task-nest">
          {items.length?<ul className="wf-list">{items.map(renderTask)}</ul>:<p className="wf-empty">{c.empty}</p>}
          {canAddTask(project)&&<button type="button" className="wf-add-task" onClick={()=>onAddTask(project.id)}>+ {c.add}</button>}
        </div>
      </section>;
    })}
    {showUngrouped&&ungrouped.length>0&&<section className="wf-list-project"><h3>{c.other}</h3><ul className="wf-list">{ungrouped.map(renderTask)}</ul></section>}
  </div>;
}