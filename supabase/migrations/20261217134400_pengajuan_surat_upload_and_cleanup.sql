ALTER TYPE public."jenis_dokumen"
  ADD VALUE IF NOT EXISTS 'surat_pengajuan_unggah';

DO $$
DECLARE
  target_student_id uuid;
BEGIN
  SELECT id
  INTO target_student_id
  FROM public."siswa"
  WHERE nis = '252607029'
  LIMIT 1;

  IF target_student_id IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM public."pengajuan_anggota"
  WHERE siswa_id = target_student_id;
END;
$$;
