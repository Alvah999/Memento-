-- Synthetic seed only — never load real company data.
-- Requires Auth users to be created separately (or via Edge admin) before memberships.
-- Local/demo: prefer Django `seed_demo` until Auth cutover.

-- Placeholder org for empty Seoul projects (safe to re-run).
insert into public.organizations (id, name, slug, timezone, currency, language, primary_color)
values (
  '00000000-0000-4000-8000-000000000001',
  'MEMENTO Demo Org',
  'memento-demo',
  'Asia/Ulaanbaatar',
  'MNT',
  'mn',
  '#7148D8'
)
on conflict (slug) do nothing;

-- Brands (UUID-stable for frontend filters). Profiles/memberships omitted until Auth users exist.
insert into public.brands (id, organization_id, name, status, color)
select v.id, o.id, v.name, 'active', v.color
from public.organizations o
cross join (values
  ('10000000-0000-4000-8000-000000000001'::uuid, 'BLUSH', '#7148D8'),
  ('10000000-0000-4000-8000-000000000002'::uuid, 'MOGUL', '#5B3BB5'),
  ('10000000-0000-4000-8000-000000000003'::uuid, 'MOGUL+', '#9B7FE8'),
  ('10000000-0000-4000-8000-000000000004'::uuid, 'VENTURA', '#C4A8FF'),
  ('10000000-0000-4000-8000-000000000005'::uuid, 'VIRTU', '#3D2A8C')
) as v(id, name, color)
where o.slug = 'memento-demo'
on conflict (id) do nothing;
