import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultWorkspaceFilters as defaults,filterWorkspace} from "../frontend/src/components/WorkspaceFilterModel.ts";
const records=[
 {id:"p",kind:"project",title:"Blush",status:"in_progress",start:"2026-12-01",due:"2026-12-14",brand:"blush",employeeIds:["a"]},
 {id:"t",kind:"task",title:"Design",status:"in_review",projectId:"p",start:"2026-12-10",due:"2026-12-13",brand:"blush",employeeIds:["a","b"]},
 {id:"f",kind:"task",title:"Done",status:"done",due:"2026-12-11",brand:"blush"},
 {id:"a",kind:"project",title:"Archived",status:"planned",archived:true,due:"2026-12-12"},
 {id:"u",kind:"task",title:"Undated",status:"todo"},
 {id:"pa",kind:"task",title:"Archived parent",status:"todo",parentArchived:true},
];
const ids=(filter={})=>filterWorkspace(records,{...defaults,...filter}).map(r=>r.id);
test("default visibility and deadline sort",()=>assert.deepEqual(ids(),["t","p","u"]));
test("show completed and archive independently",()=>{assert.deepEqual(ids({completed:true}),["f","t","p","u"]);assert.deepEqual(ids({archived:true}),["a","t","p","pa","u"])});
test("inclusive overlap range",()=>{assert.deepEqual(ids({from:"2026-12-13",to:"2026-12-13"}),["t","p"]);assert.deepEqual(ids({from:"2026-12-15"}),[])});
test("shared assignee and brand",()=>assert.deepEqual(ids({employee:"b",brand:"blush"}),["t"]));
test("name and canonical status",()=>assert.deepEqual(ids({query:"DES",status:"reviewing",kind:"task"}),["t"]));
test("filters never mutate original inputs",()=>{const copy=JSON.stringify(records);ids({sort:"name",completed:true});assert.equal(JSON.stringify(records),copy)});
