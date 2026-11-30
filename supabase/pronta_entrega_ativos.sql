begin;
create table if not exists public.pronta_entrega_estados (
  id text primary key,
  ativo boolean not null default true,
  ativo_admin boolean default null,
  constraint pronta_entrega_id check (id like 'pronta-%')
);
alter table public.pronta_entrega_estados drop constraint if exists pronta_entrega_id;
alter table public.pronta_entrega_estados add constraint pronta_entrega_id check (id like 'pronta-%');
comment on column public.pronta_entrega_estados.ativo is 'Disponibilidade em estoque. false mantém a peça visível como esgotada; a visibilidade é definida por prod_ativo no catálogo.';
alter table public.pronta_entrega_estados enable row level security;
revoke all on public.pronta_entrega_estados from anon, authenticated;
grant select on public.pronta_entrega_estados to anon, authenticated;
grant all on public.pronta_entrega_estados to service_role;
drop policy if exists "Leitura de estados da pronta entrega" on public.pronta_entrega_estados;
create policy "Leitura de estados da pronta entrega" on public.pronta_entrega_estados for select to anon, authenticated using (true);
insert into public.pronta_entrega_estados (id, ativo) values
 ('pronta-xenonita', true), ('pronta-jax', true), ('pronta-tony', true), ('pronta-edward', true),
 ('pronta-luffy', false), ('pronta-busto', false), ('pronta-hueforge-harrison', false),
 ('pronta-macca', false), ('pronta-amp', false),
 ('pronta-porta-suco-toy-story', true), ('pronta-conjuntinho-natalino', true)
on conflict (id) do nothing;
commit;
