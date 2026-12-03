"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { assertAdminAction } from "@/lib/actions/admin-guard";
import { notifyPengajuan } from "@/lib/notifications";
import { issueSuratAction } from "@/lib/actions/surat";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  fieldErrorsFrom,
  postgresUuidPattern,
} from "@/lib/validators/common";

export type PengajuanReviewResult =
  | { ok: true; message: string; warning?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const decisionSchema = z
  .object({
    pengajuan_id: z
      .string()
      .regex(postgresUuidPattern, "Pengajuan tidak valid."),
    action: z.enum(["terima", "tolak"]),
    catatan: z.string().trim().max(1000, "Catatan terlalu panjang.").optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === "tolak" && !data.catatan) {
      ctx.addIssue({
        code: "custom",
        path: ["catatan"],
        message: "Alasan penolakan wajib diisi.",
      });
    }
  });

const reviewSchema = z
  .object({
    pengajuan_id: z
      .string()
      .regex(postgresUuidPattern, "Pengajuan tidak valid."),
    dokumen_id: z
      .string()
      .regex(postgresUuidPattern, "Dokumen tidak valid."),
    jenis: z.enum(["izin", "balasan"]),
    action: z.enum(["setujui", "revisi", "tolak"]),
    catatan: z.string().trim().max(1000, "Catatan terlalu panjang.").optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.action === "revisi" || data.action === "tolak") &&
      !data.catatan
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["catatan"],
        message: "Catatan wajib diisi untuk revisi atau penolakan.",
      });
    }

    if (data.jenis === "izin" && data.action === "tolak") {
      ctx.addIssue({
        code: "custom",
        path: ["action"],
        message: "Izin orang tua tidak bisa ditolak; gunakan minta revisi.",
      });
    }
  });

function revalidatePengajuan() {
  revalidatePath("/admin/pengajuan");
  revalidatePath("/admin");
  revalidatePath("/siswa/pengajuan");
}

export async function decidePengajuanAction(
  input: unknown,
): Promise<PengajuanReviewResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali keputusan pengajuan.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const data = parsed.data;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi Anda berakhir. Silakan masuk lagi." };
  }

  const admin = createAdminClient();
  const { data: pengajuan, error } = await admin
    .from("pengajuan_pkl")
    .select("id, status")
    .eq("id", data.pengajuan_id)
    .maybeSingle();

  if (error || !pengajuan) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  const decisionStatuses = [
    "diajukan",
    "izin_ortu_terbit",
    "izin_ortu_diunggah",
  ] as const;

  if (!decisionStatuses.some((status) => status === pengajuan.status)) {
    return {
      ok: false,
      message: "Pengajuan sudah berubah status. Muat ulang halaman.",
    };
  }

  const catatan = data.catatan?.trim() || null;
  const now = new Date().toISOString();

  if (data.action === "tolak") {
    const result = await admin
      .from("pengajuan_pkl")
      .update({
        status: "ditolak",
        alasan_penolakan: catatan,
        diverifikasi_oleh: user.id,
        diverifikasi_pada: now,
      })
      .eq("id", pengajuan.id)
      .in("status", [...decisionStatuses])
      .select("id")
      .maybeSingle();

    if (result.error || !result.data) {
      return {
        ok: false,
        message: "Pengajuan belum dapat ditolak. Muat ulang halaman.",
      };
    }

    await admin.from("log_aktivitas").insert({
      pengguna_id: user.id,
      aksi: "reject_pengajuan",
      entitas: "pengajuan_pkl",
      entitas_id: pengajuan.id,
      detail: { catatan },
    });

    await notifyPengajuan(
      pengajuan.id,
      { siswa: "/siswa/pengajuan", ortu: "/ortu" },
      {
        judul: "Pengajuan PKL ditolak",
        pesan: `Pengajuan PKL ditolak: ${catatan}`,
      },
    );
  } else {
    const result = await issueSuratAction({
      pengajuan_id: pengajuan.id,
      jenis: "pengajuan",
    });

    if (!result.ok) {
      return { ok: false, message: result.message };
    }

    await admin.from("log_aktivitas").insert({
      pengguna_id: user.id,
      aksi: "approve_pengajuan",
      entitas: "pengajuan_pkl",
      entitas_id: pengajuan.id,
      detail: { surat_id: result.id, nomor_surat: result.nomor },
    });

    await notifyPengajuan(
      pengajuan.id,
      { siswa: "/siswa/pengajuan", ortu: "/ortu" },
      {
        judul: "Pengajuan PKL disetujui",
        pesan: `Pengajuan PKL disetujui. Surat Pengajuan ke perusahaan nomor ${result.nomor} sudah diterbitkan.`,
      },
    );
  }

  revalidatePengajuan();
  return {
    ok: true,
    message:
      data.action === "terima"
        ? "Pengajuan disetujui dan Surat Pengajuan diterbitkan."
        : "Pengajuan ditolak.",
  };
}

export async function reviewPengajuanAction(
  input: unknown,
): Promise<PengajuanReviewResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const adminId = user?.id ?? null;

  const parsed = reviewSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali tindakan verifikasi.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const data = parsed.data;
  const admin = createAdminClient();
  const { data: pengajuan, error: pengajuanError } = await admin
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh")
    .eq("id", data.pengajuan_id)
    .maybeSingle();

  if (pengajuanError || !pengajuan) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  const expectedStatus =
    data.jenis === "izin" ? "izin_ortu_diunggah" : "balasan_diunggah";
  const expectedJenis =
    data.jenis === "izin"
      ? "izin_orang_tua_ttd"
      : "surat_balasan_perusahaan";

  const izinReviewStatuses = [
    "diajukan",
    "izin_ortu_terbit",
    "izin_ortu_diunggah",
    "pengajuan_terbit",
    "balasan_diunggah",
    "diterima",
    "keberangkatan_terbit",
    "berlangsung",
    "penarikan_terbit",
  ] as const;

  if (
    (data.jenis === "balasan" && pengajuan.status !== expectedStatus) ||
    (data.jenis === "izin" &&
      !izinReviewStatuses.some((status) => status === pengajuan.status))
  ) {
    return {
      ok: false,
      message: "Pengajuan sudah berubah status. Muat ulang halaman.",
    };
  }

  const { data: dokumen, error: dokumenError } = await admin
    .from("dokumen")
    .select("id, pengajuan_id, jenis, status")
    .eq("id", data.dokumen_id)
    .eq("pengajuan_id", pengajuan.id)
    .maybeSingle();

  if (dokumenError || !dokumen) {
    return { ok: false, message: "Dokumen tidak ditemukan." };
  }

  if (dokumen.jenis !== expectedJenis || dokumen.status !== "menunggu") {
    return {
      ok: false,
      message: "Dokumen sudah diproses. Muat ulang halaman.",
    };
  }

  const documentStatus =
    data.action === "setujui"
      ? "diterima"
      : data.action === "revisi"
        ? "revisi"
        : "ditolak";
  const nextStatus =
    data.jenis === "izin"
      ? data.action === "setujui"
        ? pengajuan.status
        : pengajuan.status === "izin_ortu_diunggah"
          ? "izin_ortu_terbit"
          : pengajuan.status
      : data.action === "setujui"
        ? "diterima"
        : data.action === "revisi"
          ? "pengajuan_terbit"
          : "ditolak";
  const now = new Date().toISOString();
  const catatan = data.catatan?.trim() || null;

  const documentResult = await admin
    .from("dokumen")
    .update({
      status: documentStatus,
      catatan,
      diverifikasi_oleh: adminId,
      diverifikasi_pada: now,
    })
    .eq("id", dokumen.id)
    .eq("pengajuan_id", pengajuan.id)
    .eq("status", "menunggu")
    .select("id")
    .maybeSingle();

  if (documentResult.error || !documentResult.data) {
    return { ok: false, message: "Dokumen belum dapat diperbarui." };
  }

  const shouldUpdateApplication =
    data.jenis === "balasan" ||
    (data.jenis === "izin" &&
      pengajuan.status === "izin_ortu_diunggah" &&
      data.action === "revisi");

  if (shouldUpdateApplication) {
    const pengajuanResult = await admin
      .from("pengajuan_pkl")
      .update({
        status: nextStatus,
        ...(data.jenis === "balasan"
          ? {
              alasan_penolakan:
                data.action === "tolak" ? catatan : null,
              diverifikasi_oleh: adminId,
              diverifikasi_pada: now,
            }
          : {}),
      })
      .eq("id", pengajuan.id)
      .eq("status", pengajuan.status)
      .select("id")
      .maybeSingle();

    if (pengajuanResult.error || !pengajuanResult.data) {
      await admin
        .from("dokumen")
        .update({
          status: "menunggu",
          catatan: null,
          diverifikasi_oleh: null,
          diverifikasi_pada: null,
        })
        .eq("id", dokumen.id);

      return { ok: false, message: "Pengajuan belum dapat diperbarui." };
    }
  }

  if (adminId) {
    await admin.from("log_aktivitas").insert({
      pengguna_id: adminId,
      aksi:
        data.action === "tolak"
          ? "reject_pengajuan"
          : "verifikasi_dokumen",
      entitas: "pengajuan_pkl",
      entitas_id: pengajuan.id,
      detail: {
        jenis: data.jenis,
        action: data.action,
        catatan,
      },
    });
  }

  const nextSuratJenis =
    data.action === "setujui" && data.jenis === "balasan"
      ? "keberangkatan"
      : null;
  let nextSurat: Awaited<ReturnType<typeof issueSuratAction>> | null = null;

  if (nextSuratJenis) {
    const { data: existingSurat, error: existingSuratError } = await admin
      .from("surat")
      .select("id, nomor, status")
      .eq("pengajuan_id", pengajuan.id)
      .eq("jenis", nextSuratJenis)
      .maybeSingle();

    if (existingSuratError) {
      nextSurat = {
        ok: false,
        message: "Surat yang sudah ada belum dapat diperiksa.",
      };
    } else if (existingSurat?.status === "terbit") {
      nextSurat = {
        ok: true,
        id: existingSurat.id,
        nomor: existingSurat.nomor ?? "tanpa nomor",
      };
    } else {
      try {
        nextSurat = await issueSuratAction({
          pengajuan_id: pengajuan.id,
          jenis: nextSuratJenis,
        });
      } catch {
        nextSurat = {
          ok: false,
          message: "Terjadi gangguan saat menerbitkan surat berikutnya.",
        };
      }
    }
  }

  if (data.jenis === "izin") {
    await notifyPengajuan(
      pengajuan.id,
      { siswa: "/siswa/pengajuan", ortu: "/ortu" },
      data.action === "setujui"
        ? {
            judul: "Izin orang tua terverifikasi",
            pesan: "Izin orang tua sudah diverifikasi dan tidak mengubah keputusan pengajuan PKL.",
          }
        : {
            judul: "Izin orang tua perlu diperbaiki",
            pesan: catatan
              ? `Izin orang tua perlu diperbaiki: ${catatan}`
              : "Izin orang tua perlu diperbaiki sebelum diproses lagi.",
          },
    );
  } else if (data.action === "setujui") {
    await notifyPengajuan(
      pengajuan.id,
      {
        siswa: "/siswa",
        ortu: "/ortu",
        guru: "/guru/siswa",
        instruktur: "/instruktur/siswa",
      },
      {
        judul: "Perusahaan menerima pengajuan PKL",
        pesan: nextSurat?.ok
          ? `Surat balasan disetujui. Surat Pengantar PKL nomor ${nextSurat.nomor} sudah diterbitkan.`
          : "Surat balasan disetujui. Surat Pengantar PKL belum dapat diterbitkan otomatis; admin akan menindaklanjuti.",
      },
    );
  } else if (data.action === "revisi") {
    await notifyPengajuan(
      pengajuan.id,
      { siswa: "/siswa/pengajuan", ortu: "/ortu" },
      {
        judul: "Balasan perusahaan perlu diperbaiki",
        pesan: catatan
          ? `Balasan perusahaan perlu diperbaiki: ${catatan}`
          : "Balasan perusahaan perlu diperbaiki sebelum diproses lagi.",
      },
    );
  } else {
    await notifyPengajuan(
      pengajuan.id,
      { siswa: "/siswa/pengajuan", ortu: "/ortu" },
      {
        judul: "Pengajuan PKL ditolak",
        pesan: catatan
          ? `Pengajuan PKL ditolak: ${catatan}`
          : "Pengajuan PKL ditolak oleh sekolah.",
      },
    );
  }

  revalidatePengajuan();

  if (nextSurat && !nextSurat.ok) {
    return {
      ok: true,
      message: "Dokumen disetujui.",
      warning: `Dokumen disetujui, tetapi surat berikutnya belum terbit otomatis: ${nextSurat.message} Admin dapat mencoba menerbitkannya dari Kelengkapan Surat.`,
    };
  }

  return {
    ok: true,
    message: nextSurat?.ok
      ? `Dokumen disetujui. Surat berikutnya dengan nomor ${nextSurat.nomor} diterbitkan otomatis.`
      : data.action === "setujui"
        ? data.jenis === "izin"
          ? "Izin orang tua terverifikasi."
          : "Dokumen disetujui."
        : data.action === "revisi"
          ? "Dokumen dikembalikan untuk revisi."
          : "Pengajuan ditolak.",
  };
}
