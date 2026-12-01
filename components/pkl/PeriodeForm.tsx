"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { savePeriodeAction } from "@/lib/actions/admin-periode";
import {
  periodeFormSchema,
  type PeriodeFormInput,
} from "@/lib/validators/periode";

export function PeriodeForm({
  periodId,
  defaultValues,
}: {
  periodId: string | null;
  defaultValues: PeriodeFormInput;
}) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PeriodeFormInput>({
    resolver: zodResolver(periodeFormSchema),
    defaultValues,
  });

  async function onSubmit(values: PeriodeFormInput) {
    try {
      const result = await savePeriodeAction(periodId, values);
      if (!result.ok) {
        for (const [field, message] of Object.entries(
          result.fieldErrors ?? {},
        )) {
          setError(field as keyof PeriodeFormInput, {
            type: "server",
            message,
          });
        }
        toast.error(result.message);
        return;
      }

      toast.success(
        periodId ? "Periode PKL diperbarui." : "Periode PKL dibuat.",
      );
      if (result.warning) toast.warning(result.warning);

      if (!periodId) {
        router.push(`/admin/periode?edit=${result.id}`);
      } else {
        router.refresh();
      }
    } catch {
      toast.error("Periode belum dapat disimpan. Periksa koneksi lalu coba lagi.");
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-5"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nama periode"
          htmlFor="nama"
          required
          error={errors.nama?.message}
        >
          <Input
            id="nama"
            autoComplete="off"
            aria-invalid={Boolean(errors.nama)}
            aria-describedby={errors.nama ? "nama-error" : undefined}
            {...register("nama")}
          />
        </Field>
        <Field
          label="Tahun ajaran"
          htmlFor="tahun_ajaran"
          required
          hint="Contoh: 2026/2027."
          error={errors.tahun_ajaran?.message}
        >
          <Input
            id="tahun_ajaran"
            autoComplete="off"
            aria-invalid={Boolean(errors.tahun_ajaran)}
            aria-describedby={
              errors.tahun_ajaran ? "tahun_ajaran-error" : "tahun_ajaran-hint"
            }
            {...register("tahun_ajaran")}
          />
        </Field>
        <Field
          label="Tanggal keberangkatan"
          htmlFor="tanggal_mulai"
          required
          error={errors.tanggal_mulai?.message}
        >
          <Input
            id="tanggal_mulai"
            type="date"
            aria-invalid={Boolean(errors.tanggal_mulai)}
            aria-describedby={
              errors.tanggal_mulai ? "tanggal_mulai-error" : undefined
            }
            {...register("tanggal_mulai")}
          />
        </Field>
        <Field
          label="Tanggal penarikan"
          htmlFor="tanggal_selesai"
          required
          error={errors.tanggal_selesai?.message}
        >
          <Input
            id="tanggal_selesai"
            type="date"
            aria-invalid={Boolean(errors.tanggal_selesai)}
            aria-describedby={
              errors.tanggal_selesai ? "tanggal_selesai-error" : undefined
            }
            {...register("tanggal_selesai")}
          />
        </Field>
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-100"
          {...register("aktif")}
        />
        Periode aktif dan dapat dipilih untuk pengajuan
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={isSubmitting}>
          {periodId ? "Simpan perubahan" : "Buat periode"}
        </Button>
        {periodId ? (
          <Link
            href="/admin/periode"
            className={buttonVariants({ variant: "secondary", size: "md" })}
          >
            Selesai mengatur
          </Link>
        ) : null}
      </div>
    </form>
  );
}
