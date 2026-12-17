"use client";

import { useRef, useState, useTransition } from "react";
import { Download, KeyRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { resetAllManagedAccountPasswordsAction } from "@/lib/actions/account";

type Credential = {
  nama: string;
  username: string;
  peran: "siswa" | "guru" | "instruktur" | "ortu";
  password: string;
};

export function BulkResetPasswordsButton() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [failed, setFailed] = useState<Array<{ username: string; reason: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function openDialog() {
    setConfirmation("");
    setCredentials([]);
    setFailed([]);
    setError(null);
    dialogRef.current?.showModal();
  }

  function resetPasswords() {
    if (confirmation !== "RESET SEMUA AKUN") return;

    startTransition(async () => {
      try {
        const result = await resetAllManagedAccountPasswordsAction();
        if (!result.ok) {
          setError(result.message);
          return;
        }

        setCredentials(result.credentials);
        setFailed(result.failed);
        toast.success(
          `${result.succeeded} akun berhasil direset. Salin daftar password sekarang.`,
        );
      } catch {
        setError("Reset akun belum berhasil. Periksa koneksi lalu coba lagi.");
      }
    });
  }

  function csvValue(value: string) {
    return `"${value.replaceAll('"', '""')}"`;
  }

  function downloadCsv() {
    const header = ["Nama", "Username", "Peran", "Password"];
    const rows = credentials.map((credential) => [
      credential.nama,
      credential.username,
      credential.peran,
      credential.password,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map(csvValue).join(","))
      .join("\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "password-akun-pkl.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <Button variant="danger" onClick={openDialog}>
        <KeyRound className="size-4" strokeWidth={1.75} aria-hidden />
        Reset semua password akun
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby="reset-semua-password-title"
        aria-describedby="reset-semua-password-desc"
        className="app-dialog m-auto max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[720px] overflow-y-auto rounded-lg border border-border bg-surface p-6 text-ink shadow-md"
      >
        <h2
          id="reset-semua-password-title"
          className="text-xl font-semibold text-ink"
        >
          Reset semua password akun?
        </h2>
        <p
          id="reset-semua-password-desc"
          className="mt-2 text-sm leading-[22px] text-ink-soft"
        >
          Password akun siswa, guru, instruktur, dan orang tua aktif akan
          diganti menjadi password acak baru. Password lama tidak berlaku
          setelah proses selesai.
        </p>

        {!credentials.length ? (
          <div className="mt-4">
            <Field
              label="Ketik RESET SEMUA AKUN"
              htmlFor="konfirmasi-reset-semua"
              hint="Konfirmasi diperlukan agar semua password tidak berubah tanpa sengaja."
            >
              <Input
                id="konfirmasi-reset-semua"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
                disabled={pending}
              />
            </Field>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-sm border border-danger-border bg-danger-bg px-3 py-2 text-sm leading-[22px] text-danger"
          >
            {error}
          </p>
        ) : null}

        {credentials.length ? (
          <section className="mt-5" aria-labelledby="password-baru-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id="password-baru-title" className="text-base font-semibold text-ink">
                Password baru ({credentials.length})
              </h3>
              <Button variant="secondary" onClick={downloadCsv}>
                <Download className="size-4" strokeWidth={1.75} aria-hidden />
                Unduh CSV
              </Button>
            </div>

            <div className="mt-3 max-h-[360px] overflow-auto rounded-sm border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-surface-muted text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Nama</th>
                    <th className="px-3 py-2 font-medium">Username</th>
                    <th className="px-3 py-2 font-medium">Password</th>
                  </tr>
                </thead>
                <tbody>
                  {credentials.map((credential) => (
                    <tr key={credential.username} className="border-t border-border">
                      <td className="px-3 py-2 text-ink">{credential.nama}</td>
                      <td className="px-3 py-2 font-medium text-ink">
                        {credential.username}
                      </td>
                      <td className="px-3 py-2">
                        <code className="rounded-sm bg-surface-muted px-2 py-1 text-ink">
                          {credential.password}
                        </code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {failed.length ? (
              <p className="mt-3 text-[13px] leading-[18px] text-warning">
                {failed.length} akun gagal:{" "}
                {failed.map((item) => item.username).join(", ")}
              </p>
            ) : null}
          </section>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            onClick={() => dialogRef.current?.close()}
            disabled={pending}
          >
            Tutup
          </Button>
          {!credentials.length ? (
            <Button
              variant="danger"
              loading={pending}
              disabled={confirmation !== "RESET SEMUA AKUN"}
              onClick={resetPasswords}
            >
              Reset semua password
            </Button>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
