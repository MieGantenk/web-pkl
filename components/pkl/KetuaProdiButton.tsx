"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { setKetuaProdiAction } from "@/lib/actions/guru";

export function KetuaProdiButton({
  id,
  nama,
  jurusan,
  ketuaProdi,
  aktif,
}: {
  id: string;
  nama: string;
  jurusan: string;
  ketuaProdi: boolean;
  aktif: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      try {
        const result = await setKetuaProdiAction({
          id,
          jadikan: !ketuaProdi,
        });

        if (!result.ok) {
          setError(result.message);
          return;
        }

        toast.success(
          ketuaProdi
            ? "Jabatan Ketua Prodi dilepas."
            : `${nama} ditetapkan sebagai Ketua Prodi ${jurusan}.`,
        );
        dialogRef.current?.close();
        router.refresh();
      } catch {
        setError("Penunjukan belum dapat disimpan. Coba lagi.");
      }
    });
  }

  return (
    <>
      <Button
        variant={ketuaProdi ? "secondary" : "ghost"}
        disabled={!aktif && !ketuaProdi}
        onClick={() => {
          setError(null);
          dialogRef.current?.showModal();
        }}
      >
        {ketuaProdi ? "Ketua Prodi · Lepas" : "Tunjuk Ketua Prodi"}
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`ketua-prodi-title-${id}`}
        aria-describedby={`ketua-prodi-desc-${id}`}
        onClose={() => setError(null)}
        className="app-dialog m-auto w-[calc(100vw-32px)] max-w-[440px] rounded-lg border border-border bg-surface p-6 text-ink shadow-md"
      >
        <h2
          id={`ketua-prodi-title-${id}`}
          className="text-xl font-semibold text-ink"
        >
          {ketuaProdi ? "Lepas jabatan Ketua Prodi?" : "Tunjuk Ketua Prodi?"}
        </h2>
        <p
          id={`ketua-prodi-desc-${id}`}
          className="mt-2 text-base leading-[26px] text-ink-soft"
        >
          {ketuaProdi
            ? `${nama} tidak lagi menerima pengajuan awal jurusan ${jurusan}.`
            : `Tetapkan ${nama} sebagai Ketua Prodi ${jurusan}. Jika sudah ada Ketua Prodi, penunjukan ini akan menggantikannya.`}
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
            variant={ketuaProdi ? "danger" : "primary"}
            loading={pending}
            onClick={confirm}
          >
            {ketuaProdi ? "Lepas jabatan" : "Tunjuk Ketua Prodi"}
          </Button>
        </div>
      </dialog>
    </>
  );
}
