import { cache } from "react";
import { connection } from "next/server";

import {
  getInstrukturContext,
  type InstrukturContext,
} from "@/lib/data/instruktur";
import {
  statusPengajuanStage,
  type StatusPengajuan,
} from "@/lib/status";
import { createClient } from "@/lib/supabase/server";

function isGradeableStatusEntry(
  entry: [string, number],
): entry is [StatusPengajuan, number] {
  return (
    entry[1] >= 2 &&
    Object.prototype.hasOwnProperty.call(statusPengajuanStage, entry[0])
  );
}

export type InstrukturPenilaianEntry = {
  pengajuanId: string;
  siswaId: string;
  nama: string;
  nis: string;
  kelas: string | null;
  perusahaanId: string | null;
  perusahaan: string | null;
  status: StatusPengajuan;
  tanggalMulai: string | null;
  tanggalSelesai: string | null;
  assessment: {
    nilai: number | null;
    catatan: string | null;
    updatedAt: string;
    canEdit: boolean;
  } | null;
};

export type InstrukturPenilaianData = {
  context: InstrukturContext;
  entries: InstrukturPenilaianEntry[];
};

const getInstrukturPenilaianBase = cache(
  async (penggunaId: string): Promise<InstrukturPenilaianData> => {
    await connection();

    const supabase = await createClient();
    const context = await getInstrukturContext(penggunaId);
    const assignmentIds = context.activeAssignmentIds;

    if (!assignmentIds.length) {
      return { context, entries: [] };
    }

    const applicationSelect =
      "id, status, tanggal_mulai, tanggal_selesai, perusahaan:perusahaan_id(id, nama)";
    const statusValues = Object.entries(statusPengajuanStage)
      .filter(isGradeableStatusEntry)
      .map(([status]) => status);
    const [asInstruktur, asPembimbing] = await Promise.all([
      supabase
        .from("pengajuan_pkl")
        .select(applicationSelect)
        .in("instruktur_id", assignmentIds)
        .in("status", statusValues),
      supabase
        .from("pengajuan_pkl")
        .select(applicationSelect)
        .in("pembimbing_id", assignmentIds)
        .in("status", statusValues),
    ]);

    if (asInstruktur.error || asPembimbing.error) {
      throw new Error("Gagal memuat penempatan untuk penilaian.");
    }

    const applications = Array.from(
      new Map(
        [...(asInstruktur.data ?? []), ...(asPembimbing.data ?? [])].map(
          (application) => [application.id, application],
        ),
      ).values(),
    );
    const applicationIds = applications.map((application) => application.id);

    if (!applicationIds.length) {
      return { context, entries: [] };
    }

    const [membersRes, assessmentsRes] = await Promise.all([
      supabase
        .from("pengajuan_anggota")
        .select(
          "pengajuan_id, siswa_id, siswa:siswa_id(id, nis, kelas, pengguna:pengguna_id(nama_lengkap))",
        )
        .in("pengajuan_id", applicationIds),
      supabase
        .from("penilaian")
        .select("pengajuan_id, siswa_id, penilai_id, nilai, catatan, updated_at")
        .eq("peran", "instruktur")
        .in("pengajuan_id", applicationIds),
    ]);

    if (membersRes.error || assessmentsRes.error) {
      throw new Error("Gagal memuat siswa atau penilaian.");
    }

    const applicationById = new Map(
      applications.map((application) => [application.id, application]),
    );
    const assessmentByKey = new Map(
      (assessmentsRes.data ?? []).map((assessment) => [
        `${assessment.pengajuan_id}:${assessment.siswa_id}`,
        assessment,
      ]),
    );
    const entries: InstrukturPenilaianEntry[] = [];

    for (const member of membersRes.data ?? []) {
      const student = member.siswa;
      const application = applicationById.get(member.pengajuan_id);

      if (!student || !application) {
        continue;
      }

      const assessment = assessmentByKey.get(
        `${member.pengajuan_id}:${member.siswa_id}`,
      );

      entries.push({
        pengajuanId: member.pengajuan_id,
        siswaId: member.siswa_id,
        nama: student.pengguna?.nama_lengkap ?? "Siswa",
        nis: student.nis,
        kelas: student.kelas,
        perusahaanId: application.perusahaan?.id ?? null,
        perusahaan: application.perusahaan?.nama ?? null,
        status: application.status,
        tanggalMulai: application.tanggal_mulai,
        tanggalSelesai: application.tanggal_selesai,
        assessment: assessment
          ? {
              nilai: assessment.nilai,
              catatan: assessment.catatan,
              updatedAt: assessment.updated_at,
              canEdit: assessment.penilai_id === penggunaId,
            }
          : null,
      });
    }

    entries.sort(
      (a, b) =>
        (a.perusahaan ?? "").localeCompare(b.perusahaan ?? "", "id") ||
        a.nama.localeCompare(b.nama, "id"),
    );

    return { context, entries };
  },
);

export const getInstrukturPenilaian = cache(
  async (penggunaId: string): Promise<InstrukturPenilaianData> => {
    await connection();
    return getInstrukturPenilaianBase(penggunaId);
  },
);
