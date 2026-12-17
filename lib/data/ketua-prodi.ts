import { connection } from "next/server";

import type { StatusPengajuan } from "@/lib/status";
import { createAdminClient } from "@/lib/supabase/admin";

const PAGE_SIZE = 10;
const PENDING_STATUSES = [
  "diajukan",
  "izin_ortu_terbit",
  "izin_ortu_diunggah",
] as const;

export type KetuaProdiApplication = {
  id: string;
  status: StatusPengajuan;
  createdAt: string;
  catatan: string | null;
  tanggalMulai: string | null;
  tanggalSelesai: string | null;
  student: {
    nama: string;
    nis: string;
    kelas: string | null;
  };
  company: {
    nama: string;
    alamat: string;
    kota: string | null;
    telepon: string | null;
    email: string | null;
    website: string | null;
  };
  period: { nama: string; tahunAjaran: string };
  members: Array<{
    id: string;
    nama: string;
    nis: string;
    kelas: string | null;
    peran: "ketua" | "anggota";
  }>;
};

export type KetuaProdiQueue = {
  jurusan: string;
  items: KetuaProdiApplication[];
  total: number;
  page: number;
  pageCount: number;
  selected: KetuaProdiApplication | null;
};

export async function getKetuaProdiQueue(
  penggunaId: string,
  params: { page: number; selectedId: string },
): Promise<KetuaProdiQueue> {
  await connection();

  const admin = createAdminClient();
  const { data: guru, error: guruError } = await admin
    .from("guru")
    .select("id, jurusan_id, ketua_prodi, jurusan:jurusan_id(nama, kode)")
    .eq("pengguna_id", penggunaId)
    .eq("ketua_prodi", true)
    .maybeSingle();

  if (guruError || !guru?.jurusan_id || !guru.jurusan) {
    throw new Error("Gagal memuat penugasan Ketua Prodi.");
  }

  if (!["RPL", "DKV"].includes(guru.jurusan.kode?.toUpperCase() ?? "")) {
    throw new Error("Jurusan Ketua Prodi tidak valid.");
  }

  const { data: students, error: studentsError } = await admin
    .from("siswa")
    .select("pengguna_id")
    .eq("jurusan_id", guru.jurusan_id);

  if (studentsError) {
    throw new Error("Gagal memuat daftar siswa jurusan.");
  }

  const creatorIds = (students ?? []).map((student) => student.pengguna_id);
  const page = Math.max(1, params.page || 1);

  if (!creatorIds.length) {
    return {
      jurusan: guru.jurusan.nama,
      items: [],
      total: 0,
      page,
      pageCount: 1,
      selected: null,
    };
  }

  const { data: applications, count, error: applicationError } = await admin
    .from("pengajuan_pkl")
    .select(
      "id, status, created_at, dibuat_oleh, catatan, tanggal_mulai, tanggal_selesai, perusahaan:perusahaan_id(nama, alamat, kota, telepon, email, website), periode:periode_id(nama, tahun_ajaran)",
      { count: "exact" },
    )
    .in("dibuat_oleh", creatorIds)
    .in("status", [...PENDING_STATUSES])
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (applicationError) {
    throw new Error("Gagal memuat antrean pengajuan jurusan.");
  }

  const rows = applications ?? [];
  const applicationIds = rows.map((application) => application.id);
  const applicationCreators = Array.from(
    new Set(rows.map((application) => application.dibuat_oleh)),
  );

  const [profilesResult, studentDetailsResult, membersResult] =
    applicationIds.length
      ? await Promise.all([
          admin
            .from("pengguna")
            .select("id, nama_lengkap")
            .in("id", applicationCreators),
          admin
            .from("siswa")
            .select("pengguna_id, nis, kelas")
            .in("pengguna_id", applicationCreators),
          admin
            .from("pengajuan_anggota")
            .select(
              "id, pengajuan_id, peran, siswa:siswa_id(nis, kelas, pengguna:pengguna_id(nama_lengkap))",
            )
            .in("pengajuan_id", applicationIds)
            .order("created_at", { ascending: true }),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];

  if (
    profilesResult.error ||
    studentDetailsResult.error ||
    membersResult.error
  ) {
    throw new Error("Gagal memuat peserta pengajuan.");
  }

  const profiles = new Map(
    (profilesResult.data ?? []).map((profile) => [profile.id, profile]),
  );
  const studentDetails = new Map(
    (studentDetailsResult.data ?? []).map((student) => [
      student.pengguna_id,
      student,
    ]),
  );
  const membersByApplication = new Map<
    string,
    KetuaProdiApplication["members"]
  >();

  for (const member of membersResult.data ?? []) {
    const applicationMembers =
      membersByApplication.get(member.pengajuan_id) ?? [];
    applicationMembers.push({
      id: member.id,
      nama: member.siswa?.pengguna?.nama_lengkap ?? "Tanpa nama",
      nis: member.siswa?.nis ?? "—",
      kelas: member.siswa?.kelas ?? null,
      peran: member.peran,
    });
    membersByApplication.set(member.pengajuan_id, applicationMembers);
  }

  const items = rows.map((application) => {
    const profile = profiles.get(application.dibuat_oleh);
    const student = studentDetails.get(application.dibuat_oleh);
    const company = application.perusahaan;
    const period = application.periode;

    if (!profile || !student || !company || !period) {
      throw new Error("Data pengajuan belum lengkap.");
    }

    return {
      id: application.id,
      status: application.status,
      createdAt: application.created_at,
      catatan: application.catatan,
      tanggalMulai: application.tanggal_mulai,
      tanggalSelesai: application.tanggal_selesai,
      student: {
        nama: profile.nama_lengkap,
        nis: student.nis,
        kelas: student.kelas,
      },
      company,
      period: {
        nama: period.nama,
        tahunAjaran: period.tahun_ajaran,
      },
      members: membersByApplication.get(application.id) ?? [],
    };
  });

  return {
    jurusan: guru.jurusan.nama,
    items,
    total: count ?? 0,
    page,
    pageCount: Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE)),
    selected: items.find((item) => item.id === params.selectedId) ?? null,
  };
}
