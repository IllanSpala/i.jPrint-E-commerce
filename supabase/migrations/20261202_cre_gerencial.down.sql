begin;

drop policy if exists cre_media_admin_select on storage.objects;
drop policy if exists cre_media_admin_insert on storage.objects;
drop policy if exists cre_media_admin_update on storage.objects;
drop policy if exists cre_media_admin_delete on storage.objects;

drop policy if exists cre_records_admin_all on public.cre_records;
drop table if exists public.cre_records;

drop policy if exists cre_filamentos_admin_all on public.cre_filamentos;
drop table if exists public.cre_filamentos;

commit;
