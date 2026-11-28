"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { statusPengajuanStage } from "@/lib/status";
import { fieldErrorsFrom } from "@/lib/validators/common";
import { savePenilaianSchema } from "@/lib/validators/penilaian";

export type SavePenilaianResult =
  | { ok: true; id: string; warning?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function savePenilaianAction(
  input: unknown,
): Promise<SavePenilaianResult> {
  const parsed = savePenilaianSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali nilai dan catatan penilaian.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, message: "Sesi Anda berakhir. Silakan masuk lagi." };
  }

  const { data: profile, error: profileError } = await supabase
    .from("pengguna")
    .select("peran, aktif")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    return { ok: false, message: "Akses instruktur belum dapat diperiksa." };
  }

  if (!profile?.aktif || profile.peran !== "instruktur") {
    return { ok: false, message: "Anda tidak berwenang mengisi penilaian." };
  }

  const { data: assignments, error: assignmentsError } = await supabase
    .from("instruktur")
    .select("id, perusahaan:perusahaan_id(aktif)")
    .eq("pengguna_id", user.id)
    .eq("aktif", true);

  if (assignmentsError) {
    return { ok: false, message: "Penugasan perusahaan belum dapat diperiksa." };
  }

  const assignmentIds = (assignments ?? [])
    .filter((assignment) => assignment.perusahaan?.aktif)
    .map((assignment) => assignment.id);

  if (!assignmentIds.length) {
    return { ok: false, message: "Anda belum memiliki penugasan perusahaan aktif." };
  }

  const [asInstruktur, asPembimbing] = await Promise.all([
    supabase
      .from("pengajuan_pkl")
      .select("id, status")
      .eq("id", parsed.data.pengajuanId)
      .in("instruktur_id", assignmentIds)
      .maybeSingle(),
    supabase
      .from("pengajuan_pkl")
      .select("id, status")
      .eq("id", parsed.data.pengajuanId)
      .in("pembimbing_id", assignmentIds)
      .maybeSingle(),
  ]);

  if (asInstruktur.error || asPembimbing.error) {
    return { ok: false, message: "Penempatan siswa belum dapat diperiksa." };
  }

  const application = asInstruktur.data ?? asPembimbing.data;

  if (
    !application ||
    statusPengajuanStage[application.status] < 2
  ) {
    return {
      ok: false,
      message: "Siswa tidak berada pada penempatan PKL yang dapat dinilai.",
    };
  }

  const { data: member, error: memberError } = await supabase
    .from("pengajuan_anggota")
    .select("siswa_id")
    .eq("pengajuan_id", application.id)
    .eq("siswa_id", parsed.data.siswaId)
    .maybeSingle();

  if (memberError) {
    return { ok: false, message: "Keanggotaan siswa belum dapat diperiksa." };
  }

  if (!member) {
    return {
      ok: false,
      message: "Siswa ini bukan anggota penempatan yang Anda dampingi.",
    };
  }

  const { data: currentAssessment, error: currentError } = await supabase
    .from("penilaian")
    .select("id, penilai_id")
    .eq("pengajuan_id", application.id)
    .eq("siswa_id", parsed.data.siswaId)
    .eq("peran", "instruktur")
    .maybeSingle();

  if (currentError) {
    return { ok: false, message: "Penilaian belum dapat diperiksa." };
  }

  if (currentAssessment && currentAssessment.penilai_id !== user.id) {
    return {
      ok: false,
      message: "Penilaian siswa ini sudah diisi instruktur lain.",
    };
  }

  const values = {
    nilai: Number(parsed.data.nilai),
    catatan: parsed.data.catatan || null,
  };
  const writeResult = currentAssessment
    ? await supabase
        .from("penilaian")
        .update(values)
        .eq("id", currentAssessment.id)
        .eq("penilai_id", user.id)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("penilaian")
        .insert({
          pengajuan_id: application.id,
          siswa_id: parsed.data.siswaId,
          penilai_id: user.id,
          peran: "instruktur",
          ...values,
        })
        .select("id")
        .maybeSingle();

  if (writeResult.error) {
    if (writeResult.error.code === "23505") {
      return {
        ok: false,
        message: "Penilaian siswa ini sudah diisi instruktur lain.",
      };
    }

    return { ok: false, message: "Penilaian belum dapat disimpan. Coba lagi." };
  }

  if (!writeResult.data) {
    return { ok: false, message: "Penilaian tidak tersimpan. Muat ulang halaman." };
  }

  let auditWarning: string | undefined;

  try {
    const { error } = await createAdminClient()
      .from("log_aktivitas")
      .insert({
        pengguna_id: user.id,
        aksi: "atur_penilaian_pkl",
        entitas: "penilaian",
        entitas_id: writeResult.data.id,
        detail: {
          pengajuan_id: application.id,
          siswa_id: parsed.data.siswaId,
          peran: "instruktur",
          nilai: values.nilai,
        },
      });

    if (error) {
      auditWarning = "Nilai tersimpan, tetapi log aktivitas gagal dicatat.";
    }
  } catch {
    auditWarning = "Nilai tersimpan, tetapi log aktivitas gagal dicatat.";
  }

  revalidatePath("/instruktur/penilaian");
  revalidatePath("/instruktur/siswa");
  revalidatePath("/instruktur");
  revalidatePath("/siswa");
  revalidatePath("/admin/laporan");

  return {
    ok: true,
    id: writeResult.data.id,
    warning: auditWarning,
  };
}
