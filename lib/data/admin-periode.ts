import { connection } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";

export const PERIODE_SISWA_PAGE_SIZE = 20;

export type AdminPeriode = {
  id: string;
  nama: string;
  tahun_ajaran: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  aktif: boolean;
  jumlah_siswa: number;
};

export type PeriodeSiswaRow = {
  id: string;
  nis: string;
  nama: string;
  kelas: string | null;
  periode_id: string | null;
  periode_nama: string | null;
};

export type AdminPeriodeData = {
  periods: AdminPeriode[];
  classes: Array<{ nama: string; jumlah: number }>;
  selectedPeriod: AdminPeriode | null;
  students: PeriodeSiswaRow[];
  totalStudents: number;
  page: number;
  pageCount: number;
  pageSize: number;
};

function cleanSearch(value: string) {
  return value.replace(/[%_,().]/g, " ").trim().slice(0, 100);
}

export async function getAdminPeriodeData(params: {
  editId: string;
  kelas: string;
  q: string;
  page: number;
}): Promise<AdminPeriodeData> {
  await connection();

  const admin = createAdminClient();
  const page = Math.max(1, params.page || 1);
  const term = cleanSearch(params.q);
  const pageSize = PERIODE_SISWA_PAGE_SIZE;

  const [periodResult, classResult] = await Promise.all([
    admin
      .from("periode_pkl")
      .select("id, nama, tahun_ajaran, tanggal_mulai, tanggal_selesai, aktif")
      .order("tanggal_mulai", { ascending: false }),
    admin.from("siswa").select("kelas").not("kelas", "is", null),
  ]);

  if (periodResult.error || classResult.error) {
    throw new Error("Gagal memuat data periode PKL.");
  }

  const periodRows = periodResult.data ?? [];
  const counts = await Promise.all(
    periodRows.map(async (period) => {
      const { count, error } = await admin
        .from("siswa")
        .select("id", { count: "exact", head: true })
        .eq("periode_id", period.id);

      if (error) {
        throw new Error("Gagal menghitung siswa pada periode.");
      }

      return [period.id, count ?? 0] as const;
    }),
  );
  const countByPeriod = new Map(counts);
  const periods: AdminPeriode[] = periodRows.map((period) => ({
    ...period,
    jumlah_siswa: countByPeriod.get(period.id) ?? 0,
  }));
  const selectedPeriod =
    periods.find((period) => period.id === params.editId) ?? null;

  const classCounts = new Map<string, number>();
  for (const row of classResult.data ?? []) {
    if (row.kelas) {
      classCounts.set(row.kelas, (classCounts.get(row.kelas) ?? 0) + 1);
    }
  }

  const classes = Array.from(classCounts, ([nama, jumlah]) => ({
    nama,
    jumlah,
  })).sort((a, b) => a.nama.localeCompare(b.nama));

  if (!selectedPeriod) {
    return {
      periods,
      classes,
      selectedPeriod: null,
      students: [],
      totalStudents: 0,
      page,
      pageCount: 1,
      pageSize,
    };
  }

  let matchedStudentIds: string[] | null = null;
  if (term) {
    const [usersResult, nisResult] = await Promise.all([
      admin
        .from("pengguna")
        .select("id")
        .eq("peran", "siswa")
        .ilike("nama_lengkap", `%${term}%`)
        .limit(200),
      admin.from("siswa").select("id").ilike("nis", `%${term}%`).limit(200),
    ]);

    if (usersResult.error || nisResult.error) {
      throw new Error("Gagal mencari siswa.");
    }

    const userIds = (usersResult.data ?? []).map((user) => user.id);
    const studentIdsFromNames = userIds.length
      ? await admin
          .from("siswa")
          .select("id")
          .in("pengguna_id", userIds)
      : { data: [], error: null };

    if (studentIdsFromNames.error) {
      throw new Error("Gagal mencari siswa.");
    }

    matchedStudentIds = Array.from(
      new Set([
        ...(nisResult.data ?? []).map((student) => student.id),
        ...(studentIdsFromNames.data ?? []).map((student) => student.id),
      ]),
    );

    if (!matchedStudentIds.length) {
      return {
        periods,
        classes,
        selectedPeriod,
        students: [],
        totalStudents: 0,
        page,
        pageCount: 1,
        pageSize,
      };
    }
  }

  let query = admin
    .from("siswa")
    .select(
      "id, nis, kelas, periode_id, pengguna:pengguna_id(nama_lengkap)",
      { count: "exact" },
    )
    .order("kelas", { ascending: true })
    .order("nis", { ascending: true })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (params.kelas) {
    query = query.eq("kelas", params.kelas);
  }
  if (matchedStudentIds) {
    query = query.in("id", matchedStudentIds);
  }

  const { data, count, error } = await query;
  if (error) {
    throw new Error("Gagal memuat daftar siswa.");
  }

  const students: PeriodeSiswaRow[] = (data ?? []).map((student) => ({
    id: student.id,
    nis: student.nis,
    nama: student.pengguna?.nama_lengkap ?? "Tanpa nama",
    kelas: student.kelas,
    periode_id: student.periode_id,
    periode_nama:
      periods.find((period) => period.id === student.periode_id)?.nama ?? null,
  }));
  const totalStudents = count ?? 0;

  return {
    periods,
    classes,
    selectedPeriod,
    students,
    totalStudents,
    page,
    pageCount: Math.max(1, Math.ceil(totalStudents / pageSize)),
    pageSize,
  };
}
