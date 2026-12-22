CREATE OR REPLACE FUNCTION public.sync_initial_letters_after_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tahun integer := extract(year from (now() at time zone 'Asia/Jakarta'))::integer;
  v_bulan integer := extract(month from (now() at time zone 'Asia/Jakarta'))::integer;
  v_tanggal date := (now() at time zone 'Asia/Jakarta')::date;
  v_format text;
  v_urutan integer;
  v_romawi text;
  v_dibuat_oleh uuid;
  v_existing_pengajuan_nomor text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'pengajuan_terbit'::public.status_pengajuan THEN
    RETURN NEW;
  END IF;

  SELECT format_nomor_surat
  INTO v_format
  FROM public.pengaturan_sekolah
  WHERE id = 1;

  v_format := coalesce(nullif(v_format, ''), '{nomor}/{kode}/{tahun}');
  v_romawi := (ARRAY[
    'I', 'II', 'III', 'IV', 'V', 'VI',
    'VII', 'VIII', 'IX', 'X', 'XI', 'XII'
  ])[v_bulan];
  v_dibuat_oleh := coalesce(NEW.diverifikasi_oleh, NEW.dibuat_oleh);

  SELECT nomor
  INTO v_existing_pengajuan_nomor
  FROM public.surat
  WHERE pengajuan_id = NEW.id
    AND jenis = 'pengajuan'
    AND status = 'terbit'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_existing_pengajuan_nomor ~ '^([0-9]+)/PENGAJUAN/([0-9]{4})$' THEN
    UPDATE public.surat
    SET nomor =
      lpad((regexp_match(v_existing_pengajuan_nomor, '^([0-9]+)/PENGAJUAN/([0-9]{4})$'))[1], 3, '0')
      || '/Ajuan/PKL/SMK-IT/As-Syifa/'
      || v_romawi
      || '/'
      || v_tahun::text
    WHERE pengajuan_id = NEW.id
      AND jenis = 'pengajuan'
      AND nomor = v_existing_pengajuan_nomor;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.surat
    WHERE pengajuan_id = NEW.id
      AND jenis = 'izin_orang_tua'
      AND status = 'terbit'
  ) THEN
    INSERT INTO public.penomoran_surat (jenis, tahun, urutan_terakhir)
    VALUES ('izin_orang_tua', v_tahun, 1)
    ON CONFLICT (jenis, tahun) DO UPDATE
      SET urutan_terakhir = public.penomoran_surat.urutan_terakhir + 1,
          updated_at = now()
    RETURNING urutan_terakhir INTO v_urutan;

    INSERT INTO public.surat (
      pengajuan_id, jenis, nomor, tanggal_terbit, status, dibuat_oleh
    )
    VALUES (
      NEW.id,
      'izin_orang_tua',
      replace(
        replace(
          replace(v_format, '{nomor}', lpad(v_urutan::text, 3, '0')),
          '{kode}',
          'IZIN'
        ),
        '{tahun}',
        v_tahun::text
      ),
      v_tanggal,
      'terbit',
      v_dibuat_oleh
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.surat
    WHERE pengajuan_id = NEW.id
      AND jenis = 'pengajuan'
      AND status = 'terbit'
  ) THEN
    INSERT INTO public.penomoran_surat (jenis, tahun, urutan_terakhir)
    VALUES ('pengajuan', v_tahun, 1)
    ON CONFLICT (jenis, tahun) DO UPDATE
      SET urutan_terakhir = public.penomoran_surat.urutan_terakhir + 1,
          updated_at = now()
    RETURNING urutan_terakhir INTO v_urutan;

    INSERT INTO public.surat (
      pengajuan_id, jenis, nomor, tanggal_terbit, status, dibuat_oleh
    )
    VALUES (
      NEW.id,
      'pengajuan',
      lpad(v_urutan::text, 3, '0')
        || '/Ajuan/PKL/SMK-IT/As-Syifa/'
        || v_romawi
        || '/'
        || v_tahun::text,
      v_tanggal,
      'terbit',
      v_dibuat_oleh
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_initial_letters_after_approval
ON public.pengajuan_pkl;

CREATE TRIGGER sync_initial_letters_after_approval
AFTER INSERT OR UPDATE OF status
ON public.pengajuan_pkl
FOR EACH ROW
EXECUTE FUNCTION public.sync_initial_letters_after_approval();

REVOKE ALL ON FUNCTION public.sync_initial_letters_after_approval()
FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_initial_letters_after_approval()
TO service_role;

WITH legacy_numbers AS (
  SELECT
    id,
    nomor,
    (regexp_match(nomor, '^([0-9]+)/PENGAJUAN/([0-9]{4})$'))[1] AS sequence_number,
    COALESCE(tanggal_terbit, (created_at AT TIME ZONE 'Asia/Jakarta')::date) AS issued_date
  FROM public.surat
  WHERE jenis = 'pengajuan'
    AND nomor ~ '^([0-9]+)/PENGAJUAN/([0-9]{4})$'
)
UPDATE public.surat AS surat
SET nomor =
  lpad(sequence_number, 3, '0')
  || '/Ajuan/PKL/SMK-IT/As-Syifa/'
  || (ARRAY[
    'I', 'II', 'III', 'IV', 'V', 'VI',
    'VII', 'VIII', 'IX', 'X', 'XI', 'XII'
  ])[extract(month from issued_date)::integer]
  || '/'
  || to_char(issued_date, 'YYYY')
FROM legacy_numbers
WHERE surat.id = legacy_numbers.id;
