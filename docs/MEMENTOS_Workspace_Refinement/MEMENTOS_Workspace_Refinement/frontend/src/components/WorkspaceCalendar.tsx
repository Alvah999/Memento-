import type {ReactNode} from "react";
/** Wrap the EXISTING full Calendar page content, extracted from CalendarPage once.
 * CalendarPage itself must not render inside this slot recursively.
 * Shared filter parent supplies already-authorized feed, and existing event/drag handlers.
 */
export function WorkspaceCalendar({children}:{children:ReactNode}){
 return <div className="mwr-calendar mementos-work-final">{children}</div>
}
export function calendarCategoryLabel(kind:string,locale:"mn"|"en"="mn"){
 const map={project:["Төсөл","Project"],task:["Даалгавар","Task"],event:["Үйл явдал","Event"],approval:["Зөвшөөрөл","Approval"]} as const;
 const label=map[kind as keyof typeof map];return label?.[locale==="mn"?0:1]??kind;
}
