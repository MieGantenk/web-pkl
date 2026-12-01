import type { Metadata } from "next";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { Award, Building2, Search, Users } from "lucide-react";

import { EmptyState } from "@/components/pkl/EmptyState";
import { InstrukturPenilaianForm } from "@/components/pkl/InstrukturPenilaianForm";
import { PengajuanBadge } from "@/components/pkl/StatusBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { requireRole } from "@/lib/auth";
import {
  getInstrukturPenilaian,
  type InstrukturPenilaianEntry,
} from "@/lib/data/instruktur-penilaian";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Penilaian PKL",
};

export const instant = false;

const route = "/instruktur/penilaian";
const pageSize = 20;
type AssessmentFilter = "" | "belum" | "sudah";

type PenilaianPageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

function isScored(entry: InstrukturPenilaianEntry) {
  return entry.assessment !== null && entry.assessment.nilai !== null;
}

function formatScore(value: number) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value: string | null) {
  return value
    ? format(parseISO(value), "d MMM yyyy", { locale: localeId })
    : "Belum diatur";
}

function pageHref(
  page: number,
  query: string,
  companyId: string,
  status: AssessmentFilter,
) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (companyId) params.set("perusahaan", companyId);
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));

  const search = params.toString();
  return search ? `${route}?${search}` : route;
}

export default async function InstrukturPenilaianPage({
  searchParams,
}: PenilaianPageProps) {
  const profile = await requireRole("instruktur");
  const params = await searchParams;
  const query =
    typeof params.q === "string" ? params.q.slice(0, 100).trim() : "";
  const companyParam =
    typeof params.perusahaan === "string" ? params.perusahaan : "";
  const selectedStatus: AssessmentFilter =
    params.status === "belum" || params.status === "sudah"
      ? params.status
      : "";
  const requestedPage =
    typeof params.page === "string" &&
    /^\d+$/.test(params.page) &&
    Number(params.page) > 0
      ? Number(params.page)
      : 1;
  const data = await getInstrukturPenilaian(profile.id);
  const selectedCompany = data.context.companies.some(
    (company) => company.id === companyParam,
  )
    ? companyParam
    : "";
  const normalizedQuery = query.toLowerCase();
  const filtered = data.entries.filter((entry) => {
    const matchesQuery =
      !normalizedQuery ||
      entry.nama.toLowerCase().includes(normalizedQuery) ||
      entry.nis.toLowerCase().includes(normalizedQuery) ||
      (entry.kelas ?? "").toLowerCase().includes(normalizedQuery);
    const matchesCompany =
      !selectedCompany || entry.perusahaanId === selectedCompany;
    const matchesStatus =
      !selectedStatus ||
      (selectedStatus === "sudah" && isScored(entry)) ||
      (selectedStatus === "belum" && !isScored(entry));

    return matchesQuery && matchesCompany && matchesStatus;
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(requestedPage, totalPages);
  const pageEntries = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const scoredCount = data.entries.filter(isScored).length;
  const start = filtered.length ? (currentPage - 1) * pageSize + 1 : 0;
  const end = Math.min(currentPage * pageSize, filtered.length);
  const hasFilter = Boolean(query || selectedCompany || selectedStatus);

  return (
    <div>
      <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] font-medium leading-[18px] text-muted">
            Instruktur Perusahaan
          </p>
          <h1 className="mt-1 font-display text-[32px] font-semibold leading-10 tracking-[-0.02em] text-ink">
            Penilaian PKL
          </h1>
          <p className="mt-2 max-w-[60ch] text-base leading-[26px] text-ink-soft">
            Berikan nilai akhir dan catatan untuk siswa pada penempatan yang
            Anda dampingi.
          </p>
        </div>
      </header>

      {!data.context.companies.length ? (
        <section className="rounded-md border border-border bg-surface p-5 shadow-xs sm:p-6">
          <EmptyState
            icon={Building2}
            title="Belum ada penugasan perusahaan"
            description="Hubungi admin sekolah agar Anda ditetapkan pada perusahaan dan siswa PKL yang perlu dinilai."
          />
        </section>
      ) : (
        <>
          <dl
            aria-label="Ringkasan penilaian"
            className="mb-4 grid overflow-hidden rounded-md border border-border bg-surface shadow-xs sm:grid-cols-3"
          >
            <div className="border-b border-border px-4 py-4 last:border-b-0 sm:border-b-0 sm:border-r sm:px-5 sm:last:border-r-0">
              <dt className="text-[13px] font-medium leading-[18px] text-muted">
                Siswa pada penempatan
              </dt>
              <dd className="mt-1 font-display text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink tabular-nums">
                {data.entries.length}
              </dd>
            </div>
            <div className="border-b border-border px-4 py-4 last:border-b-0 sm:border-b-0 sm:border-r sm:px-5 sm:last:border-r-0">
              <dt className="text-[13px] font-medium leading-[18px] text-muted">
                Sudah dinilai
              </dt>
              <dd className="mt-1 font-display text-2xl font-semibold leading-8 tracking-[-0.02em] text-success tabular-nums">
                {scoredCount}
              </dd>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <dt className="text-[13px] font-medium leading-[18px] text-muted">
                Belum dinilai
              </dt>
              <dd className="mt-1 font-display text-2xl font-semibold leading-8 tracking-[-0.02em] text-warning tabular-nums">
                {data.entries.length - scoredCount}
              </dd>
            </div>
          </dl>

          <form
            action={route}
            method="get"
            className="mb-4 grid gap-3 rounded-md border border-border bg-surface p-3 shadow-xs sm:grid-cols-2 sm:items-end lg:grid-cols-[minmax(0,1fr)_200px_180px_auto_auto]"
          >
            <Field label="Cari siswa" htmlFor="q">
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={query}
                placeholder="Nama, NIS, atau kelas"
              />
            </Field>
            <Field label="Perusahaan" htmlFor="perusahaan">
              <Select
                id="perusahaan"
                name="perusahaan"
                defaultValue={selectedCompany}
              >
                <option value="">Semua perusahaan</option>
                {data.context.companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.nama}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status penilaian" htmlFor="status">
              <Select id="status" name="status" defaultValue={selectedStatus}>
                <option value="">Semua status</option>
                <option value="belum">Belum dinilai</option>
                <option value="sudah">Sudah dinilai</option>
              </Select>
            </Field>
            <Button type="submit" className="w-full sm:w-auto">
              Cari siswa
            </Button>
            <Link
              href={route}
              className={cn(
                buttonVariants({ variant: "ghost", size: "md" }),
                "w-full sm:w-auto",
              )}
            >
              Reset
            </Link>
          </form>

          {!data.entries.length ? (
            <section className="rounded-md border border-border bg-surface p-5 shadow-xs sm:p-6">
              <EmptyState
                icon={Users}
                title="Belum ada siswa untuk dinilai"
                description="Siswa dari pengajuan PKL yang sudah diterima hingga selesai akan muncul di sini."
              />
            </section>
          ) : !filtered.length ? (
            <section className="rounded-md border border-border bg-surface p-5 shadow-xs sm:p-6">
              <EmptyState
                icon={Search}
                title="Siswa tidak ditemukan"
                description={
                  hasFilter
                    ? "Tidak ada siswa yang cocok dengan filter. Ubah kata kunci atau reset filter."
                    : "Belum ada siswa yang dapat dinilai."
                }
                action={
                  hasFilter ? (
                    <Link
                      href={route}
                      className={buttonVariants({ variant: "secondary" })}
                    >
                      Reset filter
                    </Link>
                  ) : undefined
                }
              />
            </section>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  Menampilkan {start}–{end} dari {filtered.length} siswa
                </p>
                <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                  <Award className="size-4" aria-hidden />
                  Nilai 0–100
                </span>
              </div>
              <ul className="space-y-3">
                {pageEntries.map((entry) => {
                  const assessment = entry.assessment;
                  const scored = isScored(entry);

                  return (
                    <li
                      key={`${entry.pengajuanId}:${entry.siswaId}`}
                      className="overflow-hidden rounded-md border border-border bg-surface shadow-xs"
                    >
                      <article>
                        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                          <div className="min-w-0">
                            <h2 className="font-display text-lg font-semibold text-ink">
                              {entry.nama}
                            </h2>
                            <p className="mt-1 text-sm text-ink-soft">
                              NIS {entry.nis}
                              {entry.kelas ? ` · Kelas ${entry.kelas}` : ""}
                            </p>
                            <p className="mt-1 text-sm text-muted">
                              {entry.perusahaan ?? "Perusahaan tidak tersedia"}
                              {" · "}
                              {formatDate(entry.tanggalMulai)} –{" "}
                              {formatDate(entry.tanggalSelesai)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <PengajuanBadge status={entry.status} />
                            <span
                              className={cn(
                                "inline-flex min-h-6 items-center rounded-full border px-2.5 text-xs font-medium",
                                scored
                                  ? "border-success-border bg-success-bg text-success"
                                  : "border-warning-border bg-warning-bg text-warning",
                              )}
                            >
                              {scored ? "Sudah dinilai" : "Belum dinilai"}
                            </span>
                          </div>
                        </div>

                        <div className="border-t border-border bg-surface-muted p-4 sm:p-5">
                          {assessment ? (
                            <p className="mb-3 text-xs leading-4 text-muted">
                              Terakhir diperbarui{" "}
                              {formatDate(assessment.updatedAt)}.
                            </p>
                          ) : null}
                          {assessment && !assessment.canEdit ? (
                            <div className="grid gap-4 sm:grid-cols-[minmax(140px,0.35fr)_minmax(0,1fr)]">
                              <div>
                                <p className="text-[13px] font-medium leading-[18px] text-muted">
                                  Nilai akhir
                                </p>
                                <p className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                                  {assessment.nilai === null
                                    ? "Belum diisi"
                                    : formatScore(assessment.nilai)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[13px] font-medium leading-[18px] text-muted">
                                  Catatan penilaian
                                </p>
                                <p className="mt-1 whitespace-pre-wrap text-sm leading-[22px] text-ink-soft">
                                  {assessment.catatan || "Tidak ada catatan."}
                                </p>
                                <p className="mt-2 text-xs leading-4 text-muted">
                                  Penilaian ini sudah dicatat oleh instruktur
                                  lain dan tidak dapat Anda ubah.
                                </p>
                              </div>
                            </div>
                          ) : (
                            <InstrukturPenilaianForm
                              pengajuanId={entry.pengajuanId}
                              siswaId={entry.siswaId}
                              studentName={entry.nama}
                              nilai={assessment?.nilai ?? null}
                              catatan={assessment?.catatan ?? null}
                            />
                          )}
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>

              {filtered.length > pageSize ? (
                <nav
                  aria-label="Halaman daftar siswa"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <p className="text-sm text-muted">
                    Halaman {currentPage} dari {totalPages}
                  </p>
                  <div className="flex gap-2">
                    <Link
                      href={pageHref(
                        Math.max(1, currentPage - 1),
                        query,
                        selectedCompany,
                        selectedStatus,
                      )}
                      aria-disabled={currentPage === 1}
                      tabIndex={currentPage === 1 ? -1 : undefined}
                      className={cn(
                        buttonVariants({ variant: "secondary", size: "sm" }),
                        currentPage === 1 && "pointer-events-none opacity-50",
                      )}
                    >
                      Sebelumnya
                    </Link>
                    <Link
                      href={pageHref(
                        Math.min(totalPages, currentPage + 1),
                        query,
                        selectedCompany,
                        selectedStatus,
                      )}
                      aria-disabled={currentPage === totalPages}
                      tabIndex={currentPage === totalPages ? -1 : undefined}
                      className={cn(
                        buttonVariants({ variant: "secondary", size: "sm" }),
                        currentPage === totalPages &&
                          "pointer-events-none opacity-50",
                      )}
                    >
                      Berikutnya
                    </Link>
                  </div>
                </nav>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
