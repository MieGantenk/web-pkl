import "server-only";

import { getCurrentProfile } from "@/lib/auth";
import {
  getSuratPdfData,
  type SuratPdfData,
} from "@/lib/data/admin-surat";
import { createClient } from "@/lib/supabase/server";

type SuratAccessResult =
  | { ok: true; data: SuratPdfData }
  | { ok: false; status: 403 | 404; message: string };

export async function getAuthorizedSuratData(
  id: string,
  url: URL,
): Promise<SuratAccessResult> {
  const profile = await getCurrentProfile();

  if (!profile || !profile.aktif) {
    return { ok: false, status: 403, message: "Tidak berwenang." };
  }

  let studentId: string | undefined;

  if (profile.peran !== "admin") {
    const supabase = await createClient();
    const { data: surat, error } = await supabase
      .from("surat")
      .select("pengajuan_id")
      .eq("id", id)
      .eq("status", "terbit")
      .maybeSingle();

    if (error || !surat) {
      return { ok: false, status: 403, message: "Tidak berwenang." };
    }

    if (profile.peran === "siswa") {
      const { data: student, error: studentError } = await supabase
        .from("siswa")
        .select("id")
        .eq("pengguna_id", profile.id)
        .eq("aktif", true)
        .maybeSingle();

      if (studentError || !student) {
        return { ok: false, status: 403, message: "Tidak berwenang." };
      }

      studentId = student.id;
    } else if (profile.peran === "ortu") {
      studentId = url.searchParams.get("siswa") ?? undefined;

      if (!studentId) {
        return { ok: false, status: 403, message: "Tidak berwenang." };
      }

      const { data: relation, error: relationError } = await supabase
        .from("orang_tua_siswa")
        .select("siswa_id")
        .eq("pengguna_id", profile.id)
        .eq("siswa_id", studentId)
        .maybeSingle();

      if (relationError || !relation) {
        return { ok: false, status: 403, message: "Tidak berwenang." };
      }
    }

    if (studentId) {
      const { data: membership, error: membershipError } = await supabase
        .from("pengajuan_anggota")
        .select("siswa_id")
        .eq("pengajuan_id", surat.pengajuan_id)
        .eq("siswa_id", studentId)
        .maybeSingle();

      if (membershipError || !membership) {
        return { ok: false, status: 403, message: "Tidak berwenang." };
      }
    }
  }

  const data = await getSuratPdfData(id, studentId);

  if (!data) {
    return { ok: false, status: 404, message: "Surat tidak ditemukan." };
  }

  return { ok: true, data };
}
