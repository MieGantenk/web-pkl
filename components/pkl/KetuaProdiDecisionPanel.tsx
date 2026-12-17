"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reviewPengajuanKetuaProdiAction } from "@/lib/actions/ketua-prodi";

export function KetuaProdiDecisionPanel({
  pengajuanId,
}: {
  pengajuanId: string;
}) {
  const router = useRouter();
  const [alasan, setAlasan] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    "terima" | "tolak" | null
  >(null);

  async function submit(action: "terima" | "tolak") {
    if (action === "tolak" && !alasan.trim()) {
      setFieldError("Alasan penolakan wajib diisi.");
      return;
    }

    setFieldError(null);
    setPendingAction(action);

    try {
      const result = await reviewPengajuanKetuaProdiAction({
        pengajuan_id: pengajuanId,
        action,
        alasan,
      });

      if (!result.ok) {
        setFieldError(result.fieldErrors?.alasan ?? null);
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      router.refresh();
    } catch {
      toast.error("Tidak dapat menyimpan keputusan. Coba lagi.");
    } finally {
      setPendingAction(null);
    }
  }

  const busy = pendingAction !== null;

  return (
    <div className="mt-5 border-t border-border pt-4">
      <h3 className="text-base font-semibold text-ink">Keputusan Ketua Prodi</h3>
      <p className="mt-1 text-sm leading-[22px] text-muted">
        Jika diterima, Surat Izin Orang Tua dan Surat Pengajuan akan terbit
        otomatis. Alasan wajib diisi saat menolak.
      </p>

      <div className="mt-4">
        <label
          htmlFor={`alasan-ketua-prodi-${pengajuanId}`}
          className="block text-[13px] font-medium leading-[18px] text-ink"
        >
          Alasan penolakan
        </label>
        <Textarea
          id={`alasan-ketua-prodi-${pengajuanId}`}
          value={alasan}
          onChange={(event) => {
            setAlasan(event.target.value);
            if (fieldError) setFieldError(null);
          }}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={
            fieldError
              ? `alasan-ketua-prodi-${pengajuanId}-error`
              : `alasan-ketua-prodi-${pengajuanId}-hint`
          }
          className="mt-1.5 min-h-[100px]"
          maxLength={1000}
          placeholder="Isi alasan jika tempat PKL tidak sesuai."
        />
        {fieldError ? (
          <p
            id={`alasan-ketua-prodi-${pengajuanId}-error`}
            className="mt-1.5 text-xs leading-4 text-danger"
          >
            {fieldError}
          </p>
        ) : (
          <p
            id={`alasan-ketua-prodi-${pengajuanId}-hint`}
            className="mt-1.5 text-xs leading-4 text-muted"
          >
            Wajib diisi jika pengajuan ditolak.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          onClick={() => submit("terima")}
          loading={pendingAction === "terima"}
          disabled={busy}
        >
          Terima dan terbitkan surat
        </Button>
        <Button
          variant="danger"
          onClick={() => submit("tolak")}
          loading={pendingAction === "tolak"}
          disabled={busy}
        >
          Tolak pengajuan
        </Button>
      </div>
    </div>
  );
}
