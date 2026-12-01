"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { setSiswaPeriodeAction } from "@/lib/actions/admin-periode";
import type { PeriodeSiswaRow } from "@/lib/data/admin-periode";

export function PeriodeSiswaManager({
  periodId,
  classes,
  students,
}: {
  periodId: string;
  classes: Array<{ nama: string; jumlah: number }>;
  students: PeriodeSiswaRow[];
}) {
  const router = useRouter();
  const [selectedClass, setSelectedClass] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  async function setClass(assign: boolean) {
    if (!selectedClass) {
      toast.error("Pilih kelas terlebih dahulu.");
      return;
    }

    const pendingKey = assign ? "class-add" : "class-remove";
    setPending(pendingKey);
    try {
      const result = await setSiswaPeriodeAction({
        periodId,
        className: selectedClass,
        assign,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        assign
          ? `${result.updated ?? 0} siswa ditetapkan ke periode ini.`
          : `${result.updated ?? 0} siswa dikeluarkan dari periode ini.`,
      );
      if (result.warning) toast.warning(result.warning);
      router.refresh();
    } catch {
      toast.error("Perubahan kelas belum dapat disimpan. Coba lagi.");
    } finally {
      setPending(null);
    }
  }

  async function setStudent(student: PeriodeSiswaRow) {
    const assign = student.periode_id !== periodId;
    setPending(student.id);

    try {
      const result = await setSiswaPeriodeAction({
        periodId,
        studentId: student.id,
        assign,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        assign ? "Siswa ditetapkan ke periode ini." : "Siswa dikeluarkan dari periode ini.",
      );
      if (result.warning) toast.warning(result.warning);
      router.refresh();
    } catch {
      toast.error("Perubahan siswa belum dapat disimpan. Coba lagi.");
    } finally {
      setPending(null);
    }
  }

    return (
    <div className="space-y-4">
      <div className="rounded-sm border border-border bg-surface-muted p-4">
        <p className="font-medium text-ink">Tetapkan satu kelas sekaligus</p>
        <p className="mt-1 text-sm leading-[22px] text-muted">
          Siswa yang sudah masuk periode lain tidak akan dipindahkan otomatis.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <label htmlFor="kelas-periode" className="sr-only">
            Pilih kelas
          </label>
          <Select
            id="kelas-periode"
            value={selectedClass}
            onChange={(event) => setSelectedClass(event.target.value)}
          >
            <option value="">Pilih kelas</option>
            {classes.map((kelas) => (
              <option key={kelas.nama} value={kelas.nama}>
                {kelas.nama} · {kelas.jumlah} siswa
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            disabled={!selectedClass || pending !== null}
            loading={pending === "class-add"}
            onClick={() => void setClass(true)}
          >
            Tetapkan kelas
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!selectedClass || pending !== null}
            loading={pending === "class-remove"}
            onClick={() => void setClass(false)}
          >
            Keluarkan kelas
          </Button>
        </div>
      </div>

      {students.length ? (
        <ul className="divide-y divide-border rounded-sm border border-border">
          {students.map((student) => {
          const assigned = student.periode_id === periodId;
          const assignedElsewhere =
            student.periode_id !== null && student.periode_id !== periodId;

          return (
            <li
              key={student.id}
              className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{student.nama}</p>
                <p className="text-[13px] leading-[18px] text-muted">
                  NIS {student.nis} · {student.kelas ?? "Kelas belum diatur"}
                </p>
                {assignedElsewhere ? (
                  <p className="mt-1 text-xs text-warning">
                    Sudah ditetapkan ke {student.periode_nama ?? "periode lain"}
                  </p>
                ) : null}
              </div>
              <Button
                size="sm"
                variant={assigned ? "secondary" : "primary"}
                disabled={assignedElsewhere || pending !== null}
                loading={pending === student.id}
                onClick={() => void setStudent(student)}
              >
                {assigned ? "Keluarkan" : "Tetapkan"}
              </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-sm border border-border bg-surface p-4 text-sm text-muted">
          Tidak ada siswa yang cocok dengan pencarian atau filter.
        </p>
      )}
    </div>
  );
}
