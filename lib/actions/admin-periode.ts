"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { assertAdminAction } from "@/lib/actions/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsFrom, postgresUuidPattern } from "@/lib/validators/common";
import {
  periodeFormSchema,
  type PeriodeFormInput,
} from "@/lib/validators/periode";

export type AdminPeriodeActionResult =
  | { ok: true; id: string; updated?: number; warning?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const periodIdSchema = z
  .string()
  .regex(postgresUuidPattern, "Periode PKL tidak valid.");

const setStudentSchema = z
  .object({
    periodId: z.string().regex(postgresUuidPattern),
    className: z.string().trim().min(1).max(30).optional(),
    studentId: z.string().regex(postgresUuidPattern).optional(),
    assign: z.boolean(),
  })
  .refine((value) => Boolean(value.className) !== Boolean(value.studentId));

function revalidatePeriodPages() {
  revalidatePath("/admin/periode");
  revalidatePath("/admin/siswa");
  revalidatePath("/admin/ortu");
  revalidatePath("/siswa/pengajuan");
  revalidatePath("/admin/pengajuan");
}

async function writeAuditLog(input: {
  action: string;
  entityId: string | null;
  detail: Record<string, string | number | boolean | null>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return false;
  }

  const { error } = await createAdminClient().from("log_aktivitas").insert({
    pengguna_id: user.id,
    aksi: input.action,
    entitas:
      input.action === "atur_periode_pkl" ||
      input.action === "hapus_periode_pkl"
        ? "periode_pkl"
        : "siswa",
    entitas_id: input.entityId,
    detail: input.detail,
  });

  return !error;
}

export async function savePeriodeAction(
  periodId: unknown,
  input: unknown,
): Promise<AdminPeriodeActionResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = periodeFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Periksa kembali data periode.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const parsedId =
    periodId === null
      ? null
      : periodIdSchema.safeParse(periodId);
  if (parsedId && !parsedId.success) {
    return { ok: false, message: "Periode PKL tidak valid." };
  }

  const values: PeriodeFormInput = parsed.data;
  const admin = createAdminClient();
  const query = parsedId
    ? admin
        .from("periode_pkl")
        .update(values)
        .eq("id", parsedId.data)
    : admin.from("periode_pkl").insert(values);
  const { data, error } = await query.select("id").single();

  if (error || !data) {
    if (error?.code === "23505") {
      return {
        ok: false,
        message: "Nama periode sudah digunakan pada tahun ajaran tersebut.",
        fieldErrors: { nama: "Gunakan nama periode yang berbeda." },
      };
    }

    return { ok: false, message: "Periode belum dapat disimpan. Coba lagi." };
  }

  const auditOk = await writeAuditLog({
    action: "atur_periode_pkl",
    entityId: data.id,
    detail: {
      nama: values.nama,
      tahun_ajaran: values.tahun_ajaran,
      aktif: values.aktif,
    },
  });

  revalidatePeriodPages();
  return {
    ok: true,
    id: data.id,
    warning: auditOk ? undefined : "Periode tersimpan, tetapi log aktivitas gagal dicatat.",
  };
}

export async function deletePeriodeAction(
  periodId: unknown,
): Promise<AdminPeriodeActionResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsedId = periodIdSchema.safeParse(periodId);
  if (!parsedId.success) {
    return { ok: false, message: "Periode PKL tidak valid." };
  }

  const { data: deletedPeriod, error } = await createAdminClient()
    .from("periode_pkl")
    .delete()
    .eq("id", parsedId.data)
    .select("id, nama, tahun_ajaran")
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      message:
        error.code === "23503"
          ? "Periode tidak dapat dihapus karena masih digunakan oleh pengajuan PKL."
          : "Periode belum dapat dihapus. Coba lagi.",
    };
  }

  if (!deletedPeriod) {
    return { ok: false, message: "Periode tidak ditemukan atau sudah dihapus." };
  }

  const auditOk = await writeAuditLog({
    action: "hapus_periode_pkl",
    entityId: deletedPeriod.id,
    detail: {
      nama: deletedPeriod.nama,
      tahun_ajaran: deletedPeriod.tahun_ajaran,
    },
  });

  revalidatePeriodPages();
  return {
    ok: true,
    id: deletedPeriod.id,
    warning: auditOk ? undefined : "Periode dihapus, tetapi log aktivitas gagal dicatat.",
  };
}

export async function setSiswaPeriodeAction(input: {
  periodId: unknown;
  className?: unknown;
  studentId?: unknown;
  assign: boolean;
}): Promise<AdminPeriodeActionResult> {
  const auth = await assertAdminAction();
  if (auth) return auth;

  const parsed = setStudentSchema.safeParse({
    periodId: input.periodId,
    className: input.className,
    studentId: input.studentId,
    assign: input.assign,
  });
  if (!parsed.success) {
    return { ok: false, message: "Pilihan siswa atau kelas tidak valid." };
  }

  const admin = createAdminClient();
  const { data: updated, error } = await admin.rpc(
    "admin_set_siswa_periode",
    {
      p_periode_id: parsed.data.periodId,
      p_kelas: parsed.data.className ?? null,
      p_siswa_id: parsed.data.studentId ?? null,
      p_assign: parsed.data.assign,
    },
  );

  if (error) {
    const conflict = error.message.includes(
      "Sebagian siswa sudah masuk periode lain",
    );
    return {
      ok: false,
      message: conflict
        ? "Ada siswa yang sudah ditetapkan ke periode lain. Periode lama perlu dilepas terlebih dahulu."
        : "Penetapan siswa belum dapat disimpan. Coba lagi.",
    };
  }

  if (updated === null) {
    return { ok: false, message: "Penetapan siswa tidak memberikan hasil." };
  }

  const auditOk = await writeAuditLog({
    action: "atur_siswa_periode",
    entityId: parsed.data.studentId ?? null,
    detail: {
      periode_id: parsed.data.periodId,
      kelas: parsed.data.className ?? null,
      ditetapkan: parsed.data.assign,
      jumlah: updated,
    },
  });

  revalidatePeriodPages();
  return {
    ok: true,
    id: parsed.data.periodId,
    updated,
    warning: auditOk ? undefined : "Perubahan tersimpan, tetapi log aktivitas gagal dicatat.",
  };
}
