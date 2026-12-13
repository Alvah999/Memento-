import assert from "node:assert/strict";
import { test } from "node:test";
import { deadlineInfo, orderedMyWork } from "./dashboardPriority.ts";
const today = "2026-12-13";
test("deadline thresholds, including today and exactly three days", () => {
  for (const [due, urgency, days] of [
    ["2026-12-12","urgent",-1], ["2026-12-13","urgent",0],
    ["2026-12-14","watch",1], ["2026-12-16","watch",3],
    ["2026-12-17","normal",4], [null,"undated",null],
    ["2026-02-30","undated",null], ["garbage","undated",null]
  ]) assert.deepEqual(deadlineInfo(due,today), {urgency,days});
});
test("sort deadline first regardless of lifecycle, skip done and archived, dedupe, undated last", () => {
  const rows = [
    {id:"a",status:"todo",due_date:"2026-12-20"},
    {id:"b",status:"in_progress",due_date:"2026-12-12"},
    {id:"b",status:"in_progress",due_date:"2026-12-12"},
    {id:"c",status:"done",due_date:"2026-12-01"},
    {id:"d",status:"in_review",due_date:"2026-12-13"},
    {id:"e",status:"revision",due_date:"2026-12-15"},
    {id:"f",status:"todo",due_date:null},
    {id:"g",status:"todo",due_date:"2026-12-01",archived:true},
    {id:"h",status:"todo",due_date:"2026-12-13"}
  ];
  const before = JSON.stringify(rows);
  assert.deepEqual(orderedMyWork(rows,today).map(x=>x.id),["b","d","h","e","a","f"]);
  assert.equal(JSON.stringify(rows),before);
});
test("calendar change, month rollover and leap day", () => {
  assert.equal(deadlineInfo("2027-01-01","2026-12-31").days,1);
  assert.equal(deadlineInfo("2028-03-01","2028-02-28").days,2);
  assert.equal(deadlineInfo("2026-12-14","2026-12-14").urgency,"urgent");
});
