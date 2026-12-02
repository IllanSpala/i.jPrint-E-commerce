begin;

-- =====================================================================
-- CRE Gerencial (IJ 3D) — Schema isolado com prefixo cre_
-- Acesso exclusivo de administradores via public.sou_admin()
-- =====================================================================

create table if not exists public.cre_filamentos (
  id text primary key,
  marca text not null default '',
  material text not null default 'PLA',
  cor text not null default '',
  hex text,
  preco_rolo numeric not null default 0,
  quantidade_rolos integer not null default 0,
  quantidade_comprada integer not null default 1,
  peso_inicial numeric not null default 1,
  status text not null default 'Ativo',
  caminho_foto text,
  data_compra text,
  compra_versao integer not null default 1,
  criado_em text,
  extra jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.cre_filamentos enable row level security;
revoke all on public.cre_filamentos from public, anon;
grant select, insert, update, delete on public.cre_filamentos to authenticated;
grant all on public.cre_filamentos to service_role;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'cre_filamentos' and policyname = 'cre_filamentos_admin_all'
  ) then
    create policy cre_filamentos_admin_all
      on public.cre_filamentos
      for all
      to authenticated
      using ((select public.sou_admin()))
      with check ((select public.sou_admin()));
  end if;
end $$;

create table if not exists public.cre_records (
  store text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (store, id)
);

create index if not exists cre_records_store_idx on public.cre_records (store);

alter table public.cre_records enable row level security;
revoke all on public.cre_records from public, anon;
grant select, insert, update, delete on public.cre_records to authenticated;
grant all on public.cre_records to service_role;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'cre_records' and policyname = 'cre_records_admin_all'
  ) then
    create policy cre_records_admin_all
      on public.cre_records
      for all
      to authenticated
      using ((select public.sou_admin()))
      with check ((select public.sou_admin()));
  end if;
end $$;

-- Bucket privado para fotos e recortes do CRE (filamentos, almoxarifado, orçamentos)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cre-media',
  'cre-media',
  false,
  10485760,
  array['image/webp', 'image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = excluded.allowed_mime_types;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'cre_media_admin_select'
  ) then
    create policy cre_media_admin_select
      on storage.objects for select to authenticated
      using (bucket_id = 'cre-media' and (select public.sou_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'cre_media_admin_insert'
  ) then
    create policy cre_media_admin_insert
      on storage.objects for insert to authenticated
      with check (bucket_id = 'cre-media' and (select public.sou_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'cre_media_admin_update'
  ) then
    create policy cre_media_admin_update
      on storage.objects for update to authenticated
      using (bucket_id = 'cre-media' and (select public.sou_admin()))
      with check (bucket_id = 'cre-media' and (select public.sou_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'cre_media_admin_delete'
  ) then
    create policy cre_media_admin_delete
      on storage.objects for delete to authenticated
      using (bucket_id = 'cre-media' and (select public.sou_admin()));
  end if;
end $$;

commit;
