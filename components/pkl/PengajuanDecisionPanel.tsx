"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decidePengajuanAction } from "@/lib/actions/admin-pengajuan";

export function PengajuanDecisionPanel({
  pengajuanId,
}: {
  pengajuanId: string;
}) {
  const router = useRouter();
  const [catatan, setCatatan] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    "terima" | "tolak" | null
  >(null);

  async function submit(action: "terima" | "tolak") {
    if (action === "tolak" && !catatan.trim()) {
      setFieldError("Alasan penolakan wajib diisi.");
      return;
    }

    setFieldError(null);
    setPendingAction(action);

    try {
      const result = await decidePengajuanAction({
        pengajuan_id: pengajuanId,
        action,
        catatan,
      });

      if (!result.ok) {
        setFieldError(result.fieldErrors?.catatan ?? null);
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
      <h3 className="text-base font-semibold text-ink">Keputusan pengajuan</h3>
      <p className="mt-1 text-sm leading-[22px] text-muted">
        Terima pengajuan untuk menerbitkan Surat Pengajuan ke perusahaan.
        Verifikasi izin orang tua dilakukan terpisah.
      </p>

      <div className="mt-4">
        <label
          htmlFor={`alasan-penolakan-${pengajuanId}`}
          className="block text-[13px] font-medium leading-[18px] text-ink"
        >
          Alasan penolakan (wajib saat menolak)
        </label>
        <Textarea
          id={`alasan-penolakan-${pengajuanId}`}
          value={catatan}
          onChange={(event) => {
            setCatatan(event.target.value);
            if (fieldError) setFieldError(null);
          }}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={
            fieldError
              ? `alasan-penolakan-${pengajuanId}-error`
              : `alasan-penolakan-${pengajuanId}-hint`
          }
          className="mt-1.5 min-h-[100px]"
          maxLength={1000}
          placeholder="Isi alasan jika pengajuan ditolak."
        />
        {fieldError ? (
          <p
            id={`alasan-penolakan-${pengajuanId}-error`}
            className="mt-1.5 text-xs leading-4 text-danger"
          >
            {fieldError}
          </p>
        ) : (
          <p
            id={`alasan-penolakan-${pengajuanId}-hint`}
            className="mt-1.5 text-xs leading-4 text-muted"
          >
            Wajib diisi jika menolak pengajuan.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          onClick={() => submit("terima")}
          loading={pendingAction === "terima"}
          disabled={busy}
        >
          Terima pengajuan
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
