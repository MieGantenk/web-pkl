import type { Metadata } from "next";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Users,
} from "lucide-react";

import { PeriodeDeleteButton } from "@/components/pkl/PeriodeDeleteButton";
import { PeriodeForm } from "@/components/pkl/PeriodeForm";
import { PeriodeSiswaManager } from "@/components/pkl/PeriodeSiswaManager";
import { FilterForm } from "@/components/pkl/FilterForm";
import { buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getAdminPeriodeData } from "@/lib/data/admin-periode";
import { requireRole } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { postgresUuidPattern } from "@/lib/validators/common";

export const metadata: Metadata = {
  title: "Periode PKL",
};

export const instant = false;

type SearchParams = Promise<{
  edit?: string;
  q?: string;
  kelas?: string;
  page?: string;
}>;

function formatDate(value: string) {
  return format(parseISO(value), "d MMM yyyy", { locale: localeId });
}

export default async function AdminPeriodePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireRole("admin");

  const params = await searchParams;
  const edit =
    typeof params.edit === "string" && postgresUuidPattern.test(params.edit)
      ? params.edit
      : "";
  const q = typeof params.q === "string" ? params.q.slice(0, 100).trim() : "";
  const kelas = typeof params.kelas === "string" ? params.kelas.slice(0, 30) : "";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const data = await getAdminPeriodeData({ editId: edit, kelas, q, page });
  const selectedPeriod = data.selectedPeriod;

  function pageHref(target: number) {
    const next = new URLSearchParams();
    if (edit) next.set("edit", edit);
    if (kelas) next.set("kelas", kelas);
    if (q) next.set("q", q);
    if (target > 1) next.set("page", String(target));
    return `/admin/periode?${next.toString()}`;
  }

  return (
    <div>
      <header className="mb-6 flex flex-col gap-4 sm:mb-8">
        <div>
          <p className="text-[13px] font-medium leading-[18px] text-muted">
            Admin Sekolah
          </p>
          <h1 className="mt-1 font-display text-[32px] font-semibold leading-10 tracking-[-0.02em] text-ink">
            Periode PKL
          </h1>
          <p className="mt-2 max-w-[68ch] text-base leading-[26px] text-ink-soft">
            Atur waktu keberangkatan hingga penarikan dan kelompokkan siswa
            berdasarkan kelas atau penetapan perorangan.
          </p>
        </div>
      </header>

      <section
        className="rounded-md border border-border bg-surface p-4 shadow-xs sm:p-6"
        aria-labelledby="form-periode-title"
      >
        <div className="mb-5">
          <p className="text-[13px] font-medium leading-[18px] text-muted">
            {selectedPeriod ? "Pengaturan periode" : "Periode baru"}
          </p>
          <h2
            id="form-periode-title"
            className="mt-1 font-display text-2xl font-semibold tracking-[-0.02em] text-ink"
          >
            {selectedPeriod ? selectedPeriod.nama : "Buat periode PKL"}
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm leading-[22px] text-muted">
            Tanggal periode menjadi acuan pengajuan baru. Perubahan tidak
            mengubah tanggal penempatan yang sudah tersimpan.
          </p>
        </div>
        <PeriodeForm
          key={selectedPeriod?.id ?? "new"}
          periodId={selectedPeriod?.id ?? null}
          defaultValues={
            selectedPeriod
              ? {
                  nama: selectedPeriod.nama,
                  tahun_ajaran: selectedPeriod.tahun_ajaran,
                  tanggal_mulai: selectedPeriod.tanggal_mulai,
                  tanggal_selesai: selectedPeriod.tanggal_selesai,
                  aktif: selectedPeriod.aktif,
                }
              : {
                  nama: "",
                  tahun_ajaran: "",
                  tanggal_mulai: "",
                  tanggal_selesai: "",
                  aktif: true,
                }
          }
        />
      </section>

      {edit && !selectedPeriod ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-sm border border-warning-border bg-warning-bg px-3 py-2.5 text-sm leading-[22px] text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>Periode tidak ditemukan. Pilih periode lain dari daftar.</p>
        </div>
      ) : null}

      <section className="mt-7" aria-labelledby="daftar-periode-title">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2
              id="daftar-periode-title"
              className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink"
            >
              Daftar periode
            </h2>
            <p className="mt-1 text-sm text-muted">
              {data.periods.length
                ? "Kelola rentang waktu dan peserta setiap periode."
                : "Belum ada periode PKL yang dibuat."}
            </p>
          </div>
          <span className="shrink-0 text-sm text-muted">
            {data.periods.length} periode
          </span>
        </div>

        {data.periods.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {data.periods.map((period) => {
              const active = selectedPeriod?.id === period.id;

              return (
                <li key={period.id}>
                  <article
                    className={cn(
                      "h-full rounded-md border bg-surface p-4 shadow-xs sm:p-5",
                      active ? "border-brand-300 ring-2 ring-brand-100" : "border-border",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-lg font-semibold text-ink">
                          {period.nama}
                        </h3>
                        <p className="mt-0.5 text-sm text-muted">
                          Tahun ajaran {period.tahun_ajaran}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "inline-flex min-h-7 shrink-0 items-center rounded-full border px-2.5 text-xs font-medium",
                          period.aktif
                            ? "border-success-border bg-success-bg text-success"
                            : "border-border bg-surface-muted text-muted",
                        )}
                      >
                        {period.aktif ? "Aktif" : "Nonaktif"}
                      </span>
                    </div>

                    <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm">
                      <div className="flex items-start gap-2">
                        <CalendarDays
                          className="mt-0.5 size-4 shrink-0 text-muted"
                          aria-hidden
                        />
                        <div>
                          <dt className="text-xs text-muted">Keberangkatan</dt>
                          <dd className="mt-0.5 text-ink-soft">
                            {formatDate(period.tanggal_mulai)}
                          </dd>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <CalendarDays
                          className="mt-0.5 size-4 shrink-0 text-muted"
                          aria-hidden
                        />
                        <div>
                          <dt className="text-xs text-muted">Penarikan</dt>
                          <dd className="mt-0.5 text-ink-soft">
                            {formatDate(period.tanggal_selesai)}
                          </dd>
                        </div>
                      </div>
                    </dl>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <p className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
                        <Users className="size-4 text-muted" aria-hidden />
                        {period.jumlah_siswa} siswa
                      </p>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Link
                          href={`/admin/periode?edit=${period.id}`}
                          className={buttonVariants({
                            variant: active ? "primary" : "secondary",
                            size: "sm",
                          })}
                        >
                          {active ? "Sedang dikelola" : "Kelola periode"}
                        </Link>
                        <PeriodeDeleteButton
                          periodId={period.id}
                          periodName={period.nama}
                          studentCount={period.jumlah_siswa}
                          selected={active}
                        />
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-md border border-border bg-surface p-5 text-sm text-muted">
            Buat periode pertama untuk mulai mengelompokkan siswa.
          </p>
        )}
      </section>

      {selectedPeriod ? (
        <section
          className="mt-7 rounded-md border border-border bg-surface p-4 shadow-xs sm:p-6"
          aria-labelledby="peserta-periode-title"
        >
          <div className="mb-5">
            <h2
              id="peserta-periode-title"
              className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink"
            >
              Siswa periode {selectedPeriod.nama}
            </h2>
            <p className="mt-1 text-sm leading-[22px] text-muted">
              Tetapkan seluruh kelas atau pilih siswa satu per satu. Satu siswa
              hanya dapat berada di satu periode pada satu waktu.
            </p>
          </div>

          <PeriodeSiswaManager
            periodId={selectedPeriod.id}
            classes={data.classes}
            students={data.students}
          />

          <FilterForm className="mt-5 grid gap-3 rounded-md border border-border bg-surface-muted p-3 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
            <input type="hidden" name="edit" value={selectedPeriod.id} />
            <Field label="Cari siswa" htmlFor="q">
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Nama atau NIS"
              />
            </Field>
            <Field label="Kelas" htmlFor="kelas">
              <Select id="kelas" name="kelas" defaultValue={kelas}>
                <option value="">Semua kelas</option>
                {data.classes.map((option) => (
                  <option key={option.nama} value={option.nama}>
                    {option.nama} ({option.jumlah})
                  </option>
                ))}
              </Select>
            </Field>
            <Link
              href={`/admin/periode?edit=${selectedPeriod.id}`}
              className={buttonVariants({ variant: "ghost", size: "md" })}
            >
              Reset
            </Link>
          </FilterForm>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
            <p>
              {data.totalStudents} hasil · Halaman {data.page} dari{" "}
              {data.pageCount}
            </p>
            <div className="flex gap-2">
              <Link
                href={pageHref(Math.max(1, data.page - 1))}
                aria-disabled={data.page <= 1}
                className={cn(
                  buttonVariants({ variant: "secondary", size: "sm" }),
                  data.page <= 1 && "pointer-events-none opacity-50",
                )}
              >
                <ChevronLeft className="size-4" aria-hidden />
                Sebelumnya
              </Link>
              <Link
                href={pageHref(Math.min(data.pageCount, data.page + 1))}
                aria-disabled={data.page >= data.pageCount}
                className={cn(
                  buttonVariants({ variant: "secondary", size: "sm" }),
                  data.page >= data.pageCount && "pointer-events-none opacity-50",
                )}
              >
                Berikutnya
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
