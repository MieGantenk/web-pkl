"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock3, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  cancelDokumenAction,
  recordDokumenAction,
} from "@/lib/actions/pengajuan";
import { compressImage } from "@/lib/image-compression";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const MAX_SIZE = 5 * 1024 * 1024;
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const allowedTypes = ["application/pdf", "image/jpeg", "image/png"] as const;
const extensionByType: Record<(typeof allowedTypes)[number], string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export function PengajuanUpload({
  pengajuanId,
  jenis,
  label,
  description,
  existingDocument,
}: {
  pengajuanId: string;
  jenis:
    | "izin_orang_tua_ttd"
    | "surat_pengajuan_unggah"
    | "surat_balasan_perusahaan"
    | "surat_pernyataan";
  label: string;
  description: string;
  existingDocument?: {
    id: string;
    fileName: string | null;
    status: "menunggu" | "diterima" | "revisi" | "ditolak";
    catatan: string | null;
  } | null;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const inputId = `dokumen-${jenis}`;

  async function chooseFile(nextFile: File | null) {
    setError(null);

    if (!nextFile) {
      setFile(null);
      return;
    }

    if (
      !allowedTypes.includes(
        nextFile.type as (typeof allowedTypes)[number],
      )
    ) {
      setError("Gunakan berkas PDF, JPG, atau PNG.");
      setFile(null);
      return;
    }

    const isImage = nextFile.type.startsWith("image/");
    const maxOriginal = isImage ? MAX_IMAGE_SIZE : MAX_SIZE;

    if (nextFile.size > maxOriginal) {
      setError(
        isImage
          ? "Ukuran foto asli maksimal 15 MB."
          : "Ukuran berkas maksimal 5 MB.",
      );
      setFile(null);
      return;
    }

    setProcessing(true);

    try {
      const compressed = await compressImage(nextFile);

      if (compressed.size > MAX_SIZE) {
        setError("Berkas masih terlalu besar setelah dikompres. Pilih berkas lain.");
        setFile(null);
        return;
      }

      setFile(compressed);
    } catch {
      setError("Berkas belum dapat diproses. Pilih berkas lain.");
      setFile(null);
    } finally {
      setProcessing(false);
    }
  }

  async function upload() {
    if (processing || uploading) {
      return;
    }

    if (!file) {
      setError("Pilih berkas terlebih dahulu.");
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const supabase = createClient();
      const extension =
        extensionByType[file.type as (typeof allowedTypes)[number]];
      const filePath = `${pengajuanId}/${jenis}-${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("dokumen")
        .upload(filePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        setError("Berkas belum dapat diunggah. Coba lagi.");
        return;
      }

      const result = await recordDokumenAction({
        pengajuan_id: pengajuanId,
        jenis,
        file_path: filePath,
        file_name: file.name,
        mime_type: file.type,
        ukuran: file.size,
      });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      toast.success("Dokumen berhasil diunggah.");
      setFile(null);
      router.refresh();
    } catch {
      setError("Tidak dapat mengunggah berkas. Coba lagi.");
    } finally {
      setUploading(false);
    }
  }

  async function cancelDocument() {
    if (!existingDocument || cancelling) return;

    setCancelling(true);
    setError(null);

    try {
      const result = await cancelDokumenAction(existingDocument.id);
      if (!result.ok) {
        setError(result.message);
        return;
      }

      toast.success("Upload surat dibatalkan.");
      router.refresh();
    } catch {
      setError("Upload belum dapat dibatalkan. Coba lagi.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="text-[13px] font-medium leading-[18px] text-ink">{label}</p>
      <p className="mt-1 text-[13px] leading-[18px] text-muted">
        {description}
      </p>

      {existingDocument ? (
        <div
          role="status"
          className={cn(
            "mt-3 rounded-md border px-3 py-3 transition-[border-color,background-color]",
            existingDocument.status === "diterima"
              ? "border-success-border bg-success-bg"
              : existingDocument.status === "revisi" ||
                  existingDocument.status === "ditolak"
                ? "border-warning-border bg-warning-bg"
                : "border-info-border bg-info-bg",
          )}
        >
          <div className="flex items-start gap-2">
            {existingDocument.status === "diterima" ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-success"
                strokeWidth={1.75}
                aria-hidden
              />
            ) : (
              <Clock3
                className="mt-0.5 size-4 shrink-0 text-info"
                strokeWidth={1.75}
                aria-hidden
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink">
                {existingDocument.status === "diterima"
                  ? "Sudah diterima admin"
                  : existingDocument.status === "revisi"
                    ? "Perlu revisi"
                    : existingDocument.status === "ditolak"
                      ? "Tidak diterima admin"
                      : "Menunggu konfirmasi admin"}
              </p>
              <p className="mt-0.5 break-words text-[12px] leading-4 text-muted">
                {existingDocument.fileName ?? "Berkas sudah tersimpan"}
              </p>
              {existingDocument.catatan ? (
                <p className="mt-1 text-[12px] leading-4 text-ink-soft">
                  Catatan: {existingDocument.catatan}
                </p>
              ) : null}
            </div>
            {existingDocument.status === "menunggu" ||
            existingDocument.status === "revisi" ? (
              <button
                type="button"
                onClick={() => void cancelDocument()}
                disabled={cancelling}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-sm px-2 text-[13px] font-semibold text-danger hover:bg-danger-bg"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden />
                {cancelling ? "Membatalkan…" : "Batalkan"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!existingDocument ||
      existingDocument.status === "revisi" ||
      existingDocument.status === "ditolak" ? (
        <>
      <label
        htmlFor={inputId}
        className={cn(
          "mt-3 flex min-h-[104px] cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-border-strong bg-surface px-4 py-5 text-center transition-colors duration-[var(--m-fast)] hover:border-brand-500 hover:bg-brand-50",
          error && "border-danger-border bg-danger-bg",
        )}
      >
        <Upload
          className="size-6 text-brand-600"
          strokeWidth={1.75}
          aria-hidden
        />
        <span className="mt-2 text-sm font-semibold text-ink">
          {file ? file.name : "Pilih berkas"}
        </span>
        <span className="mt-1 text-[12px] leading-4 text-muted">
          PDF maksimal 5 MB · JPG/PNG dikompres otomatis
        </span>
        <input
          id={inputId}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          className="sr-only"
          disabled={processing || uploading}
          onChange={(event) => {
            void chooseFile(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />
      </label>

      {processing ? (
        <p aria-live="polite" className="mt-2 text-[12px] leading-4 text-muted">
          Mengompres gambar…
        </p>
      ) : file ? (
        <p className="mt-2 text-[12px] leading-4 text-muted tabular-nums">
          {Math.max(1, Math.round(file.size / 1024))} KB
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-2 text-[13px] leading-[18px] text-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-3">
        <Button
          type="button"
          onClick={upload}
          loading={uploading}
          disabled={!file || processing}
        >
          Unggah dokumen
        </Button>
      </div>
        </>
      ) : null}
    </div>
  );
}
