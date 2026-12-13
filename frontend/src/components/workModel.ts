export type WorkStatus = "pending"|"active"|"reviewing"|"upgrading"|"finished";
export type WorkPerson = {id:string;name:string;avatarUrl?:string|null};
export type WorkProject = {id:string;name:string;status:string;progress?:number|null;brand?:string;due?:string|null;archived?:boolean;overdue?:boolean;soon?:boolean;taskCount?:number};
export type WorkTask = {id:string;projectId:string;title:string;status:string;due?:string|null;people?:readonly WorkPerson[];overdue?:boolean;soon?:boolean;archived?:boolean};
export const WORK_COLUMNS: readonly WorkStatus[] = ["pending","active","reviewing","upgrading","finished"];
const aliases:Record<string,WorkStatus> = { planned:"pending",todo:"pending",pending:"pending",in_progress:"active",active:"active",review:"reviewing",in_review:"reviewing",reviewing:"reviewing",revision:"upgrading",upgrading:"upgrading",done:"finished",finished:"finished" };
export function workStatus(status:string):WorkStatus|undefined { return aliases[status]; }
export function groupWorkTasks(projects:readonly WorkProject[],tasks:readonly WorkTask[]) {
  const groups = new Map<string,WorkTask[]>();
  for (const p of projects) groups.set(p.id,[]);
  const ungrouped:WorkTask[] = [];
  const seen = new Set<string>();
  for (const task of tasks) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    const group = groups.get(task.projectId);
    if(group) group.push(task); else ungrouped.push(task);
  }
  return {groups,ungrouped};
}
export function safeProgress(value:number|null|undefined):number|null {
  return typeof value==="number"&&Number.isFinite(value) ? Math.min(100,Math.max(0,value)) : null;
}