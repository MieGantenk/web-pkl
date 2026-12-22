"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { assertAdminAction } from "@/lib/actions/admin-guard";
import { jakartaToday } from "@/lib/date";
import { validateStoredFile } from "@/lib/file-validation";
import { notifyPengajuan } from "@/lib/notifications";
import {
  jenisSuratLabel,
  jenisSuratList,
  type JenisSurat,
  type StatusPengajuan,
} from "@/lib/status";
import {
  canIssueSuratForApplication,
  emptySuratRequirementState,
  suratEligibleStatuses,
  suratKode,
  suratNextStatus,
  suratRequirementMet,
  suratScheduleMet,
  type SuratRequirementState,
} from "@/lib/surat";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { postgresUuidPattern } from "@/lib/validators/common";

export type SuratActionResult =
  | { ok: true; id: string; nomor: string }
  | { ok: false; message: string };

const jenisSchema = z.custom<JenisSurat>(
  (value) =>
    typeof value === "string" &&
    jenisSuratList.includes(value as JenisSurat),
  "Jenis surat tidak valid.",
);

const issueSchema = z.object({
  pengajuan_id: z.string().regex(postgresUuidPattern, "Pengajuan tidak valid."),
  jenis: jenisSchema,
});

function buildNomor(
  format: string,
  nomor: number,
  jenis: JenisSurat,
  tahun: number,
  bulan: number,
) {
  const formattedNumber = String(nomor).padStart(3, "0");

  if (jenis === "pengajuan") {
    const bulanRomawi = [
      "I",
      "II",
      "III",
      "IV",
      "V",
      "VI",
      "VII",
      "VIII",
      "IX",
      "X",
      "XI",
      "XII",
    ][bulan - 1];

    return `${formattedNumber}/Ajuan/PKL/SMK-IT/As-Syifa/${bulanRomawi}/${tahun}`;
  }

  return format
    .replaceAll("{nomor}", formattedNumber)
    .replaceAll("{kode}", suratKode[jenis])
    .replaceAll("{tahun}", String(tahun));
}

async function nextSuratNumber(jenis: JenisSurat) {
  const admin = createAdminClient();
  const today = jakartaToday();
  const tahun = Number(today.slice(0, 4));
  const bulan = Number(today.slice(5, 7));
  const { data: settings, error: settingsError } = await admin
    .from("pengaturan_sekolah")
    .select("format_nomor_surat")
    .eq("id", 1)
    .maybeSingle();

  if (settingsError) {
    throw new Error("Format nomor surat belum dapat dibaca.");
  }

  const format = settings?.format_nomor_surat || "{nomor}/{kode}/{tahun}";

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data: counter, error } = await admin
      .from("penomoran_surat")
      .select("id, urutan_terakhir")
      .eq("jenis", jenis)
      .eq("tahun", tahun)
      .maybeSingle();

    if (error) {
      throw new Error("Nomor surat belum dapat dibaca.");
    }

    if (!counter) {
      const inserted = await admin
        .from("penomoran_surat")
        .insert({ jenis, tahun, urutan_terakhir: 1 })
        .select("id")
        .maybeSingle();

      if (!inserted.error) {
        return buildNomor(format, 1, jenis, tahun, bulan);
      }

      continue;
    }

    const next = counter.urutan_terakhir + 1;
    const updated = await admin
      .from("penomoran_surat")
      .update({ urutan_terakhir: next })
      .eq("id", counter.id)
      .eq("urutan_terakhir", counter.urutan_terakhir)
      .select("id")
      .maybeSingle();

    if (!updated.error && updated.data) {
      return buildNomor(format, next, jenis, tahun, bulan);
    }
  }

  throw new Error("Nomor surat gagal dibuat. Coba lagi.");
}

export async function ensureInitialSuratForPengajuan(
  pengajuanId: string,
  dibuatOleh: string,
) {
  const admin = createAdminClient();
  const issued: Array<{ jenis: JenisSurat; nomor: string }> = [];

  for (const jenis of ["izin_orang_tua", "pengajuan"] as const) {
    const { data: existing } = await admin
      .from("surat")
      .select("id")
      .eq("pengajuan_id", pengajuanId)
      .eq("jenis", jenis)
      .maybeSingle();

    if (existing) continue;

    const nomor = await nextSuratNumber(jenis);
    const { data: inserted, error } = await admin
      .from("surat")
      .insert({
        pengajuan_id: pengajuanId,
        jenis,
        nomor,
        tanggal_terbit: jakartaToday(),
        status: "terbit",
        dibuat_oleh: dibuatOleh,
      })
      .select("id")
      .maybeSingle();

    if (error || !inserted) {
      throw new Error("Surat awal belum dapat diterbitkan otomatis.");
    }

    issued.push({ jenis, nomor });
  }

  return issued;
}

function revalidateSurat() {
  revalidatePath("/admin/surat");
  revalidatePath("/admin");
  revalidatePath("/admin/pengajuan");
  revalidatePath("/admin/surat/kelengkapan");
  revalidatePath("/admin/penempatan");
  revalidatePath("/siswa");
  revalidatePath("/siswa/surat");
  revalidatePath("/siswa/pengajuan");
  revalidatePath("/siswa/jurnal");
  revalidatePath("/siswa/mutabaah");
  revalidatePath("/guru");
  revalidatePath("/ortu");
}

async function getSuratRequirementState(
  applicationId: string,
): Promise<SuratRequirementState | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("dokumen")
    .select("jenis, status, file_path")
    .eq("pengajuan_id", applicationId)
    .in("jenis", ["izin_orang_tua_ttd", "surat_balasan_perusahaan"]);

  if (error) {
    return null;
  }

  const verified = (jenis: string) =>
    (data ?? []).some(
      (document) =>
        document.jenis === jenis &&
        document.status === "diterima" &&
        Boolean(document.file_path),
    );

  return {
    izinVerified: verified("izin_orang_tua_ttd"),
    balasanVerified: verified("surat_balasan_perusahaan"),
  };
}

async function advanceApplicationStatus(
  applicationId: string,
  currentStatus: StatusPengajuan,
  nextStatus: StatusPengajuan | undefined,
  verifiedBy?: string,
) {
  if (!nextStatus || nextStatus === currentStatus) {
    return { ok: true as const, changed: false };
  }

  const admin = createAdminClient();
  const updates = {
    status: nextStatus,
    ...(verifiedBy
      ? {
          diverifikasi_oleh: verifiedBy,
          diverifikasi_pada: new Date().toISOString(),
        }
      : {}),
  };
  const { data, error } = await admin
    .from("pengajuan_pkl")
    .update(updates)
    .eq("id", applicationId)
    .eq("status", currentStatus)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false as const, message: "Status pengajuan belum dapat diperbarui." };
  }

  return { ok: true as const, changed: true };
}

export async function issueSuratAction(
  input: unknown,
): Promise<SuratActionResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = issueSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Data surat tidak valid.",
    };
  }

  const data = parsed.data;
  const admin = createAdminClient();
  const { data: application, error: applicationError } = await admin
    .from("pengajuan_pkl")
    .select("id, status, tanggal_selesai")
    .eq("id", data.pengajuan_id)
    .maybeSingle();

  if (applicationError) {
    return { ok: false, message: "Pengajuan belum dapat diperiksa." };
  }

  if (!application) {
    return {
      ok: false,
      message: "Pengajuan ini belum memenuhi syarat untuk jenis surat tersebut.",
    };
  }

  const requirements =
    (await getSuratRequirementState(application.id)) ??
    emptySuratRequirementState;

  const schedule = {
    tanggalSelesai: application.tanggal_selesai,
    today: jakartaToday(),
  };

  if (
    !canIssueSuratForApplication(
      data.jenis,
      application.status,
      requirements,
      schedule,
    )
  ) {
    if (data.jenis === "penarikan" && !suratScheduleMet(data.jenis, schedule)) {
      return {
        ok: false,
        message:
          "Surat penarikan dapat diterbitkan setelah tanggal selesai PKL.",
      };
    }

    if (data.jenis === "keberangkatan" && !requirements.balasanVerified) {
      return {
        ok: false,
        message:
          "Setujui surat balasan perusahaan terlebih dahulu sebelum menerbitkan surat keberangkatan.",
      };
    }

    return {
      ok: false,
      message: "Pengajuan ini belum memenuhi syarat untuk jenis surat tersebut.",
    };
  }

  const { data: existing, error: existingError } = await admin
    .from("surat")
    .select("id, nomor")
    .eq("pengajuan_id", application.id)
    .eq("jenis", data.jenis)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Surat yang sudah ada belum dapat diperiksa." };
  }

  if (existing) {
    return {
      ok: false,
      message: `Surat jenis ini sudah diterbitkan (${existing.nomor ?? "tanpa nomor"}).`,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi Anda berakhir. Silakan masuk lagi." };
  }

  let nomor: string;

  try {
    nomor = await nextSuratNumber(data.jenis);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "Nomor surat gagal dibuat.",
    };
  }

  const inserted = await admin
    .from("surat")
    .insert({
      pengajuan_id: application.id,
      jenis: data.jenis,
      nomor,
      tanggal_terbit: jakartaToday(),
      status: "terbit",
      dibuat_oleh: user.id,
    })
    .select("id")
    .single();

  if (inserted.error) {
    return { ok: false, message: "Surat belum dapat diterbitkan. Coba lagi." };
  }

  const nextStatus =
    data.jenis === "izin_orang_tua"
      ? undefined
      : suratNextStatus[data.jenis];
  const statusUpdate = await advanceApplicationStatus(
    application.id,
    application.status,
    nextStatus,
    data.jenis === "pengajuan" ? user.id : undefined,
  );

  if (!statusUpdate.ok) {
    const rollback = await admin
      .from("surat")
      .delete()
      .eq("id", inserted.data.id)
      .select("id")
      .maybeSingle();

    return {
      ok: false,
      message: rollback.error || !rollback.data
        ? "Surat tersimpan, tetapi status pengajuan dan surat belum konsisten. Hubungi admin untuk pemeriksaan."
        : "Status pengajuan berubah sebelum surat diterbitkan. Muat ulang halaman dan coba lagi.",
    };
  }

  try {
    await admin.from("log_aktivitas").insert({
      pengguna_id: user.id,
      aksi: "terbit_surat",
      entitas: "surat",
      entitas_id: inserted.data.id,
      detail: {
        jenis: data.jenis,
        nomor,
        status_sebelum: application.status,
        status_sesudah: nextStatus ?? application.status,
      },
    });
  } catch {
    // Audit log tidak boleh menggagalkan penerbitan.
  }

  const links =
    data.jenis === "tugas_monitoring"
      ? { guru: "/guru/surat-tugas" }
      : data.jenis === "penarikan"
        ? {
            siswa: "/siswa/surat",
            ortu: "/ortu/surat",
            guru: "/guru/penarikan",
            instruktur: "/instruktur/siswa",
          }
        : data.jenis === "keberangkatan"
          ? {
              siswa: "/siswa/surat",
              ortu: "/ortu/surat",
              guru: "/guru/siswa",
              instruktur: "/instruktur/siswa",
            }
          : { siswa: "/siswa/surat", ortu: "/ortu/surat" };

  await notifyPengajuan(application.id, links, {
    judul:
      data.jenis === "tugas_monitoring"
        ? "Surat tugas monitoring terbit"
        : `${jenisSuratLabel[data.jenis]} terbit`,
    pesan: `${jenisSuratLabel[data.jenis]} dengan nomor ${nomor} sudah diterbitkan.`,
  });

  revalidateSurat();
  return { ok: true, id: inserted.data.id, nomor };
}

const suratFileSchema = z.object({
  surat_id: z.string().regex(postgresUuidPattern, "Surat tidak valid."),
  file_path: z.string().trim().min(1, "Berkas tidak valid.").max(500),
  file_name: z.string().trim().min(1, "Nama berkas tidak valid.").max(255),
  mime_type: z.enum([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "image/jpeg",
    "image/png",
  ]),
  ukuran: z
    .number()
    .int()
    .positive("Berkas tidak valid.")
    .max(5 * 1024 * 1024, "Ukuran berkas maksimal 5 MB."),
});

export type SuratFileResult =
  | { ok: true }
  | { ok: false; message: string };

export async function recordSuratFileAction(
  input: unknown,
): Promise<SuratFileResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = suratFileSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Berkas surat tidak valid.",
    };
  }

  const data = parsed.data;
  const admin = createAdminClient();
  const { data: surat, error: suratError } = await admin
    .from("surat")
    .select("id, file_path")
    .eq("id", data.surat_id)
    .maybeSingle();

  if (suratError || !surat) {
    return { ok: false, message: "Surat tidak ditemukan." };
  }

  if (
    !data.file_path.startsWith("surat/") ||
    data.file_path.includes("..")
  ) {
    return { ok: false, message: "Lokasi berkas tidak valid." };
  }

  const slash = data.file_path.lastIndexOf("/");
  const folder = slash > 0 ? data.file_path.slice(0, slash) : "";
  const fileName = slash >= 0 ? data.file_path.slice(slash + 1) : "";

  if (!folder || !fileName) {
    return { ok: false, message: "Lokasi berkas tidak valid." };
  }

  const { data: stored, error: storedError } = await admin.storage
    .from("surat")
    .list(folder, { search: fileName, limit: 1 });

  if (
    storedError ||
    !stored?.some((object) => object.name === fileName)
  ) {
    return { ok: false, message: "Berkas belum ditemukan di penyimpanan." };
  }

  const validated = await validateStoredFile({
    download: () => admin.storage.from("surat").download(data.file_path),
    mimeType: data.mime_type,
    expectedSize: data.ukuran,
    label: "Berkas surat",
  });

  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const { data: updated, error: updateError } = await admin
    .from("surat")
    .update({ file_path: data.file_path })
    .eq("id", data.surat_id)
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return { ok: false, message: "Berkas surat belum dapat disimpan." };
  }

  if (surat.file_path && surat.file_path !== data.file_path) {
    await admin.storage.from("surat").remove([surat.file_path]);
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      await admin.from("log_aktivitas").insert({
        pengguna_id: user.id,
        aksi: "unggah_surat",
        entitas: "surat",
        entitas_id: data.surat_id,
        detail: { file_name: data.file_name },
      });
    }
  } catch {
    // Audit log tidak boleh menggagalkan unggahan.
  }

  revalidateSurat();
  return { ok: true };
}

const uploadSuratSchema = suratFileSchema.omit({ surat_id: true }).extend({
  pengajuan_id: z.string().regex(postgresUuidPattern, "Pengajuan tidak valid."),
  jenis: jenisSchema,
});

export type UploadSuratResult =
  | { ok: true; id: string }
  | { ok: false; message: string };

export async function uploadSuratForPengajuanAction(
  input: unknown,
): Promise<UploadSuratResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = uploadSuratSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Berkas surat tidak valid.",
    };
  }

  const data = parsed.data;
  const admin = createAdminClient();
  const { data: application, error: applicationError } = await admin
    .from("pengajuan_pkl")
    .select("id, status, tanggal_selesai")
    .eq("id", data.pengajuan_id)
    .maybeSingle();

  if (applicationError || !application) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  const requirements =
    (await getSuratRequirementState(application.id)) ??
    emptySuratRequirementState;
  const eligibleByStatus = suratEligibleStatuses[data.jenis].includes(
    application.status,
  );
  const requirementMet = suratRequirementMet(data.jenis, requirements);
  const schedule = {
    tanggalSelesai: application.tanggal_selesai,
    today: jakartaToday(),
  };
  const scheduleMet = suratScheduleMet(data.jenis, schedule);

  const { data: existing, error: existingError } = await admin
    .from("surat")
    .select("id")
    .eq("pengajuan_id", data.pengajuan_id)
    .eq("jenis", data.jenis)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Surat belum dapat diperiksa." };
  }

  if (
    !existing &&
    (!eligibleByStatus || !requirementMet || !scheduleMet)
  ) {
    if (data.jenis === "penarikan" && !scheduleMet) {
      return {
        ok: false,
        message:
          "Surat penarikan dapat diterbitkan setelah tanggal selesai PKL.",
      };
    }

    if (data.jenis === "keberangkatan" && !requirements.balasanVerified) {
      return {
        ok: false,
        message:
          "Setujui surat balasan perusahaan terlebih dahulu sebelum menerbitkan surat keberangkatan.",
      };
    }

    return {
      ok: false,
      message: "Pengajuan ini belum memenuhi syarat untuk jenis surat tersebut.",
    };
  }

  const shouldAdvance = eligibleByStatus && requirementMet && scheduleMet;
  let suratId = existing?.id;
  let createdSuratId: string | null = null;

  if (!suratId) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { ok: false, message: "Sesi Anda berakhir. Silakan masuk lagi." };
    }

    let nomor: string;

    try {
      nomor = await nextSuratNumber(data.jenis);
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : "Nomor surat gagal dibuat.",
      };
    }

    const inserted = await admin
      .from("surat")
      .insert({
        pengajuan_id: data.pengajuan_id,
        jenis: data.jenis,
        nomor,
        tanggal_terbit: jakartaToday(),
        status: "terbit",
        dibuat_oleh: user.id,
      })
      .select("id")
      .single();

    if (inserted.error) {
      return {
        ok: false,
        message: "Surat belum dapat disimpan. Coba lagi.",
      };
    }

    suratId = inserted.data.id;
    createdSuratId = inserted.data.id;
  }

  const recorded = await recordSuratFileAction({
    surat_id: suratId,
    file_path: data.file_path,
    file_name: data.file_name,
    mime_type: data.mime_type,
    ukuran: data.ukuran,
  });

  if (!recorded.ok) {
    if (createdSuratId) {
      await admin.from("surat").delete().eq("id", createdSuratId);
    }

    return { ok: false, message: recorded.message };
  }

  if (shouldAdvance) {
    const statusUpdate = await advanceApplicationStatus(
      application.id,
      application.status,
      suratNextStatus[data.jenis],
    );

    if (!statusUpdate.ok) {
      return {
        ok: false,
        message:
          "Berkas tersimpan, tetapi status pengajuan belum berubah. Muat ulang halaman lalu periksa kembali.",
      };
    }
  }

  return { ok: true, id: suratId };
}
