create index attendance_location_expiry_idx on public.attendance_locations(expires_at);

create function public.purge_expired_attendance_locations()
returns void language sql security definer set search_path = ''
as $$
  delete from public.attendance_locations where expires_at <= now();
$$;
revoke all on function public.purge_expired_attendance_locations() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'mementos-attendance-location-expiry', '*/15 * * * *',
      $job$select public.purge_expired_attendance_locations()$job$
    );
  end if;
end;
$$;

create function public.validate_attendance_policy_config()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.retention_days is not null then
    if new.geofence is null or not exists (select 1 from pg_extension where extname = 'pg_cron') then
      raise exception 'location_retention_unavailable' using errcode = '22023';
    end if;
    if not exists (select 1 from cron.job where jobname = 'mementos-attendance-location-expiry' and active) then
      raise exception 'location_retention_unavailable' using errcode = '22023';
    end if;
  end if;
  if new.kpi_rules is not null and (
    jsonb_typeof(new.kpi_rules) is distinct from 'object' or exists (
      select 1 from unnest(array['overduePenalty','positiveImpact','negativeImpact','lateBlockMinutes','latePenalty',
        'absencePenalty','weekendWorkBonus','holidayWorkBonus','overtimeBonusPerHour']) k
      where jsonb_typeof(new.kpi_rules->k) is distinct from 'number'
    ) or exists (
      select 1 from unnest(array['flexibleShiftEnabled','flexibleShiftNeutralizeLate']) k
      where jsonb_typeof(new.kpi_rules->k) is distinct from 'boolean'
    ) or (new.kpi_rules->>'lateBlockMinutes')::numeric < 1
  ) then raise exception 'kpi_rules_incomplete' using errcode = '22023'; end if;
  return new;
end;
$$;
create trigger attendance_policy_validated before insert or update on public.attendance_policies
for each row execute function public.validate_attendance_policy_config();
revoke all on function public.validate_attendance_policy_config() from public, anon, authenticated;
