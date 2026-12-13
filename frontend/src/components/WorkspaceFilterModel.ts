/** Pure presentation layer; call only with already-authorized records. */
export type WorkspaceKind = "project"|"task"|"event"|"approval";
export type WorkspaceSort = "deadline"|"name"|"status"|"newest";
export type WorkspaceFilters = { query:string; from:string; to:string; brand:string; employee:string; kind:"all"|WorkspaceKind; status:string; completed:boolean; archived:boolean; sort:WorkspaceSort };
export const defaultWorkspaceFilters: WorkspaceFilters = {query:"",from:"",to:"",brand:"",employee:"",kind:"all",status:"all",completed:false,archived:false,sort:"deadline"};
export type WorkspaceFilterRow = {id:string; kind:WorkspaceKind; title:string; status:string; brand?:string; employeeIds?:readonly string[]; projectId?:string; start?:string|null; due?:string|null; created?:string|null; archived?:boolean; parentArchived?:boolean};
const finalStatuses = new Set(["done","finished","published","completed"]);
const aliases:Record<string,string> = {planned:"pending",todo:"pending",in_progress:"active",review:"reviewing",in_review:"reviewing",revision:"upgrading",done:"finished",published:"finished",completed:"finished"};
export const statusKey=(s:string)=>aliases[s]??s;
export function matchesWork(row:WorkspaceFilterRow,f:WorkspaceFilters) {
  if(!f.archived&&(row.archived||row.parentArchived)) return false;
  if(!f.completed&&finalStatuses.has(row.status)) return false;
  if(f.kind!=="all"&&row.kind!==f.kind) return false;
  if(f.status!=="all"&&statusKey(row.status)!==statusKey(f.status))return false;
  if(f.brand&&row.brand!==f.brand)return false;
  if(f.employee&&!row.employeeIds?.includes(f.employee))return false;
  if(f.query.trim()&&!row.title.toLocaleLowerCase().includes(f.query.trim().toLocaleLowerCase()))return false;
  const first=row.start||row.due,last=row.due||row.start;
  if((f.from||f.to)&&(!first||!last))return false;
  if(f.from&&last&&last<f.from)return false;
  if(f.to&&first&&first>f.to)return false;
  return true;
}
export function filterWorkspace<T extends WorkspaceFilterRow>(rows:readonly T[],f:WorkspaceFilters,locale="mn") {
  const collator=new Intl.Collator(locale,{numeric:true,sensitivity:"base"});
  return rows.filter(row=>matchesWork(row,f)).sort((a,b)=>{
    const byName=()=>collator.compare(a.title,b.title)||a.id.localeCompare(b.id);
    switch(f.sort){
      case "name":return byName();
      case "status":return collator.compare(statusKey(a.status),statusKey(b.status))||byName();
      case "newest":return (b.created||"").localeCompare(a.created||"")||byName();
      default:return (a.due||"9999-12-31").localeCompare(b.due||"9999-12-31")||byName();
    }
  });
}
