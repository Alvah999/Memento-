import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groupWorkTasks,workStatus,safeProgress,WORK_COLUMNS} from './workModel.ts';
test('status aliases and five distinct columns',()=>{
 assert.equal(new Set(WORK_COLUMNS).size,5);
 assert.deepEqual(['planned','todo','in_progress','review','in_review','revision','done'].map(workStatus),['pending','pending','active','reviewing','reviewing','upgrading','finished']);
 assert.equal(workStatus('unknown'),undefined);
});
test('project hierarchy, deduplication, authorized ungrouped records preserved for caller',()=>{
 const p=[{id:'p1'},{id:'p2'}];const t=[{id:'a',projectId:'p1'},{id:'b',projectId:'p1'},{id:'a',projectId:'p1'},{id:'c',projectId:'p3'}];
 const before=JSON.stringify(t);const {groups,ungrouped}=groupWorkTasks(p,t);
 assert.deepEqual(groups.get('p1').map(x=>x.id),['a','b']);assert.deepEqual(groups.get('p2'),[]);assert.deepEqual(ungrouped.map(x=>x.id),['c']);assert.equal(JSON.stringify(t),before);
});
test('progress unknown is not fake zero, valid progress clamps',()=>{
 assert.equal(safeProgress(null),null);assert.equal(safeProgress(NaN),null);assert.equal(safeProgress(0),0);assert.equal(safeProgress(120),100);assert.equal(safeProgress(42),42);
});
