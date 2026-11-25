-- Django owns auth/API. Block Supabase Data API (anon/authenticated) from public app tables.
-- Table owners (migration role / postgres) bypass RLS; Django keeps full access via SUPABASE_DB_URL.

REVOKE ALL ON SCHEMA public FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

ALTER TABLE public.auth_group ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_group_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.django_content_type ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.django_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_user_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_user_user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_loginattempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_registrationrequest ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_department ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_employeeprofile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_brand ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_brandmember ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_clientbrand ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_project ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_projectmember ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_taskcontributor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_checklistitem ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_comment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_attachment_shared_with ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_readcursor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_calendarevent ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_projectfinance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_ledgerentry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_clientfeedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_auditlog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_holiday ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_backuprecord ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.django_admin_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_permission ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.django_migrations ENABLE ROW LEVEL SECURITY;
