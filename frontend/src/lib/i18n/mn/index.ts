import { action, common, empty, field, label, theme, toast } from "./common";
import { auth } from "./auth";
import { navigation as nav } from "./navigation";
import { dashboard } from "./dashboard";
import { projects } from "./projects";
import { tasks } from "./tasks";
import { materials } from "./materials";
import { chats } from "./chats";
import { calendar } from "./calendar";
import { people } from "./people";
import { crm } from "./crm";
import { finance } from "./finance";
import { reports } from "./reports";
import { admin } from "./admin";
import { portal } from "./portal";
import { settings } from "./settings";

/** Mongolian UI catalog — default product language. */
export const mn = {
  nav,
  action,
  field,
  auth,
  toast,
  empty,
  theme,
  common,
  label,
  dashboard,
  projects,
  tasks,
  materials,
  chats,
  calendar,
  people,
  crm,
  finance,
  reports,
  admin,
  portal,
  settings,
} as const;

export type MnDictionary = typeof mn;
