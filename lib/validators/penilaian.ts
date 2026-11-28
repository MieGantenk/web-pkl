import { z } from "zod";

import { postgresUuidPattern } from "@/lib/validators/common";

const scorePattern =
  /^(?:100(?:\.0{1,2})?|(?:0|[1-9]\d?)(?:\.\d{1,2})?)$/;

export const penilaianFormSchema = z.object({
  nilai: z
    .string()
    .trim()
    .regex(scorePattern, "Masukkan nilai 0–100, maksimal dua angka desimal."),
  catatan: z
    .string()
    .max(2000, "Catatan maksimal 2.000 karakter.")
    .trim(),
});

export const savePenilaianSchema = penilaianFormSchema.extend({
  pengajuanId: z
    .string()
    .regex(postgresUuidPattern, "Pengajuan PKL tidak valid."),
  siswaId: z.string().regex(postgresUuidPattern, "Siswa tidak valid."),
});

export type PenilaianFormInput = z.input<typeof penilaianFormSchema>;
