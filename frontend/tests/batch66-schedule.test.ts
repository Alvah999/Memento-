import assert from "node:assert/strict";
import { test } from "node:test";
import { clipToMonth, monthLength, projectMilestones, shiftProjectMilestone, shiftRange, taskCoversDay } from "../src/lib/calendarOccupancy.ts";
import { formatYyMmDd, formatYyMmDdTime } from "../src/lib/displayDate.ts";

test("date-only values format as YY.MM.DD without a timezone shift", () => {
  assert.equal(formatYyMmDd("2026-12-12"), "26.12.12");
  assert.equal(formatYyMmDd("1999-01-02"), "99.01.02");
  assert.equal(formatYyMmDd("2026-12"), "26.12");
  assert.equal(formatYyMmDd(""), "");
});

test("timestamps format in Asia/Ulaanbaatar", () => {
  assert.equal(formatYyMmDd("2026-12-12T16:00:00Z"), "26.12.13");
  assert.equal(formatYyMmDdTime("2026-12-12T16:30:00Z"), "26.12.13 00:30");
});

test("projects occupy only start and finish, including a same-day pair", () => {
  assert.deepEqual(projectMilestones("2026-12-01", "2026-12-12", "2026-12-01"), ["start"]);
  assert.deepEqual(projectMilestones("2026-12-01", "2026-12-12", "2026-12-12"), ["finish"]);
  assert.deepEqual(projectMilestones("2026-12-01", "2026-12-12", "2026-12-06"), []);
  assert.deepEqual(projectMilestones("2026-12-12", "2026-12-12", "2026-12-12"), ["start", "finish"]);
});

test("tasks cover the inclusive span and a milestone drag moves one edge", () => {
  assert.equal(taskCoversDay("2026-12-01", "2026-12-03", "2026-12-02"), true);
  assert.equal(taskCoversDay("2026-12-01", "2026-12-03", "2026-12-04"), false);
  assert.equal(taskCoversDay(null, "2026-12-03", "2026-12-03"), true);
  assert.deepEqual(shiftProjectMilestone({ start: "2026-12-01", due: "2026-12-12" }, "start", "2026-12-04"), {
    start: "2026-12-04",
    due: "2026-12-12",
  });
  assert.equal(shiftProjectMilestone({ start: "2026-12-01", due: "2026-12-12" }, "finish", "2026-11-30"), null);
  assert.deepEqual(shiftRange({ start: "2026-12-02", due: "2026-12-05" }, "move", 3), {
    start: "2026-12-05",
    due: "2026-12-08",
  });
});

test("month length and clipping cover leap February and a year boundary", () => {
  assert.equal(monthLength(2026, 1), 28);
  assert.equal(monthLength(2028, 1), 29);
  assert.equal(monthLength(2026, 11), 31);
  const clipped = clipToMonth({ start: "2026-12-28", due: "2027-01-04" }, 2027, 0);
  assert.equal(clipped?.startDay, 1);
  assert.equal(clipped?.dueDay, 4);
  assert.equal(clipped?.realStartInside, false);
  assert.equal(clipped?.realDueInside, true);
  assert.equal(clipToMonth({ start: "2026-11-01", due: "2026-11-02" }, 2026, 11), null);
});
