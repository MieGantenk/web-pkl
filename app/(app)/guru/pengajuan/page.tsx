import type { Metadata } from "next";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  MapPin,
  Users,
} from "lucide-react";

import { EmptyState } from "@/components/pkl/EmptyState";
import { KetuaProdiDecisionPanel } from "@/components/pkl/KetuaProdiDecisionPanel";
import { PengajuanBadge } from "@/components/pkl/StatusBadge";
import { requireKetuaProdi } from "@/lib/auth";
import { getKetuaProdiQueue } from "@/lib/data/ketua-prodi";
import { cn } from "@/lib/utils";
import { postgresUuidPattern } from "@/lib/validators/common";

export const metadata: Metadata = {
  title: "Pengajuan Prodi",
};

export const instant = false;

const card =
  "rounded-md border border-border bg-surface p-4 shadow-xs sm:p-6";

type SearchParams = Promise<{
  page?: string;
  pengajuan?: string;
}>;

function formatDate(value: string | null) {
  return value
    ? format(parseISO(value), "d MMM yyyy", { locale: localeId })
    : "—";
}

function formatDateTime(value: string) {
  return format(parseISO(value), "d MMM yyyy · HH.mm", {
    locale: localeId,
  });
}

export default async function KetuaProdiPengajuanPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const profile = await requireKetuaProdi();
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const selectedParam =
    typeof params.pengajuan === "string" ? params.pengajuan : "";
  const selectedId = postgresUuidPattern.test(selectedParam)
    ? selectedParam
    : "";
  const data = await getKetuaProdiQueue(profile.id, { page, selectedId });
  const selected = data.selected;
  const from = data.total === 0 ? 0 : (page - 1) * 10 + 1;
  const to = Math.min(page * 10, data.total);

  function pageHref(targetPage: number, pengajuanId?: string) {
    const query = new URLSearchParams();
    if (targetPage > 1) query.set("page", String(targetPage));
    if (pengajuanId) query.set("pengajuan", pengajuanId);
    const search = query.toString();
    return search ? `/guru/pengajuan?${search}` : "/guru/pengajuan";
  }

  return (
    <div>
      <header className="mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] font-medium leading-[18px] text-muted">
            Ketua Prodi · {data.jurusan}
          </p>
          <h1 className="mt-1 font-display text-[32px] font-semibold leading-10 tracking-[-0.02em] text-ink">
            Pengajuan tempat PKL
          </h1>
          <p className="mt-2 max-w-[60ch] text-base leading-[26px] text-ink-soft">
            Tinjau kecocokan tempat PKL yang diajukan siswa jurusan {data.jurusan}.
          </p>
        </div>
        <p className="text-sm text-muted sm:text-right">
          <span className="font-display text-2xl font-semibold text-ink tabular-nums">
            {data.total}
          </span>{" "}
          menunggu keputusan
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside
          className={cn(
            "overflow-hidden rounded-md border border-border bg-surface shadow-xs",
            selected && "hidden lg:block",
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Antrean</h2>
            <span className="text-[13px] text-muted tabular-nums">
              {data.total} pengajuan
            </span>
          </div>

          {data.items.length ? (
            <>
              <ul className="max-h-[480px] divide-y divide-border overflow-y-auto lg:max-h-[calc(100vh-16rem)]">
                {data.items.map((item) => {
                  const active = item.id === selected?.id;

                  return (
                    <li key={item.id}>
                      <Link
                        href={pageHref(page, item.id)}
                        prefetch={false}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "block px-4 py-3 transition-colors hover:bg-surface-muted/60",
                          active && "bg-brand-50",
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="truncate text-sm font-medium text-ink">
                            {item.student.nama}
                          </p>
                          <PengajuanBadge status={item.status} />
                        </div>
                        <p className="mt-1 truncate text-[13px] leading-[18px] text-ink-soft">
                          {item.company.nama}
                          {item.company.kota ? ` · ${item.company.kota}` : ""}
                        </p>
                        <p className="mt-1 text-[12px] leading-4 text-muted">
                          {formatDateTime(item.createdAt)} ·{" "}
                          {item.members.length} siswa
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              {data.pageCount > 1 ? (
                <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3 text-[12px] leading-4 text-muted">
                  {page > 1 ? (
                    <Link
                      href={pageHref(page - 1)}
                      className="inline-flex h-11 items-center gap-1 font-semibold text-brand-700 hover:text-brand-800"
                    >
                      <ChevronLeft className="size-4" aria-hidden />
                      Sebelumnya
                    </Link>
                  ) : (
                    <span aria-disabled="true" className="opacity-50">
                      Sebelumnya
                    </span>
                  )}
                  <span className="tabular-nums">
                    {page}/{data.pageCount}
                  </span>
                  {page < data.pageCount ? (
                    <Link
                      href={pageHref(page + 1)}
                      className="inline-flex h-11 items-center gap-1 font-semibold text-brand-700 hover:text-brand-800"
                    >
                      Berikutnya
                      <ChevronRight className="size-4" aria-hidden />
                    </Link>
                  ) : (
                    <span aria-disabled="true" className="opacity-50">
                      Berikutnya
                    </span>
                  )}
                </div>
              ) : null}
            </>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={ClipboardCheck}
                title="Belum ada pengajuan"
                description="Pengajuan baru dari siswa jurusan ini akan muncul di sini."
              />
            </div>
          )}

          <p className="border-t border-border px-4 py-2 text-[12px] leading-4 text-muted tabular-nums">
            Menampilkan {from}–{to} dari {data.total}
          </p>
        </aside>

        <section className={cn(!selected && "hidden lg:block")}>
          {!selected ? (
            <div className={card}>
              <EmptyState
                icon={ClipboardCheck}
                title="Pilih pengajuan"
                description="Periksa informasi perusahaan sebelum memberi keputusan."
              />
            </div>
          ) : (
            <div className={card}>
              <Link
                href={pageHref(page)}
                className="inline-flex h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-800 lg:hidden"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Kembali ke antrean
              </Link>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-[13px] font-medium leading-[18px] text-muted">
                    {selected.company.nama}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
                    {selected.student.nama}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {[
                      selected.student.nis,
                      selected.student.kelas,
                      data.jurusan,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <PengajuanBadge status={selected.status} />
              </div>

              <div className="mt-5 border-t border-border pt-4">
                <h3 className="text-base font-semibold text-ink">
                  Informasi tempat PKL
                </h3>
                <dl className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="text-[13px] font-medium text-muted">
                      Alamat
                    </dt>
                    <dd className="mt-0.5 flex items-start gap-2 text-sm leading-[22px] text-ink">
                      <MapPin
                        className="mt-0.5 size-4 shrink-0 text-brand-600"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span>
                        {selected.company.alamat}
                        {selected.company.kota
                          ? ` · ${selected.company.kota}`
                          : ""}
                      </span>
                    </dd>
                  </div>
                  {selected.company.telepon ? (
                    <div>
                      <dt className="text-[13px] font-medium text-muted">
                        Telepon
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selected.company.telepon}
                      </dd>
                    </div>
                  ) : null}
                  {selected.company.email ? (
                    <div>
                      <dt className="text-[13px] font-medium text-muted">
                        Email
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selected.company.email}
                      </dd>
                    </div>
                  ) : null}
                  {selected.company.website ? (
                    <div className="sm:col-span-2">
                      <dt className="text-[13px] font-medium text-muted">
                        Situs web
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selected.company.website}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-[13px] font-medium text-muted">
                      Periode
                    </dt>
                    <dd className="mt-0.5 text-sm text-ink">
                      {selected.period.nama} · {selected.period.tahunAjaran}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[13px] font-medium text-muted">
                      Perkiraan pelaksanaan
                    </dt>
                    <dd className="mt-0.5 text-sm text-ink tabular-nums">
                      {formatDate(selected.tanggalMulai)} –{" "}
                      {formatDate(selected.tanggalSelesai)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[13px] font-medium text-muted">
                      Diajukan
                    </dt>
                    <dd className="mt-0.5 text-sm text-ink tabular-nums">
                      {formatDateTime(selected.createdAt)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-start gap-2 border-t border-border pt-4">
                  <Users
                    className="mt-0.5 size-4 shrink-0 text-brand-600"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <div>
                    <p className="text-[13px] font-medium text-ink">
                      Anggota kelompok
                    </p>
                    <ul className="mt-1 space-y-1 text-sm leading-[22px] text-ink-soft">
                      {selected.members.map((member) => (
                        <li key={member.id}>
                          {member.nama} · {member.nis}
                          {member.kelas ? ` · ${member.kelas}` : ""}
                          {member.peran === "ketua" ? " · Ketua kelompok" : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {selected.catatan ? (
                  <p className="mt-4 border-t border-border pt-4 text-sm leading-[22px] text-ink-soft">
                    Catatan siswa: {selected.catatan}
                  </p>
                ) : null}
              </div>

              <KetuaProdiDecisionPanel
                pengajuanId={selected.id}
                key={`${selected.id}-${selected.status}`}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
