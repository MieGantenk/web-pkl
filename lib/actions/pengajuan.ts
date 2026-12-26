"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { validateStoredFile } from "@/lib/file-validation";
import { notifyAdmins, notifyUsers } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  fieldErrorsFrom,
  postgresUuidPattern,
} from "@/lib/validators/common";
import {
  anggotaPengajuanSchema,
  dokumenPengajuanSchema,
  pengajuanFormSchema,
  type PengajuanFormInput,
} from "@/lib/validators/pengajuan";
import type { StatusPengajuan } from "@/lib/status";

export type PengajuanActionResult =
  | { ok: true; id: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const idSchema = z
  .string()
  .regex(postgresUuidPattern, "Data pengajuan tidak valid.");

const FINAL_STATUSES: StatusPengajuan[] = [
  "ditolak",
  "dibatalkan",
  "selesai",
];

async function requireSiswa() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false as const, message: "Sesi tidak valid. Silakan masuk lagi." };
  }

  const { data: profile } = await supabase
    .from("pengguna")
    .select("id, peran, aktif")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || profile.peran !== "siswa" || !profile.aktif) {
    return { ok: false as const, message: "Anda tidak berwenang." };
  }

  const { data: siswa } = await supabase
    .from("siswa")
    .select("id, aktif")
    .eq("pengguna_id", user.id)
    .maybeSingle();

  if (!siswa || !siswa.aktif) {
    return { ok: false as const, message: "Profil siswa tidak aktif." };
  }

  return {
    ok: true as const,
    supabase,
    profileId: user.id,
    siswaId: siswa.id,
  };
}

async function hasActiveApplication(
  supabase: Awaited<ReturnType<typeof createClient>>,
  siswaId: string,
) {
  const { data: memberships, error } = await supabase
    .from("pengajuan_anggota")
    .select("pengajuan_id")
    .eq("siswa_id", siswaId);

  if (error) {
    return { failed: true, active: false };
  }

  const ids = Array.from(
    new Set((memberships ?? []).map((item) => item.pengajuan_id)),
  );

  if (!ids.length) {
    return { failed: false, active: false };
  }

  const { data: applications, error: applicationError } = await supabase
    .from("pengajuan_pkl")
    .select("id, status")
    .in("id", ids);

  if (applicationError) {
    return { failed: true, active: false };
  }

  return {
    failed: false,
    active: (applications ?? []).some(
      (application) => !FINAL_STATUSES.includes(application.status),
    ),
  };
}

async function resolvePerusahaan(
  supabase: Awaited<ReturnType<typeof createClient>>,
  penggunaId: string,
  data: PengajuanFormInput,
): Promise<
  | { ok: false; message: string; fieldErrors?: Record<string, string> }
  | { ok: true; id: string }
> {
  if (data.perusahaan_id !== "baru") {
    const { data: company, error } = await supabase
      .from("perusahaan")
      .select("id, aktif")
      .eq("id", data.perusahaan_id)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        message: "Perusahaan belum dapat diperiksa.",
      };
    }

    if (!company || !company.aktif) {
      return {
        ok: false,
        message: "Periksa kembali data pengajuan.",
        fieldErrors: {
          perusahaan_id: "Perusahaan tidak aktif atau tidak ditemukan.",
        },
      };
    }

    return { ok: true, id: company.id };
  }

  const nama = data.perusahaan_nama.trim();
  const alamat = data.perusahaan_alamat.trim();

  if (!nama || !alamat) {
    return {
      ok: false,
      message: "Periksa kembali data perusahaan.",
      fieldErrors: {
        ...(!nama ? { perusahaan_nama: "Nama perusahaan wajib diisi." } : {}),
        ...(!alamat
          ? { perusahaan_alamat: "Alamat perusahaan wajib diisi." }
          : {}),
      },
    };
  }

  const admin = createAdminClient();
  const { data: companies, error: companiesError } = await admin
    .from("perusahaan")
    .select("id, nama, aktif");

  if (companiesError) {
    return {
      ok: false,
      message: "Perusahaan belum dapat diperiksa.",
    };
  }

  const existing = (companies ?? []).find(
    (company) => company.nama.trim().toLowerCase() === nama.toLowerCase(),
  );

  if (existing) {
    if (!existing.aktif) {
      return {
        ok: false,
        message: "Periksa kembali data perusahaan.",
        fieldErrors: {
          perusahaan_nama:
            "Perusahaan ini sedang nonaktif. Hubungi admin sekolah.",
        },
      };
    }

    return { ok: true, id: existing.id };
  }

  const { data: created, error: insertError } = await admin
    .from("perusahaan")
    .insert({ nama, alamat, aktif: true })
    .select("id")
    .single();

  if (insertError || !created) {
    return {
      ok: false,
      message: "Perusahaan baru belum dapat disimpan. Coba lagi.",
    };
  }

  try {
    await admin.from("log_aktivitas").insert({
      pengguna_id: penggunaId,
      aksi: "tambah_perusahaan",
      entitas: "perusahaan",
      entitas_id: created.id,
      detail: { nama, sumber: "pengajuan_siswa" },
    });
  } catch {
    // Audit log tidak boleh menggagalkan pengajuan.
  }

  return { ok: true, id: created.id };
}

async function getActiveOptions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  perusahaanId: string,
  periodeId: string,
  siswaId: string,
): Promise<
  | { ok: false; message: string; fieldErrors?: Record<string, string> }
  | {
      ok: true;
      periode: {
        id: string;
        aktif: boolean;
        tanggal_mulai: string;
        tanggal_selesai: string;
      };
    }
> {
  const [perusahaanResult, periodeResult, siswaResult] = await Promise.all([
    supabase
      .from("perusahaan")
      .select("id, aktif")
      .eq("id", perusahaanId)
      .maybeSingle(),
    supabase
      .from("periode_pkl")
      .select("id, aktif, tanggal_mulai, tanggal_selesai")
      .eq("id", periodeId)
      .maybeSingle(),
    supabase
      .from("siswa")
      .select("id, periode_id")
      .eq("id", siswaId)
      .maybeSingle(),
  ]);

  if (perusahaanResult.error || periodeResult.error || siswaResult.error) {
    return {
      ok: false,
      message: "Pilihan pengajuan belum dapat diperiksa.",
    };
  }

  if (!perusahaanResult.data || !perusahaanResult.data.aktif) {
    return {
      ok: false,
      message: "Periksa kembali data pengajuan.",
      fieldErrors: {
        perusahaan_id: "Perusahaan tidak aktif atau tidak ditemukan.",
      },
    };
  }

  if (!periodeResult.data || !periodeResult.data.aktif) {
    return {
      ok: false,
      message: "Periksa kembali data pengajuan.",
      fieldErrors: {
        periode_id: "Periode PKL tidak aktif atau tidak ditemukan.",
      },
    };
  }

  if (siswaResult.data?.periode_id !== periodeId) {
    return {
      ok: false,
      message: "Periksa kembali data pengajuan.",
      fieldErrors: {
        periode_id: "Periode ini belum ditetapkan untuk akun Anda.",
      },
    };
  }

  return { ok: true, periode: periodeResult.data };
}

function revalidatePengajuan() {
  revalidatePath("/siswa/pengajuan");
  revalidatePath("/siswa");
  revalidatePath("/admin/perusahaan");
  revalidatePath("/admin");
}

export async function createPengajuanAction(
  input: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsed = pengajuanFormSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali data pengajuan.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const data: PengajuanFormInput = parsed.data;
  const active = await hasActiveApplication(session.supabase, session.siswaId);

  if (active.failed) {
    return { ok: false, message: "Data pengajuan belum dapat diperiksa." };
  }

  if (active.active) {
    return {
      ok: false,
      message: "Anda masih memiliki pengajuan aktif.",
    };
  }

  const perusahaan = await resolvePerusahaan(
    session.supabase,
    session.profileId,
    data,
  );

  if (!perusahaan.ok) {
    return {
      ok: false,
      message: perusahaan.message,
      fieldErrors: perusahaan.fieldErrors,
    };
  }

  const options = await getActiveOptions(
    session.supabase,
    perusahaan.id,
    data.periode_id,
    session.siswaId,
  );

  if (!options.ok) {
    return {
      ok: false,
      message: options.message,
      fieldErrors: options.fieldErrors,
    };
  }

  const createResult = await createAdminClient()
    .from("pengajuan_pkl")
    .insert({
      perusahaan_id: perusahaan.id,
      periode_id: data.periode_id,
      dibuat_oleh: session.profileId,
      status: "draft",
      tanggal_mulai: options.periode.tanggal_mulai,
      tanggal_selesai: options.periode.tanggal_selesai,
    })
    .select("id")
    .single();

  if (createResult.error) {
    return { ok: false, message: "Pengajuan belum dapat dibuat. Coba lagi." };
  }

  const memberResult = await session.supabase.from("pengajuan_anggota").insert({
    pengajuan_id: createResult.data.id,
    siswa_id: session.siswaId,
    peran: "ketua",
  });

  if (memberResult.error) {
    const admin = createAdminClient();
    await admin.from("pengajuan_pkl").delete().eq("id", createResult.data.id);

    return { ok: false, message: "Anggota pengajuan belum dapat disimpan." };
  }

  revalidatePengajuan();
  return { ok: true, id: createResult.data.id };
}

export async function updatePengajuanDraftAction(
  pengajuanId: unknown,
  input: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(pengajuanId);
  const parsed = pengajuanFormSchema.safeParse(input);

  if (!parsedId.success) {
    return { ok: false, message: "Data pengajuan tidak valid." };
  }

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali data pengajuan.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const { data: current, error } = await session.supabase
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh, periode_id")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error || !current || current.dibuat_oleh !== session.profileId) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  if (current.status !== "draft") {
    return { ok: false, message: "Pengajuan yang sudah dikirim tidak dapat diubah." };
  }

  const data: PengajuanFormInput = parsed.data;
  const perusahaan = await resolvePerusahaan(
    session.supabase,
    session.profileId,
    data,
  );

  if (!perusahaan.ok) {
    return {
      ok: false,
      message: perusahaan.message,
      fieldErrors: perusahaan.fieldErrors,
    };
  }

  const options = await getActiveOptions(
    session.supabase,
    perusahaan.id,
    data.periode_id,
    session.siswaId,
  );

  if (!options.ok) {
    return {
      ok: false,
      message: options.message,
      fieldErrors: options.fieldErrors,
    };
  }

  const result = await createAdminClient()
    .from("pengajuan_pkl")
    .update({
      perusahaan_id: perusahaan.id,
      periode_id: data.periode_id,
      guru_pembimbing_id: null,
      tanggal_mulai: options.periode.tanggal_mulai,
      tanggal_selesai: options.periode.tanggal_selesai,
    })
    .eq("id", current.id)
    .select("id")
    .maybeSingle();

  if (result.error || !result.data) {
    return { ok: false, message: "Pengajuan belum dapat diperbarui. Coba lagi." };
  }

  revalidatePengajuan();
  return { ok: true, id: current.id };
}

export async function submitPengajuanAction(
  pengajuanId: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(pengajuanId);

  if (!parsedId.success) {
    return { ok: false, message: "Data pengajuan tidak valid." };
  }

  const { data: current, error } = await session.supabase
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh, periode_id")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error || !current || current.dibuat_oleh !== session.profileId) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  if (current.status !== "draft") {
    return { ok: false, message: "Pengajuan sudah dikirim." };
  }

  const [studentResult, periodResult] = await Promise.all([
    session.supabase
      .from("siswa")
      .select("periode_id, jurusan_id")
      .eq("id", session.siswaId)
      .maybeSingle(),
    session.supabase
      .from("periode_pkl")
      .select("id, aktif")
      .eq("id", current.periode_id)
      .maybeSingle(),
  ]);

  if (studentResult.error || periodResult.error) {
    return { ok: false, message: "Periode PKL belum dapat diperiksa." };
  }

  if (
    studentResult.data?.periode_id !== current.periode_id ||
    !periodResult.data?.aktif
  ) {
    return {
      ok: false,
      message: "Periode pada draft tidak lagi aktif atau tidak sesuai penetapan Anda.",
    };
  }

  const jurusanId = studentResult.data.jurusan_id;

  if (!jurusanId) {
    return { ok: false, message: "Jurusan Anda belum terdaftar. Hubungi admin sekolah." };
  }

  const admin = createAdminClient();
  const { data: ketuaProdi, error: ketuaError } = await admin
    .from("guru")
    .select("pengguna_id")
    .eq("jurusan_id", jurusanId)
    .eq("ketua_prodi", true)
    .maybeSingle();

  if (ketuaError) {
    return { ok: false, message: "Penugasan Ketua Prodi belum dapat diperiksa." };
  }

  if (!ketuaProdi) {
    return {
      ok: false,
      message: "Ketua Prodi jurusan Anda belum ditetapkan. Hubungi admin sekolah.",
    };
  }

  const { data: ketuaProfile, error: ketuaProfileError } = await admin
    .from("pengguna")
    .select("peran, aktif")
    .eq("id", ketuaProdi.pengguna_id)
    .maybeSingle();

  if (ketuaProfileError) {
    return { ok: false, message: "Akun Ketua Prodi belum dapat diperiksa." };
  }

  if (!ketuaProfile?.aktif || ketuaProfile.peran !== "guru") {
    return {
      ok: false,
      message: "Ketua Prodi belum memiliki akun aktif. Hubungi admin sekolah.",
    };
  }

  const { count, error: countError } = await session.supabase
    .from("pengajuan_anggota")
    .select("id", { count: "exact", head: true })
    .eq("pengajuan_id", current.id);

  if (countError || !count) {
    return { ok: false, message: "Pengajuan belum memiliki anggota." };
  }

  const result = await admin
    .from("pengajuan_pkl")
    .update({ status: "diajukan", guru_pembimbing_id: null })
    .eq("id", current.id)
    .eq("status", "draft")
    .select("id")
    .maybeSingle();

  if (result.error || !result.data) {
    return { ok: false, message: "Pengajuan belum dapat dikirim. Coba lagi." };
  }

  await notifyUsers(
    [ketuaProdi.pengguna_id],
    {
      judul: "Pengajuan PKL baru",
      pesan: "Pengajuan baru menunggu keputusan Ketua Prodi.",
    },
    "/guru/pengajuan",
  );

  revalidatePengajuan();
  return { ok: true, id: current.id };
}

export async function addAnggotaAction(
  pengajuanId: unknown,
  input: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(pengajuanId);
  const parsed = anggotaPengajuanSchema.safeParse(input);

  if (!parsedId.success) {
    return { ok: false, message: "Data pengajuan tidak valid." };
  }

  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali NIS anggota.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const { data: current, error } = await session.supabase
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh, periode_id")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error || !current || current.dibuat_oleh !== session.profileId) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  if (current.status !== "draft") {
    return { ok: false, message: "Anggota hanya dapat diubah saat pengajuan masih draft." };
  }

  const admin = createAdminClient();
  const { data: currentStudent, error: currentStudentError } =
    await session.supabase
      .from("siswa")
      .select("periode_id")
      .eq("id", session.siswaId)
      .maybeSingle();

  if (currentStudentError || !currentStudent) {
    return { ok: false, message: "Periode PKL siswa belum dapat diperiksa." };
  }

  if (currentStudent.periode_id !== current.periode_id) {
    return {
      ok: false,
      message: "Draft ini tidak sesuai dengan periode PKL Anda saat ini. Hubungi admin sekolah.",
    };
  }

  const { data: candidate, error: candidateError } = await admin
    .from("siswa")
    .select("id, nis, aktif, periode_id, pengguna:pengguna_id(nama_lengkap)")
    .eq("nis", parsed.data.nis)
    .maybeSingle();

  if (candidateError) {
    return { ok: false, message: "Siswa belum dapat diperiksa. Coba lagi." };
  }

  if (!candidate || !candidate.aktif) {
    return {
      ok: false,
      message: "Periksa kembali NIS anggota.",
      fieldErrors: { nis: "Siswa dengan NIS tersebut tidak ditemukan atau nonaktif." },
    };
  }

  if (candidate.periode_id !== current.periode_id) {
    return {
      ok: false,
      message: "Siswa harus ditetapkan ke periode yang sama untuk bergabung.",
      fieldErrors: {
        nis: "Siswa belum ditetapkan ke periode PKL yang sama.",
      },
    };
  }

  if (candidate.id === session.siswaId) {
    return {
      ok: false,
      message: "Anda sudah menjadi ketua pengajuan.",
      fieldErrors: { nis: "Anda sudah menjadi ketua kelompok." },
    };
  }

  const { data: existingMember, error: existingError } = await admin
    .from("pengajuan_anggota")
    .select("id")
    .eq("pengajuan_id", current.id)
    .eq("siswa_id", candidate.id)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Anggota belum dapat diperiksa." };
  }

  if (existingMember) {
    return {
      ok: false,
      message: "Siswa sudah menjadi anggota kelompok.",
      fieldErrors: { nis: "Siswa sudah menjadi anggota kelompok ini." },
    };
  }

  const { data: candidateMemberships, error: candidateMembershipError } =
    await admin
      .from("pengajuan_anggota")
      .select("pengajuan_id")
      .eq("siswa_id", candidate.id);

  if (candidateMembershipError) {
    return { ok: false, message: "Riwayat pengajuan anggota belum dapat diperiksa." };
  }

  const candidateApplicationIds = Array.from(
    new Set(
      (candidateMemberships ?? []).map((item) => item.pengajuan_id),
    ),
  );
  let candidateHasActiveApplication = false;

  if (candidateApplicationIds.length) {
    const { data: candidateApplications, error: candidateApplicationError } =
      await admin
        .from("pengajuan_pkl")
        .select("id, status")
        .in("id", candidateApplicationIds);

    if (candidateApplicationError) {
      return { ok: false, message: "Pengajuan anggota belum dapat diperiksa." };
    }

    candidateHasActiveApplication = (candidateApplications ?? []).some(
      (application) => !FINAL_STATUSES.includes(application.status),
    );
  }

  if (candidateHasActiveApplication) {
    return {
      ok: false,
      message: "Siswa tersebut sudah memiliki pengajuan aktif.",
      fieldErrors: { nis: "Siswa tersebut sudah memiliki pengajuan aktif." },
    };
  }

  const result = await session.supabase
    .from("pengajuan_anggota")
    .insert({
      pengajuan_id: current.id,
      siswa_id: candidate.id,
      peran: "anggota",
    })
    .select("id")
    .single();

  if (result.error) {
    return { ok: false, message: "Anggota belum dapat ditambahkan. Coba lagi." };
  }

  revalidatePengajuan();
  return { ok: true, id: result.data.id };
}

export async function removeAnggotaAction(
  pengajuanId: unknown,
  siswaId: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(pengajuanId);
  const parsedSiswaId = idSchema.safeParse(siswaId);

  if (!parsedId.success || !parsedSiswaId.success) {
    return { ok: false, message: "Data anggota tidak valid." };
  }

  const { data: current, error } = await session.supabase
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error || !current || current.dibuat_oleh !== session.profileId) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  if (current.status !== "draft") {
    return { ok: false, message: "Anggota hanya dapat diubah saat pengajuan masih draft." };
  }

  const { data: member, error: memberError } = await session.supabase
    .from("pengajuan_anggota")
    .select("id, peran")
    .eq("pengajuan_id", current.id)
    .eq("siswa_id", parsedSiswaId.data)
    .maybeSingle();

  if (memberError || !member) {
    return { ok: false, message: "Anggota tidak ditemukan." };
  }

  if (member.peran === "ketua") {
    return { ok: false, message: "Ketua kelompok tidak dapat dihapus." };
  }

  const result = await session.supabase
    .from("pengajuan_anggota")
    .delete()
    .eq("id", member.id);
  if (result.error) {
    return { ok: false, message: "Anggota belum dapat dihapus. Coba lagi." };
  }

  revalidatePengajuan();
  return { ok: true, id: member.id };
}

export async function leavePengajuanAction(
  pengajuanId: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(pengajuanId);
  if (!parsedId.success) {
    return { ok: false, message: "Data pengajuan tidak valid." };
  }

  const { data: application, error: applicationError } =
    await session.supabase
      .from("pengajuan_pkl")
      .select("id, status, dibuat_oleh")
      .eq("id", parsedId.data)
      .maybeSingle();

  if (applicationError || !application) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  if (application.dibuat_oleh === session.profileId) {
    return {
      ok: false,
      message:
        "Ketua kelompok tidak dapat keluar. Hubungi admin atau hapus pengajuan.",
    };
  }

  if (FINAL_STATUSES.includes(application.status)) {
    return {
      ok: false,
      message: "Anda tidak dapat keluar setelah pengajuan berakhir.",
    };
  }

  if (
    application.status === "diterima" ||
    application.status === "keberangkatan_terbit" ||
    application.status === "berlangsung" ||
    application.status === "penarikan_terbit"
  ) {
    return {
      ok: false,
      message:
        "Anda tidak dapat keluar setelah pengajuan diterima atau PKL berlangsung.",
    };
  }

  const { data: membership, error: membershipError } =
    await session.supabase
      .from("pengajuan_anggota")
      .select("id, peran")
      .eq("pengajuan_id", parsedId.data)
      .eq("siswa_id", session.siswaId)
      .maybeSingle();

  if (membershipError || !membership) {
    return { ok: false, message: "Anda bukan anggota pengajuan ini." };
  }

  if (membership.peran === "ketua") {
    return {
      ok: false,
      message: "Ketua kelompok tidak dapat keluar dari pengajuan.",
    };
  }

  const { error: deleteError } = await session.supabase
    .from("pengajuan_anggota")
    .delete()
    .eq("id", membership.id);

  if (deleteError) {
    return {
      ok: false,
      message: "Anda belum dapat keluar dari kelompok. Coba lagi.",
    };
  }

  revalidatePengajuan();
  return { ok: true, id: membership.id };
}

export async function recordDokumenAction(
  input: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsed = dokumenPengajuanSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: "Berkas tidak valid.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const data = parsed.data;
  const { data: membership, error: membershipError } = await session.supabase
    .from("pengajuan_anggota")
    .select("id")
    .eq("pengajuan_id", data.pengajuan_id)
    .eq("siswa_id", session.siswaId)
    .maybeSingle();

  if (membershipError || !membership) {
    return { ok: false, message: "Anda bukan anggota pengajuan ini." };
  }

  const { data: current, error } = await session.supabase
    .from("pengajuan_pkl")
    .select("id, status, dibuat_oleh")
    .eq("id", data.pengajuan_id)
    .maybeSingle();

  if (error || !current) {
    return { ok: false, message: "Pengajuan tidak ditemukan." };
  }

  let expectedStatus: StatusPengajuan | null = null;
  let nextStatus: StatusPengajuan | null = null;

  if (data.jenis === "izin_orang_tua_ttd") {
    expectedStatus =
      current.status === "pengajuan_terbit" ||
      current.status === "balasan_diunggah" ||
      current.status === "diterima" ||
      current.status === "keberangkatan_terbit" ||
      current.status === "berlangsung" ||
      current.status === "penarikan_terbit"
        ? current.status
        : null;
  } else if (data.jenis === "surat_balasan_perusahaan") {
    expectedStatus = "pengajuan_terbit";
    nextStatus = "balasan_diunggah";
  } else if (data.jenis === "surat_pengajuan_unggah") {
    expectedStatus = "pengajuan_terbit";
  } else if (data.jenis === "surat_pernyataan") {
    expectedStatus =
      current.status === "diterima" ||
      current.status === "keberangkatan_terbit" ||
      current.status === "berlangsung"
        ? current.status
        : null;
  }

  if (!expectedStatus || current.status !== expectedStatus) {
    return {
      ok: false,
      message: "Dokumen belum bisa diunggah pada status pengajuan ini.",
    };
  }

  const admin = createAdminClient();

  if (data.jenis === "izin_orang_tua_ttd") {
    const [letterResult, documentResult] = await Promise.all([
      admin
        .from("surat")
        .select("id")
        .eq("pengajuan_id", current.id)
        .eq("jenis", "izin_orang_tua")
        .eq("status", "terbit")
        .limit(1),
      admin
        .from("dokumen")
        .select("id")
        .eq("pengajuan_id", current.id)
        .eq("jenis", data.jenis)
        .in("status", ["menunggu", "diterima"])
        .limit(1),
    ]);

    if (letterResult.error || documentResult.error) {
      return { ok: false, message: "Status izin orang tua belum dapat diperiksa." };
    }

    if (!letterResult.data?.length) {
      return {
        ok: false,
        message: "Terbitkan surat izin orang tua terlebih dahulu.",
      };
    }

    if (documentResult.data?.length) {
      return {
        ok: false,
        message: "Izin orang tua sudah diunggah dan sedang atau telah diverifikasi.",
      };
    }
  }

  if (data.jenis === "surat_pengajuan_unggah") {
    const [letterResult, documentResult] = await Promise.all([
      admin
        .from("surat")
        .select("id")
        .eq("pengajuan_id", current.id)
        .eq("jenis", "pengajuan")
        .eq("status", "terbit")
        .limit(1),
      admin
        .from("dokumen")
        .select("id")
        .eq("pengajuan_id", current.id)
        .eq("jenis", data.jenis)
        .in("status", ["menunggu", "diterima"])
        .limit(1),
    ]);

    if (letterResult.error || documentResult.error) {
      return {
        ok: false,
        message: "Status surat pengajuan belum dapat diperiksa.",
      };
    }

    if (!letterResult.data?.length) {
      return {
        ok: false,
        message: "Surat pengajuan belum diterbitkan.",
      };
    }

    if (documentResult.data?.length) {
      return {
        ok: false,
        message: "Surat pengajuan sudah diunggah dan sedang atau telah diverifikasi.",
      };
    }
  }

  const prefix = `${data.pengajuan_id}/`;
  if (
    !data.file_path.startsWith(prefix) ||
    data.file_path.includes("..")
  ) {
    return { ok: false, message: "Lokasi berkas tidak valid." };
  }

  const fileName = data.file_path.slice(prefix.length);

  if (!fileName || fileName.includes("/")) {
    return { ok: false, message: "Lokasi berkas tidak valid." };
  }

  const { data: stored, error: storedError } = await admin.storage
    .from("dokumen")
    .list(data.pengajuan_id, {
      search: fileName,
      limit: 1,
    });

  if (
    storedError ||
    !stored?.some((object) => object.name === fileName)
  ) {
    return { ok: false, message: "Berkas belum ditemukan di penyimpanan." };
  }

  const validated = await validateStoredFile({
    download: () =>
      admin.storage.from("dokumen").download(data.file_path),
    mimeType: data.mime_type,
    expectedSize: data.ukuran,
    label: "Berkas dokumen",
  });

  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const insertResult = await session.supabase
    .from("dokumen")
    .insert({
      pengajuan_id: data.pengajuan_id,
      jenis: data.jenis,
      file_path: data.file_path,
      file_name: data.file_name,
      mime_type: data.mime_type,
      ukuran: data.ukuran,
      diunggah_oleh: session.profileId,
    })
    .select("id")
    .single();

  if (insertResult.error) {
    return { ok: false, message: "Dokumen belum dapat dicatat. Coba lagi." };
  }

  if (nextStatus) {
    const statusResult = await admin
      .from("pengajuan_pkl")
      .update({ status: nextStatus })
      .eq("id", data.pengajuan_id)
      .eq("status", expectedStatus);

    if (statusResult.error) {
      return {
        ok: false,
        message: "Dokumen tersimpan, tetapi status pengajuan belum berubah. Hubungi admin.",
      };
    }
  }

  await notifyAdmins(
    {
      judul:
        data.jenis === "izin_orang_tua_ttd"
          ? "Izin orang tua diunggah"
          : data.jenis === "surat_balasan_perusahaan"
            ? "Balasan perusahaan diunggah"
            : data.jenis === "surat_pengajuan_unggah"
              ? "Surat pengajuan diunggah"
              : "Surat pernyataan diunggah",
      pesan:
        data.jenis === "izin_orang_tua_ttd"
          ? "Dokumen izin orang tua sudah diunggah dan menunggu pemeriksaan admin."
          : data.jenis === "surat_balasan_perusahaan"
            ? "Balasan perusahaan sudah diunggah dan menunggu pemeriksaan admin."
            : data.jenis === "surat_pengajuan_unggah"
              ? "Salinan surat pengajuan sudah diunggah."
              : "Surat pernyataan siswa sudah diunggah.",
    },
    "/admin/pengajuan",
  );

  revalidatePengajuan();
  return { ok: true, id: insertResult.data.id };
}

export async function cancelDokumenAction(
  dokumenId: unknown,
): Promise<PengajuanActionResult> {
  const session = await requireSiswa();
  if (!session.ok) return session;

  const parsedId = idSchema.safeParse(dokumenId);
  if (!parsedId.success) {
    return { ok: false, message: "Dokumen tidak valid." };
  }

  const admin = createAdminClient();
  const { data: document, error: documentError } = await admin
    .from("dokumen")
    .select("id, pengajuan_id, jenis, status, file_path")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (documentError || !document) {
    return { ok: false, message: "Dokumen tidak ditemukan." };
  }

  if (document.status !== "menunggu" && document.status !== "revisi") {
    return {
      ok: false,
      message: "Dokumen tidak dapat dibatalkan setelah diterima.",
    };
  }

  const { data: membership, error: membershipError } = await admin
    .from("pengajuan_anggota")
    .select("id")
    .eq("pengajuan_id", document.pengajuan_id)
    .eq("siswa_id", session.siswaId)
    .maybeSingle();

  if (membershipError || !membership) {
    return { ok: false, message: "Anda bukan anggota pengajuan ini." };
  }

  if (
    document.jenis !== "izin_orang_tua_ttd" &&
    document.jenis !== "surat_pengajuan_unggah" &&
    document.jenis !== "surat_balasan_perusahaan" &&
    document.jenis !== "surat_pernyataan"
  ) {
    return { ok: false, message: "Jenis dokumen tidak dapat dibatalkan." };
  }

  const { error: deleteError } = await admin
    .from("dokumen")
    .delete()
    .eq("id", document.id)
    .in("status", ["menunggu", "revisi"]);

  if (deleteError) {
    return { ok: false, message: "Dokumen belum dapat dibatalkan." };
  }

  if (document.file_path) {
    await admin.storage.from("dokumen").remove([document.file_path]);
  }

  if (document.jenis === "izin_orang_tua_ttd") {
    await admin
      .from("pengajuan_pkl")
      .update({ status: "izin_ortu_terbit" })
      .eq("id", document.pengajuan_id)
      .eq("status", "izin_ortu_diunggah");
  }

  revalidatePengajuan();
  return { ok: true, id: document.id };
}
