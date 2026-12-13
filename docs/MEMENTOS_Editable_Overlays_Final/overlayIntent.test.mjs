import assert from "node:assert/strict";
import {test} from "node:test";
import {addProjectTask,toggleSelection,assignmentSelection} from "./overlayIntent.ts";
test("List Add Task opens task-create with exact parent ID",()=>{
 assert.deepEqual(addProjectTask("project-a"),{kind:"task-create",projectId:"project-a"});
 assert.throws(()=>addProjectTask(" "));
});
test("Multi-select deduplicates and toggles without mutating",()=>{
 const before=["a","a","b"];assert.deepEqual(toggleSelection(before,"b"),["a"]);assert.deepEqual(toggleSelection(before,"c"),["a","b","c"]);assert.deepEqual(before,["a","a","b"]);
});
test("Existing primary remains primary if selected, no duplicate collaborators",()=>{
 assert.deepEqual(assignmentSelection("b",["a","b","b"]),{primary:"b",collaborators:["a"]});
 assert.deepEqual(assignmentSelection("b",["a","c"]),{primary:"a",collaborators:["c"]});
 assert.deepEqual(assignmentSelection("b",[]),{primary:"",collaborators:[]});
});
