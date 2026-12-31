-- Private schema, never exposed through PostgREST. Run as the database owner.
create schema if not exists ariadne;
revoke all on schema ariadne from public;
create table if not exists ariadne.items (
  collection text not null,
  id text not null check(length(id)>0),
  data jsonb not null check(jsonb_typeof(data)='object'),
  revision bigint not null default 1,
  changed_at timestamptz not null default now(),
  archived boolean not null default false,
  primary key(collection,id)
);
alter table ariadne.items enable row level security;
revoke all on ariadne.items from public;
create index if not exists tasks_by_goal on ariadne.items ((data->>'goal_id')) where collection='tasks' and not archived;
create unique index if not exists unique_checkin on ariadne.items ((data->>'kind'),(data->>'day')) where collection='checkins' and not archived and data->>'kind' in ('morning','night');
