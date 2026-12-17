"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Check, Copy, Eye, EyeOff, KeyRound } from "lucide-react";

import { AccountDeleteButton } from "@/components/pkl/AccountDeleteButton";
import { PasswordInput } from "@/components/pkl/PasswordInput";
import { Button } from "@/components/ui/button";
import { resetAccountPasswordAction } from "@/lib/actions/account";
import {
  resetAccountPasswordSchema,
  type ResetAccountPasswordInput,
} from "@/lib/validators/password";

export function AccountPasswordPanel({
  penggunaId,
  nama,
  username,
  initialPassword = null,
  allowDelete = true,
}: {
  penggunaId: string;
  nama: string;
  username: string;
  initialPassword?: string | null;
  allowDelete?: boolean;
}) {
  const [saved, setSaved] = useState(false);
  const [visiblePassword, setVisiblePassword] = useState(initialPassword);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [vaultSaved, setVaultSaved] = useState(initialPassword ? true : null);
  const {
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ResetAccountPasswordInput>({
    resolver: zodResolver(resetAccountPasswordSchema),
    defaultValues: {
      password: "",
      confirmPassword: "",
    },
  });
  const submit = handleSubmit(onSubmit);

  async function onSubmit(values: ResetAccountPasswordInput) {
    try {
      const result = await resetAccountPasswordAction(
        penggunaId,
        values,
      );

      if (!result.ok) {
        if (result.fieldErrors) {
          for (const [field, message] of Object.entries(
            result.fieldErrors,
          )) {
            if (field === "password" || field === "confirmPassword") {
              setError(field, { type: "server", message });
            }
          }
        }

        toast.error(result.message);
        return;
      }

      setSaved(true);
      setVisiblePassword(result.password);
      setShowPassword(true);
      setVaultSaved(result.vaultSaved);
      toast.success(
        result.vaultSaved
          ? "Kata sandi diperbarui dan tersimpan. Salin sebelum meninggalkan halaman."
          : "Kata sandi Auth diperbarui. Vault belum tersimpan; salin password ini sekarang.",
      );
    } catch {
      toast.error(
        "Tidak dapat memperbarui kata sandi. Periksa koneksi lalu coba lagi.",
      );
    }
  }

  return (
    <section
      aria-labelledby="kata-sandi-heading"
      className="rounded-md border border-border bg-surface p-5 shadow-xs"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="kata-sandi-heading"
          className="text-xl font-semibold text-ink"
        >
          Kata sandi akun
        </h2>
        <KeyRound
          className="size-5 shrink-0 text-brand-600"
          strokeWidth={1.75}
          aria-hidden
        />
      </div>

      <p className="mt-3 text-sm leading-[22px] text-ink-soft">
        Atur ulang kata sandi akun ini. Kata sandi tidak perlu dibuat ulang
        setiap kali pengguna masuk.
      </p>

      <p className="mt-2 text-[13px] leading-[18px] text-muted">
        Akun <span className="font-medium text-ink">{nama}</span> ·{" "}
        <span className="tabular-nums">@{username}</span>
      </p>

      {visiblePassword ? (
        <div className="mt-4">
          <p className="text-[13px] font-medium leading-[18px] text-ink">
            Kata sandi tersimpan
          </p>
          {vaultSaved === false ? (
            <p className="mt-1 text-[13px] leading-[18px] text-warning">
              Kata sandi aktif sudah diperbarui, tetapi vault hosting belum
              tersimpan. Salin password ini sekarang; periksa kembali
              migration dan kunci terenkripsi pada environment hosting.
            </p>
          ) : null}
          <div className="mt-1.5 flex min-h-11 items-center rounded-sm border border-border bg-surface-muted px-3">
            <code className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
              {showPassword ? visiblePassword : "•".repeat(16)}
            </code>
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              aria-label={
                showPassword
                  ? "Sembunyikan kata sandi tersimpan"
                  : "Tampilkan kata sandi tersimpan"
              }
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink"
            >
              {showPassword ? (
                <EyeOff className="size-4" strokeWidth={1.75} aria-hidden />
              ) : (
                <Eye className="size-4" strokeWidth={1.75} aria-hidden />
              )}
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(visiblePassword);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                } catch {
                  setCopied(false);
                }
              }}
              aria-label="Salin kata sandi tersimpan"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink"
            >
              {copied ? (
                <Check className="size-4 text-success" strokeWidth={1.75} aria-hidden />
              ) : (
                <Copy className="size-4" strokeWidth={1.75} aria-hidden />
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-sm border border-warning-border bg-warning-bg px-3 py-2.5 text-[13px] leading-[18px] text-warning">
          Kata sandi akun lama belum tersedia. Teks password lama tidak dapat
          dipulihkan dari Supabase; atur ulang kata sandi untuk menyimpannya
          pada vault admin.
        </div>
      )}

      {saved ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-sm border border-success-border bg-success-bg px-3 py-2.5 text-[13px] leading-[18px] text-success"
        >
          Kata sandi baru sudah tersimpan. Salin nilainya sekarang sebelum
          halaman dimuat ulang.
        </div>
      ) : null}

      <form onSubmit={submit} noValidate className="mt-5 space-y-5">
        <Controller
          control={control}
          name="password"
          render={({ field }) => (
            <PasswordInput
              id="password-baru"
              name={field.name}
              label="Kata sandi baru"
              required
              value={field.value}
              onChange={(value) => {
                field.onChange(value);
                setSaved(false);
              }}
              onGenerate={(value) =>
                setValue("confirmPassword", value, {
                  shouldValidate: true,
                })
              }
              error={errors.password?.message}
              hint="Minimal 8 karakter. Kata sandi tidak dapat dilihat lagi setelah halaman ditutup."
              autoComplete="new-password"
            />
          )}
        />

        <Controller
          control={control}
          name="confirmPassword"
          render={({ field }) => (
            <PasswordInput
              id="ulangi-password-baru"
              name={field.name}
              label="Ulangi kata sandi baru"
              required
              value={field.value}
              onChange={(value) => {
                field.onChange(value);
                setSaved(false);
              }}
              error={errors.confirmPassword?.message}
              hint="Harus sama dengan kata sandi baru."
              autoComplete="new-password"
              showGenerate={false}
              showCopy={false}
            />
          )}
        />

        <Button
          type="button"
          onClick={submit}
          loading={isSubmitting}
          className="w-full"
        >
          Simpan kata sandi
        </Button>
      </form>

      {allowDelete ? (
        <div className="mt-6 border-t border-border pt-5">
          <h3 className="text-sm font-semibold text-ink">Hapus akun</h3>
          <p className="mt-1 text-[13px] leading-[18px] text-muted">
            Penghapusan permanen berbeda dari menonaktifkan akun dan tidak
            dapat dibatalkan.
          </p>
          <div className="mt-3">
            <AccountDeleteButton
              penggunaId={penggunaId}
              nama={nama}
              username={username}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
