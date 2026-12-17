alter table public.guru
  add column ketua_prodi boolean not null default false;

create unique index guru_satu_ketua_prodi_per_jurusan_idx
  on public.guru (jurusan_id)
  where ketua_prodi;

create or replace function public.is_ketua_prodi()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.guru g
    join public.jurusan j on j.id = g.jurusan_id
    join public.pengguna u on u.id = g.pengguna_id
    where g.pengguna_id = auth.uid()
      and g.ketua_prodi
      and u.peran = 'guru'
      and u.aktif
      and upper(j.kode) in ('RPL', 'DKV')
  );
$$;

create or replace function public.validate_ketua_prodi_jurusan()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.jurusan_id is distinct from old.jurusan_id then
    new.ketua_prodi := false;
  end if;

  if new.ketua_prodi and not exists (
    select 1 from public.jurusan j
    where j.id = new.jurusan_id
      and upper(j.kode) in ('RPL', 'DKV')
  ) then
    raise exception 'Ketua Prodi hanya dapat ditetapkan untuk jurusan RPL atau DKV.';
  end if;

  return new;
end;
$$;

create trigger guru_validate_ketua_prodi_jurusan
before insert or update of jurusan_id, ketua_prodi on public.guru
for each row execute function public.validate_ketua_prodi_jurusan();

create or replace function public.set_ketua_prodi(
  p_guru_id uuid,
  p_jadikan boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jurusan_id uuid;
  v_ketua_lama uuid;
begin
  if not public.is_admin() then
    raise exception 'Anda tidak berwenang.';
  end if;

  select g.jurusan_id
    into v_jurusan_id
  from public.guru g
  join public.jurusan j on j.id = g.jurusan_id
  where g.id = p_guru_id
    and upper(j.kode) in ('RPL', 'DKV')
  for update of g;

  if not found then
    raise exception 'Guru harus terdaftar pada jurusan RPL atau DKV.';
  end if;

  if p_jadikan and not exists (
    select 1
    from public.guru g
    join public.pengguna u on u.id = g.pengguna_id
    where g.id = p_guru_id
      and u.peran = 'guru'
      and u.aktif
  ) then
    raise exception 'Ketua Prodi harus memiliki akun guru aktif.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_jurusan_id::text, 0));

  if p_jadikan then
    select id
      into v_ketua_lama
    from public.guru
    where jurusan_id = v_jurusan_id
      and ketua_prodi
      and id <> p_guru_id
    for update;

    update public.guru
    set ketua_prodi = false, updated_at = now()
    where jurusan_id = v_jurusan_id
      and ketua_prodi
      and id <> p_guru_id;
  end if;

  update public.guru
  set ketua_prodi = p_jadikan, updated_at = now()
  where id = p_guru_id;

  insert into public.log_aktivitas (pengguna_id, aksi, entitas, entitas_id, detail)
  values (
    auth.uid(),
    case when p_jadikan then 'set_ketua_prodi' else 'unset_ketua_prodi' end,
    'guru',
    p_guru_id,
    jsonb_build_object(
      'jurusan_id', v_jurusan_id,
      'ketua_lama_id', v_ketua_lama,
      'ditetapkan', p_jadikan
    )
  );
end;
$$;

create or replace function public.can_view_pengajuan(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
    or exists (
      select 1
      from public.pengajuan_anggota pa
      join public.siswa s on s.id = pa.siswa_id
      where pa.pengajuan_id = target and s.pengguna_id = auth.uid()
    )
    or exists (
      select 1 from public.pengajuan_pkl p
      where p.id = target and p.guru_pembimbing_id = public.current_guru_id()
    )
    or exists (
      select 1
      from public.pengajuan_pkl p
      join public.instruktur i on i.pengguna_id = auth.uid()
      where p.id = target
        and (p.instruktur_id = i.id or p.pembimbing_id = i.id)
    )
    or exists (
      select 1
      from public.pengajuan_anggota pa
      join public.orang_tua_siswa os on os.siswa_id = pa.siswa_id
      where pa.pengajuan_id = target and os.pengguna_id = auth.uid()
    )
    or (
      public.is_ketua_prodi()
      and exists (
        select 1
        from public.pengajuan_pkl p
        join public.siswa s on s.pengguna_id = p.dibuat_oleh
        join public.guru g on g.jurusan_id = s.jurusan_id
        where p.id = target
          and p.status in ('diajukan', 'izin_ortu_terbit', 'izin_ortu_diunggah')
          and g.pengguna_id = auth.uid()
          and g.ketua_prodi
      )
    );
$$;

create or replace function public.review_pengajuan_ketua_prodi(
  p_pengajuan_id uuid,
  p_tindakan text,
  p_alasan text default null
)
returns table (
  status public.status_pengajuan,
  nomor_izin text,
  nomor_pengajuan text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.status_pengajuan;
  v_jurusan_siswa uuid;
  v_jurusan_ketua uuid;
  v_alasan text := nullif(btrim(p_alasan), '');
  v_format text;
  v_tahun integer := extract(year from (now() at time zone 'Asia/Jakarta'))::integer;
  v_tanggal date := (now() at time zone 'Asia/Jakarta')::date;
  v_urutan integer;
  v_izin_id uuid;
  v_pengajuan_id uuid;
  v_nomor_izin text;
  v_nomor_pengajuan text;
begin
  if not public.is_ketua_prodi() then
    raise exception 'Anda tidak berwenang.';
  end if;

  if p_tindakan is null or p_tindakan not in ('terima', 'tolak') then
    raise exception 'Tindakan pengajuan tidak valid.';
  end if;

  if p_tindakan = 'tolak' and (v_alasan is null or length(v_alasan) > 1000) then
    raise exception 'Alasan penolakan wajib diisi dan maksimal 1000 karakter.';
  end if;

  select g.jurusan_id
    into v_jurusan_ketua
  from public.guru g
  join public.jurusan j on j.id = g.jurusan_id
  join public.pengguna u on u.id = g.pengguna_id
  where g.pengguna_id = auth.uid()
    and g.ketua_prodi
    and u.peran = 'guru'
    and u.aktif
    and upper(j.kode) in ('RPL', 'DKV')
  for update of g;

  if not found then
    raise exception 'Anda tidak lagi ditetapkan sebagai Ketua Prodi.';
  end if;

  select p.status, s.jurusan_id
    into v_status, v_jurusan_siswa
  from public.pengajuan_pkl p
  join public.siswa s on s.pengguna_id = p.dibuat_oleh
  where p.id = p_pengajuan_id
  for update of p;

  if not found then
    raise exception 'Pengajuan tidak ditemukan.';
  end if;

  if v_jurusan_siswa is distinct from v_jurusan_ketua then
    raise exception 'Pengajuan ini bukan milik jurusan Anda.';
  end if;

  if v_status not in ('diajukan', 'izin_ortu_terbit', 'izin_ortu_diunggah') then
    raise exception 'Pengajuan sudah diproses atau berubah status.';
  end if;

  if p_tindakan = 'tolak' then
    update public.pengajuan_pkl
    set status = 'ditolak',
        alasan_penolakan = v_alasan,
        diverifikasi_oleh = auth.uid(),
        diverifikasi_pada = now(),
        updated_at = now()
    where id = p_pengajuan_id;

    insert into public.log_aktivitas (pengguna_id, aksi, entitas, entitas_id, detail)
    values (
      auth.uid(),
      'reject_pengajuan',
      'pengajuan_pkl',
      p_pengajuan_id,
      jsonb_build_object('alasan', v_alasan, 'peran', 'ketua_prodi')
    );

    return query select 'ditolak'::public.status_pengajuan, null::text, null::text;
    return;
  end if;

  select format_nomor_surat
    into v_format
  from public.pengaturan_sekolah
  where id = 1;
  v_format := coalesce(nullif(v_format, ''), '{nomor}/{kode}/{tahun}');

  select s.id, s.nomor
    into v_izin_id, v_nomor_izin
  from public.surat s
  where s.pengajuan_id = p_pengajuan_id
    and s.jenis = 'izin_orang_tua'
    and s.status = 'terbit'
  order by s.created_at desc
  limit 1
  for update;

  if v_izin_id is null then
    insert into public.penomoran_surat (jenis, tahun, urutan_terakhir)
    values ('izin_orang_tua', v_tahun, 1)
    on conflict (jenis, tahun) do update
      set urutan_terakhir = public.penomoran_surat.urutan_terakhir + 1,
          updated_at = now()
    returning urutan_terakhir into v_urutan;

    v_nomor_izin := replace(
      replace(
        replace(v_format, '{nomor}', lpad(v_urutan::text, 3, '0')),
        '{kode}',
        'IZIN'
      ),
      '{tahun}',
      v_tahun::text
    );

    insert into public.surat (
      pengajuan_id, jenis, nomor, tanggal_terbit, status, dibuat_oleh
    )
    values (
      p_pengajuan_id, 'izin_orang_tua', v_nomor_izin, v_tanggal, 'terbit', auth.uid()
    )
    returning id into v_izin_id;

    insert into public.log_aktivitas (pengguna_id, aksi, entitas, entitas_id, detail)
    values (
      auth.uid(),
      'terbit_surat',
      'surat',
      v_izin_id,
      jsonb_build_object('jenis', 'izin_orang_tua', 'nomor', v_nomor_izin, 'otomatis', true)
    );
  end if;

  select s.id, s.nomor
    into v_pengajuan_id, v_nomor_pengajuan
  from public.surat s
  where s.pengajuan_id = p_pengajuan_id
    and s.jenis = 'pengajuan'
    and s.status = 'terbit'
  order by s.created_at desc
  limit 1
  for update;

  if v_pengajuan_id is null then
    insert into public.penomoran_surat (jenis, tahun, urutan_terakhir)
    values ('pengajuan', v_tahun, 1)
    on conflict (jenis, tahun) do update
      set urutan_terakhir = public.penomoran_surat.urutan_terakhir + 1,
          updated_at = now()
    returning urutan_terakhir into v_urutan;

    v_nomor_pengajuan := replace(
      replace(
        replace(v_format, '{nomor}', lpad(v_urutan::text, 3, '0')),
        '{kode}',
        'PENGAJUAN'
      ),
      '{tahun}',
      v_tahun::text
    );

    insert into public.surat (
      pengajuan_id, jenis, nomor, tanggal_terbit, status, dibuat_oleh
    )
    values (
      p_pengajuan_id, 'pengajuan', v_nomor_pengajuan, v_tanggal, 'terbit', auth.uid()
    )
    returning id into v_pengajuan_id;

    insert into public.log_aktivitas (pengguna_id, aksi, entitas, entitas_id, detail)
    values (
      auth.uid(),
      'terbit_surat',
      'surat',
      v_pengajuan_id,
      jsonb_build_object('jenis', 'pengajuan', 'nomor', v_nomor_pengajuan, 'otomatis', true)
    );
  end if;

  update public.pengajuan_pkl
  set status = 'pengajuan_terbit',
      alasan_penolakan = null,
      diverifikasi_oleh = auth.uid(),
      diverifikasi_pada = now(),
      updated_at = now()
  where id = p_pengajuan_id;

  insert into public.log_aktivitas (pengguna_id, aksi, entitas, entitas_id, detail)
  values (
    auth.uid(),
    'approve_pengajuan',
    'pengajuan_pkl',
    p_pengajuan_id,
    jsonb_build_object(
      'peran', 'ketua_prodi',
      'surat_izin', v_izin_id,
      'nomor_surat_izin', v_nomor_izin,
      'surat_pengajuan', v_pengajuan_id,
      'nomor_surat_pengajuan', v_nomor_pengajuan
    )
  );

  return query
  select 'pengajuan_terbit'::public.status_pengajuan,
         coalesce(v_nomor_izin, 'tanpa nomor'),
         coalesce(v_nomor_pengajuan, 'tanpa nomor');
end;
$$;

revoke all on function public.set_ketua_prodi(uuid, boolean) from public;
grant execute on function public.set_ketua_prodi(uuid, boolean) to authenticated;

revoke all on function public.review_pengajuan_ketua_prodi(uuid, text, text) from public;
grant execute on function public.review_pengajuan_ketua_prodi(uuid, text, text) to authenticated;
