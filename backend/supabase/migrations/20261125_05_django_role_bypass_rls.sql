-- UP: Django pooler role must see app tables after 20261124_04 enabled RLS with no policies.
-- Table owners / superusers bypass RLS; `memento_django` does not unless BYPASSRLS is set.
-- DOWN: ALTER ROLE memento_django NOBYPASSRLS; (only if role exists)

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'memento_django') then
    execute 'alter role memento_django bypassrls';
  end if;
end $$;
