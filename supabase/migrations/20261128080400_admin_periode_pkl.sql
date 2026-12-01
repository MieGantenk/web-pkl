alter table public.siswa
  add column periode_id uuid
  references public.periode_pkl (id)
  on delete set null;

create index siswa_periode_id_idx on public.siswa (periode_id);

create or replace function public.admin_set_siswa_periode(
  p_periode_id uuid,
  p_kelas text default null,
  p_siswa_id uuid default null,
  p_assign boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected integer;
  conflicting integer;
begin
  if (p_kelas is null) = (p_siswa_id is null) then
    raise exception 'Pilih satu kelas atau satu siswa.';
  end if;

  if not exists (
    select 1 from public.periode_pkl where id = p_periode_id
  ) then
    raise exception 'Periode PKL tidak ditemukan.';
  end if;

  if p_assign then
    select count(*)
      into conflicting
      from public.siswa
      where periode_id is not null
        and periode_id <> p_periode_id
        and (
          (p_kelas is not null and kelas = p_kelas)
          or (p_siswa_id is not null and id = p_siswa_id)
        );

    if conflicting > 0 then
      raise exception 'Sebagian siswa sudah masuk periode lain.';
    end if;

    update public.siswa
      set periode_id = p_periode_id
      where periode_id is distinct from p_periode_id
        and (
          (p_kelas is not null and kelas = p_kelas)
          or (p_siswa_id is not null and id = p_siswa_id)
        );
  else
    update public.siswa
      set periode_id = null
      where periode_id = p_periode_id
        and (
          (p_kelas is not null and kelas = p_kelas)
          or (p_siswa_id is not null and id = p_siswa_id)
        );
  end if;

  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.admin_set_siswa_periode(uuid, text, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_set_siswa_periode(uuid, text, uuid, boolean)
  to service_role;
