import {type ReactNode} from "react";
/** Slot layout: mount INSIDE existing WorkspaceOverlay or TaskDrawer.
 * Supply existing InlineField, task rows, attachment upload, access-gated finance and actions.
 * Each property/section appears exactly once. Never mount the old view underneath.
 */
export function WorkspaceOverlayContent({title,context,status,progress,properties,description,taskRows,attachments,related,actions,error,saveStatus}:{
 title:ReactNode;context?:ReactNode;status?:ReactNode;progress?:ReactNode;
 properties:ReactNode;description?:ReactNode;taskRows?:ReactNode;attachments?:ReactNode;related?:ReactNode;actions?:ReactNode;error?:ReactNode;saveStatus?:ReactNode;
}){
 return <article className="mwr-document">
  <header>{context&&<div className="mwr-document-context">{context}</div>}<h1>{title}</h1>{status}<div>{progress}</div></header>
  {error&&<div role="alert">{error}</div>}
  <div className="mwr-document-properties">{properties}</div>
  {description&&<section>{description}</section>}
  {taskRows&&<section>{taskRows}</section>}
  {attachments&&<section>{attachments}</section>}
  {related&&<nav className="mwr-document-related">{related}</nav>}
  {(actions||saveStatus)&&<footer>{saveStatus&&<span role="status">{saveStatus}</span>}{actions}</footer>}
 </article>
}
export function WorkspaceProperty({label,icon,children}:{label:string;icon?:ReactNode;children:ReactNode}){
 return <div className="mwr-property"><div>{icon}{label}</div><div>{children}</div></div>
}
