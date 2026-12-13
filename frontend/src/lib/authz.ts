import type { Me } from "../api";

/** Dynamic RBAC keys persisted in role_permissions / rpc_me.permissions.matrix */
export const RBAC_PERMISSIONS = [
  "project.create",
  "project.schedule.update",
  "project.approve",
  "calendar.update",
  "project.recurrence.manage",
  "report.write",
  "report.approve",
  "task.assign",
] as const;

export type RbacPermission = (typeof RBAC_PERMISSIONS)[number];

export const RBAC_ROLES = ["ceo", "manager", "employee"] as const;
export type RbacRole = (typeof RBAC_ROLES)[number];

export const RBAC_DEFAULTS: Record<RbacRole, Record<RbacPermission, boolean>> = {
  ceo: {
    "project.create": false,
    "project.schedule.update": false,
    "project.approve": true,
    "calendar.update": true,
    "project.recurrence.manage": false,
    "report.write": true,
    "report.approve": true,
    "task.assign": true,
  },
  manager: {
    "project.create": true,
    "project.schedule.update": true,
    "project.approve": false,
    "calendar.update": true,
    "project.recurrence.manage": true,
    "report.write": true,
    "report.approve": true,
    "task.assign": true,
  },
  employee: {
    "project.create": false,
    "project.schedule.update": false,
    "project.approve": false,
    "calendar.update": false,
    "project.recurrence.manage": false,
    "report.write": true,
    "report.approve": false,
    "task.assign": false,
  },
};

export function isInternal(me: Me | null | undefined): boolean {
  return Boolean(me && !me.permissions.client);
}

export function isSuperAdmin(me: Me | null | undefined): boolean {
  return me?.role === "super_admin";
}

/** Super Admin inherits CEO gates (server: is_ceo_equivalent). */
export function isCeoEquivalent(me: Me | null | undefined): boolean {
  return me?.role === "ceo" || me?.role === "super_admin";
}

/** Super Admin / CEO / Manager privileged operational set (server: is_manager_equivalent). */
export function isManagerEquivalent(me: Me | null | undefined): boolean {
  return me?.role === "manager" || isCeoEquivalent(me);
}

/**
 * Direct task/project schedule writes (Manager + Super Admin).
 * CEO without schedule permission still proposes; SA inherits Manager schedule.update.
 */
export function canSetScheduleDirectly(me: Me | null | undefined): boolean {
  return canUpdateSchedule(me) && (me?.role === "manager" || isSuperAdmin(me));
}

/** Central authorization check used by pages/components. */
export function can(me: Me | null | undefined, permission: RbacPermission): boolean {
  if (!me || me.permissions.client) return false;
  if (me.role === "super_admin") return true;
  const matrix = me.permissions.matrix;
  if (matrix && typeof matrix[permission] === "boolean") return matrix[permission];
  const role = me.role as RbacRole;
  if (role in RBAC_DEFAULTS) return RBAC_DEFAULTS[role][permission];
  return false;
}

export function canAny(me: Me | null | undefined, permissions: RbacPermission[]): boolean {
  return permissions.some((p) => can(me, p));
}

export function canManage(me: Me | null | undefined): boolean {
  return canAny(me, ["project.create", "project.schedule.update", "task.assign", "project.recurrence.manage"]);
}

export function canSeeReports(me: Me | null | undefined): boolean {
  return can(me, "report.write") || can(me, "report.approve") || Boolean(me?.permissions.finance);
}

/** Reports → Өгөгдөл → Ажилтан account directory. Super Admin only. */
export function canSeeEmployeeDirectoryReport(me: Me | null | undefined): boolean {
  return isSuperAdmin(me);
}

export function canApproveProject(me: Me | null | undefined): boolean {
  return can(me, "project.approve");
}

export function canUpdateCalendar(me: Me | null | undefined): boolean {
  return can(me, "calendar.update");
}

export function canAssignTasks(me: Me | null | undefined): boolean {
  return can(me, "task.assign");
}

export function canCreateProject(me: Me | null | undefined): boolean {
  return can(me, "project.create");
}

export function canUpdateSchedule(me: Me | null | undefined): boolean {
  return can(me, "project.schedule.update");
}

export function canDecideApprovals(me: Me | null | undefined): boolean {
  return canAny(me, ["report.approve", "project.approve"]);
}

export function canApproveWorkReport(me: Me | null | undefined): boolean {
  return can(me, "report.approve");
}

export function canApproveCompletionReport(me: Me | null | undefined): boolean {
  return can(me, "project.approve");
}

export function canWriteReport(me: Me | null | undefined): boolean {
  return can(me, "report.write");
}

export function canManageRecurrence(me: Me | null | undefined): boolean {
  return can(me, "project.recurrence.manage");
}
