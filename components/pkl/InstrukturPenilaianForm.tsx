"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { savePenilaianAction } from "@/lib/actions/instruktur-penilaian";
import {
  penilaianFormSchema,
  type PenilaianFormInput,
} from "@/lib/validators/penilaian";

export function InstrukturPenilaianForm({
  pengajuanId,
  siswaId,
  studentName,
  nilai,
  catatan,
}: {
  pengajuanId: string;
  siswaId: string;
  studentName: string;
  nilai: number | null;
  catatan: string | null;
}) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PenilaianFormInput>({
    resolver: zodResolver(penilaianFormSchema),
    defaultValues: {
      nilai: nilai === null ? "" : String(nilai),
      catatan: catatan ?? "",
    },
  });

  async function onSubmit(values: PenilaianFormInput) {
    try {
      const result = await savePenilaianAction({
        ...values,
        pengajuanId,
        siswaId,
      });

      if (!result.ok) {
        for (const field of ["nilai", "catatan"] as const) {
          const message = result.fieldErrors?.[field];
          if (message) setError(field, { type: "server", message });
        }
        toast.error(result.message);
        return;
      }

      toast.success("Penilaian siswa tersimpan.");
      if (result.warning) toast.warning(result.warning);
      router.refresh();
    } catch {
      toast.error("Penilaian belum dapat disimpan. Periksa koneksi lalu coba lagi.");
    }
  }

  const scoreId = `nilai-${pengajuanId}-${siswaId}`;
  const noteId = `catatan-${pengajuanId}-${siswaId}`;

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(180px,0.32fr)_minmax(0,1fr)] sm:items-start">
        <Field
          label="Nilai akhir"
          htmlFor={scoreId}
          required
          hint="Skala 0–100, maksimal dua angka desimal."
          error={errors.nilai?.message}
        >
          <Input
            id={scoreId}
            type="number"
            min="0"
            max="100"
            step="0.01"
            inputMode="decimal"
            placeholder="0–100"
            aria-invalid={Boolean(errors.nilai)}
            aria-describedby={
              errors.nilai ? `${scoreId}-error` : `${scoreId}-hint`
            }
            {...register("nilai")}
          />
        </Field>
        <Field
          label="Catatan penilaian"
          htmlFor={noteId}
          hint="Opsional, maksimal 2.000 karakter."
          error={errors.catatan?.message}
        >
          <Textarea
            id={noteId}
            rows={3}
            maxLength={2000}
            placeholder="Catatan untuk mendukung hasil penilaian"
            aria-invalid={Boolean(errors.catatan)}
            aria-describedby={
              errors.catatan ? `${noteId}-error` : `${noteId}-hint`
            }
            {...register("catatan")}
          />
        </Field>
      </div>
      <div className="flex justify-end border-t border-border pt-4">
        <Button
          type="submit"
          loading={isSubmitting}
          className="w-full sm:w-auto"
          aria-label={`${nilai === null ? "Simpan penilaian" : "Simpan perubahan"} untuk ${studentName}`}
        >
          {nilai === null ? "Simpan penilaian" : "Simpan perubahan"}
        </Button>
      </div>
    </form>
  );
}
