WITH legacy_numbers AS (
  SELECT
    id,
    nomor,
    (regexp_match(nomor, '^([0-9]+)/PENGAJUAN/([0-9]{4})$'))[1] AS sequence_number,
    COALESCE(
      tanggal_terbit,
      (created_at AT TIME ZONE 'Asia/Jakarta')::date
    ) AS issued_date
  FROM public.surat
  WHERE jenis = 'pengajuan'
    AND nomor ~ '^([0-9]+)/PENGAJUAN/([0-9]{4})$'
),
formatted_numbers AS (
  SELECT
    id,
    LPAD(sequence_number, 3, '0')
      || '/Ajuan/PKL/SMK-IT/As-Syifa/'
      || (ARRAY[
        'I', 'II', 'III', 'IV', 'V', 'VI',
        'VII', 'VIII', 'IX', 'X', 'XI', 'XII'
      ])[EXTRACT(MONTH FROM issued_date)::integer]
      || '/'
      || TO_CHAR(issued_date, 'YYYY') AS nomor_baru
  FROM legacy_numbers
)
UPDATE public.surat AS surat
SET nomor = formatted_numbers.nomor_baru
FROM formatted_numbers
WHERE surat.id = formatted_numbers.id;
