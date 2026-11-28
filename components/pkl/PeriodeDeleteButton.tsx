"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { deletePeriodeAction } from "@/lib/actions/admin-periode";

export function PeriodeDeleteButton({
  periodId,
  periodName,
  studentCount,
  selected,
}: {
  periodId: string;
  periodName: string;
  studentCount: number;
  selected: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const titleId = `hapus-periode-title-${periodId}`;
  const descriptionId = `hapus-periode-desc-${periodId}`;

  function openDialog() {
    setError(null);
    dialogRef.current?.showModal();
  }

  function confirmDelete() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await deletePeriodeAction(periodId);

        if (!result.ok) {
          setError(result.message);
          return;
        }

        dialogRef.current?.close();
        toast.success("Periode PKL dihapus.");
        if (result.warning) toast.warning(result.warning);
        if (selected) router.replace("/admin/periode");
        router.refresh();
      } catch {
        setError("Periode belum dapat dihapus. Coba lagi.");
      }
    });
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="min-h-11 text-danger hover:bg-danger-bg hover:text-danger"
        onClick={openDialog}
      >
        <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
        Hapus periode
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={() => setError(null)}
        className="app-dialog m-auto w-[calc(100vw-32px)] max-w-[440px] rounded-lg border border-border bg-surface p-6 text-ink shadow-md"
      >
        <h2 id={titleId} className="text-xl font-semibold text-ink">
          Hapus periode?
        </h2>
        <p
          id={descriptionId}
          className="mt-2 text-base leading-[26px] text-ink-soft"
        >
          Periode &quot;{periodName}&quot; akan dihapus. Penetapan{" "}
          {studentCount} siswa akan dilepas, dan form Mutaba&apos;ah yang
          terhubung tidak lagi memiliki periode. Data siswa dan form tetap
          tersimpan. Periode yang masih digunakan oleh pengajuan PKL tidak dapat
          dihapus.
        </p>

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-sm border border-danger-border bg-danger-bg px-3 py-2 text-sm leading-[22px] text-danger"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            onClick={() => dialogRef.current?.close()}
            disabled={pending}
          >
            Batal
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={confirmDelete}
          >
            Hapus periode
          </Button>
        </div>
      </dialog>
    </>
  );
}
