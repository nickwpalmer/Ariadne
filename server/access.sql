-- Supabase only. This role has no password and cannot initiate a session.
create role ariadne_runtime nologin noinherit nobypassrls;
revoke all on schema ariadne from anon, authenticated, service_role;
revoke all on ariadne.items from anon, authenticated, service_role;
grant usage on schema ariadne to ariadne_runtime;
grant select, insert, update on ariadne.items to ariadne_runtime;
create policy owner_server on ariadne.items for all to ariadne_runtime using (true) with check (true);
