/** Mirror frontend/src/lib/authz.ts allow/deny samples for role accounts. */
const RBAC_DEFAULTS = {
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

function me(role, matrix) {
  return {
    role,
    permissions: {
      client: role === "client",
      matrix: matrix || RBAC_DEFAULTS[role] || {},
      finance: false,
      approve: false,
      manage: false,
      org_settings: false,
      audit: false,
    },
  };
}

function can(user, permission) {
  if (!user || user.permissions.client) return false;
  if (user.role === "super_admin") return true;
  const matrix = user.permissions.matrix;
  if (matrix && typeof matrix[permission] === "boolean") return matrix[permission];
  return false;
}

const cases = [
  ["manager", "project.create", true],
  ["ceo", "project.create", false],
  ["employee", "project.create", false],
  ["manager", "project.approve", false],
  ["ceo", "project.approve", true],
  ["employee", "calendar.update", false],
  ["ceo", "calendar.update", true],
  ["manager", "calendar.update", true],
  ["employee", "report.write", true],
  ["employee", "report.approve", false],
  ["employee", "task.assign", false],
  ["manager", "task.assign", true],
  ["client", "report.write", false],
  ["super_admin", "project.create", true],
];

let failed = 0;
for (const [role, permission, expected] of cases) {
  const got = can(me(role), permission);
  if (got !== expected) {
    console.error(`FAIL ${role}.${permission}: expected ${expected}, got ${got}`);
    failed += 1;
  }
}
if (failed) process.exit(1);
console.log(`authz role cases OK (${cases.length})`);
