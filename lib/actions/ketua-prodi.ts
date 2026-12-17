"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { notifyPengajuan } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  fieldErrorsFrom,
  postgresUuidPattern,
} from "@/lib/validators/common";

export type KetuaProdiReviewResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const reviewSchema = z
  .object({
    pengajuan_id: z
      .string()
      .regex(postgresUuidPattern, "Pengajuan tidak valid."),
    action: z.enum(["terima", "tolak"]),
    alasan: z.string().trim().max(1000, "Alasan terlalu panjang.").optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === "tolak" && !data.alasan) {
      ctx.addIssue({
        code: "custom",
        path: ["alasan"],
        message: "Alasan penolakan wajib diisi.",
      });
    }
  });

export async function reviewPengajuanKetuaProdiAction(
  input: unknown,
): Promise<KetuaProdiReviewResult> {
  const parsed = reviewSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali keputusan pengajuan.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi tidak valid. Silakan masuk lagi." };
  }

  const admin = createAdminClient();
  const [profileResult, guruResult] = await Promise.all([
    admin
      .from("pengguna")
      .select("peran, aktif")
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("guru")
      .select("ketua_prodi, jurusan:jurusan_id(kode)")
      .eq("pengguna_id", user.id)
      .maybeSingle(),
  ]);

  if (profileResult.error || guruResult.error) {
    return { ok: false, message: "Hak akses Ketua Prodi belum dapat diperiksa." };
  }

  if (
    !profileResult.data?.aktif ||
    profileResult.data.peran !== "guru" ||
    !guruResult.data?.ketua_prodi ||
    !["RPL", "DKV"].includes(
      guruResult.data.jurusan?.kode?.toUpperCase() ?? "",
    )
  ) {
    return { ok: false, message: "Anda tidak berwenang memutus pengajuan." };
  }

  const { data, error } = await supabase.rpc("review_pengajuan_ketua_prodi", {
    p_pengajuan_id: parsed.data.pengajuan_id,
    p_tindakan: parsed.data.action,
    p_alasan: parsed.data.alasan?.trim() || null,
  });

  if (error || !data?.length) {
    return {
      ok: false,
      message:
        "Pengajuan belum dapat diproses. Muat ulang halaman dan pastikan pengajuan masih menunggu keputusan.",
    };
  }

  const result = data[0];
  const approved = result.status === "pengajuan_terbit";

  if (approved && (!result.nomor_izin || !result.nomor_pengajuan)) {
    return {
      ok: false,
      message:
        "Pengajuan berubah status, tetapi nomor kedua surat belum tersedia. Hubungi admin sekolah.",
    };
  }

  await notifyPengajuan(
    parsed.data.pengajuan_id,
    { siswa: "/siswa/pengajuan", ortu: "/ortu" },
    approved
      ? {
          judul: "Pengajuan PKL disetujui",
          pesan: `Surat Izin Orang Tua nomor ${result.nomor_izin} dan Surat Pengajuan nomor ${result.nomor_pengajuan} sudah terbit.`,
        }
      : {
          judul: "Pengajuan PKL ditolak",
          pesan: `Pengajuan PKL ditolak: ${parsed.data.alasan?.trim()}`,
        },
  );

  revalidatePath("/guru");
  revalidatePath("/guru/pengajuan");
  revalidatePath("/admin");
  revalidatePath("/admin/pengajuan");
  revalidatePath("/siswa");
  revalidatePath("/siswa/pengajuan");
  revalidatePath("/siswa/surat");
  revalidatePath("/ortu");
  revalidatePath("/ortu/surat");

  return {
    ok: true,
    message: approved
      ? "Pengajuan disetujui. Surat Izin Orang Tua dan Surat Pengajuan sudah terbit."
      : "Pengajuan ditolak. Siswa dapat mengajukan tempat PKL yang baru.",
  };
}
