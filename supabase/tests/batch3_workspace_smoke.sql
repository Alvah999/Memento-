-- Run as the database owner on the isolated Supabase stack after Batch 3.
do $$
declare
  task_rules jsonb := '{"overduePenalty":4,"positiveImpact":7,"negativeImpact":-3}';
  attendance_rules jsonb := '{"lateBlockMinutes":10,"latePenalty":-5,"absencePenalty":-50,
    "weekendWorkBonus":10,"holidayWorkBonus":15,"overtimeBonusPerHour":5,
    "flexibleShiftNeutralizeLate":false}';
  tasks jsonb := '[{"lead":"Ada","deadline":"2020-01-01","status":"In Progress","subtasks":[
    {"assignee":"Ada","status":"In Progress","date":"2020-01-01"},
    {"assignee":"Ben","status":"Published","date":"2026-08-20"}],"workReports":[
    {"staffName":"Ada","rating":"positive"},{"staffName":"Ada","rating":"-"},{"staffName":"Ben","rating":"positive"}]}]';
  days jsonb := '[{"lateMinutes":19,"weekendWork":true,"overtimeMin":30},
    {"lateMinutes":0,"holidayWork":true,"overtimeMin":0}]';
  score jsonb;
begin
  score := public.ventura_task_kpi('Ada',tasks,'2026-08-25',task_rules);
  if not score @> '{"score":0,"overdueCount":1,"overdueDeduction":-4,"positiveReports":1,"negativeReports":1}' then
    raise exception 'Ventura lead fixture mismatch: %',score;
  end if;
  score := public.ventura_task_kpi('Ben',tasks,'2026-08-25',task_rules);
  if not score @> '{"score":7,"supportCount":1,"overdueCount":0}' then
    raise exception 'Ventura support fixture mismatch: %',score;
  end if;
  score := public.ventura_attendance_kpi(days,1,attendance_rules);
  if not score @> '{"score":-27.5,"lateBlocks":1,"absentDays":1,"weekendDays":1,"holidayDays":1,"overtimeMin":30}' then
    raise exception 'Attendance formula mismatch: %',score;
  end if;
  if has_function_privilege('anon','public.rpc_workspace_directory()','execute')
    or has_function_privilege('anon','public.rpc_attendance_clock(uuid,text,double precision,double precision,double precision)','execute')
    or has_table_privilege('authenticated','public.purchase_requests','UPDATE')
    or has_table_privilege('authenticated','public.equipment_booking_items','INSERT')
    or has_table_privilege('authenticated','public.attendance_locations','SELECT')
    or not exists (select 1 from storage.buckets where id = 'finance-evidence' and not public) then
    raise exception 'Unexpected Batch 3 authorization grant or receipt bucket visibility';
  end if;
end;
$$;
