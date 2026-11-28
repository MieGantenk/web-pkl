import { z } from "zod";

export const periodeFormSchema = z
  .object({
    nama: z
      .string()
      .trim()
      .min(1, "Nama periode wajib diisi.")
      .max(100, "Nama periode maksimal 100 karakter."),
    tahun_ajaran: z
      .string()
      .trim()
      .min(1, "Tahun ajaran wajib diisi.")
      .max(20, "Tahun ajaran maksimal 20 karakter."),
    tanggal_mulai: z.string().date("Tanggal keberangkatan wajib diisi."),
    tanggal_selesai: z.string().date("Tanggal penarikan wajib diisi."),
    aktif: z.boolean(),
  })
  .refine((value) => value.tanggal_mulai < value.tanggal_selesai, {
    path: ["tanggal_selesai"],
    message: "Tanggal penarikan harus setelah tanggal keberangkatan.",
  });

export type PeriodeFormInput = z.infer<typeof periodeFormSchema>;
