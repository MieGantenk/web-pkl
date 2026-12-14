import "server-only";

import {
  AlignmentType,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
} from "docx";

import type { SuratPdfData } from "@/lib/data/admin-surat";
import { formatSuratDate, getSuratContent } from "@/lib/letters/content";

const font = "Times New Roman";
const fontSize = 24;
const bodyParagraph = {
  spacing: { after: 160 },
  alignment: AlignmentType.JUSTIFIED,
  widowControl: true,
  wordWrap: true,
} as const;

function run(text: string, options: { bold?: boolean } = {}) {
  return new TextRun({
    text,
    font,
    size: fontSize,
    bold: options.bold,
  });
}

function paragraph(
  text: string,
  options: {
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    bold?: boolean;
    indent?: number;
    after?: number;
  } = {},
) {
  return new Paragraph({
    children: [run(text, { bold: options.bold })],
    alignment: options.alignment ?? AlignmentType.LEFT,
    indent: options.indent ? { left: options.indent } : undefined,
    spacing: { after: options.after ?? 120 },
    widowControl: true,
    wordWrap: true,
  });
}

function field(label: string, value: string | null | undefined, indent = 0) {
  return new Paragraph({
    children: [
      run(label),
      run(" : "),
      run(value ?? ""),
    ],
    indent: indent ? { left: indent } : undefined,
    spacing: { after: 40 },
    widowControl: true,
    wordWrap: true,
  });
}

function studentFields(
  data: SuratPdfData,
  order: "kelas-first" | "jurusan-first" = "kelas-first",
  indent = 0,
) {
  const student = data.students[0];

  if (!student) {
    return [paragraph("Data siswa belum tersedia.")];
  }

  const fields = [
    ["Nama", student.nama],
    ["NIS", student.nis],
    ...(order === "jurusan-first"
      ? [
          ["Jurusan", student.jurusan?.nama ?? "—"],
          ["Kelas", student.kelas ?? "—"],
        ]
      : [
          ["Kelas", student.kelas ?? "—"],
          ["Jurusan", student.jurusan?.nama ?? "—"],
        ]),
  ] as const;

  return fields.map(([label, value]) => field(label, value, indent));
}

function imageParagraph(dataUrl: string | null, width: number, height: number) {
  const match = dataUrl?.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);

  if (!match) {
    return null;
  }

  return new Paragraph({
    children: [
      new ImageRun({
        data: Buffer.from(match[2], "base64"),
        type: match[1].toLowerCase() === "png" ? "png" : "jpg",
        transformation: { width, height },
      }),
    ],
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
  });
}

function schoolHeader(data: SuratPdfData) {
  const image = imageParagraph(data.school.kopDataUrl, 580, 136);

  if (image) {
    return image;
  }

  return new Paragraph({
    children: [
      run(data.school.nama, { bold: true }),
      new TextRun({ text: "\n", font, size: fontSize }),
      run(data.school.alamat),
      new TextRun({ text: "\n", font, size: fontSize }),
      run(
        [
          data.school.telepon,
          data.school.email,
          data.school.website,
          "NPSN 70044614",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    ],
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
  });
}

function schoolFooter(data: SuratPdfData) {
  const image = imageParagraph(data.school.footerDataUrl, 580, 72);

  if (image) {
    return image;
  }

  return paragraph(`${data.school.nama} · ${data.school.alamat}`, {
    alignment: AlignmentType.CENTER,
    after: 0,
  });
}

function studentGroup(data: SuratPdfData) {
  if (data.students.length <= 1) {
    return studentFields(data);
  }

  return data.students.flatMap((student, index) => [
    field(`Siswa ${index + 1}`, student.nama),
    field("NIS", student.nis, 720),
    field(
      "Kelas / Jurusan",
      [student.kelas, student.jurusan?.nama].filter(Boolean).join(" / "),
      720,
    ),
  ]);
}

function getBody(data: SuratPdfData) {
  const body = getSuratContent(data);
  const student = data.students[0];
  const company = data.application.perusahaan;
  const dates = `${formatSuratDate(data.application.tanggalMulai)} s/d ${formatSuratDate(data.application.tanggalSelesai)}`;
  const isParentPermit = data.surat.jenis === "izin_orang_tua";
  const isApplication = data.surat.jenis === "pengajuan";
  const isDeparture = data.surat.jenis === "keberangkatan";
  const isMonitoringTask = data.surat.jenis === "tugas_monitoring";
  const children: Paragraph[] = [
    paragraph(body.title, {
      alignment: AlignmentType.CENTER,
      bold: true,
      after: 160,
    }),
  ];

  if (isApplication) {
    children.push(
      paragraph(`Nomor : ${data.surat.nomor ?? ""}`, { after: 40 }),
      paragraph("Lamp  : -", { after: 40 }),
      paragraph("Perihal : Pengajuan Tempat PKL", { after: 180 }),
      paragraph("Kepada Yth :"),
      paragraph(`Bapak/Ibu Pimpinan ${company?.nama ?? "Perusahaan/instansi"}`),
      paragraph("Di tempat", { after: 180 }),
      paragraph("Dengan Hormat,", { after: 180 }),
      paragraph(body.paragraphs[0], bodyParagraph),
      paragraph("Saya yang bertandatangan di bawah ini :", {
        indent: 720,
        after: 100,
      }),
      ...studentFields(data, "jurusan-first", 720),
      paragraph(body.paragraphs[1], { ...bodyParagraph, after: 180 }),
    );
  } else if (isParentPermit) {
    children.push(
      paragraph("Yang bertanda tangan di bawah ini:", { after: 120 }),
      field("Nama Orang Tua/Wali", ""),
      field("Alamat", ""),
      field("No. HP", ""),
      paragraph(body.paragraphs[0], { after: 120 }),
      ...studentFields(data),
      paragraph(
        `Dengan ini memberikan izin kepada putra kami untuk mengikuti Praktik Kerja Lapangan (PKL) yang diselenggarakan oleh ${data.school.nama} pada:`,
        bodyParagraph,
      ),
      field("Tempat PKL", company?.nama),
      field("Alamat Perusahaan", company?.alamat),
      field("Waktu Pelaksanaan", dates),
      paragraph(body.paragraphs[1], bodyParagraph),
      paragraph(body.paragraphs[2], { ...bodyParagraph, after: 180 }),
    );
  } else if (isDeparture) {
    children.push(
      paragraph(`Nomor: ${data.surat.nomor ?? "—"}`, {
        alignment: AlignmentType.CENTER,
        after: 180,
      }),
      paragraph("Yang bertanda tangan di bawah ini:"),
      field("Nama", data.school.kepala),
      field("Jabatan", "Kepala Sekolah"),
      field("Sekolah", data.school.nama),
      paragraph("Dengan ini menerangkan bahwa:", { after: 120 }),
      ...studentFields(data),
      paragraph(body.paragraphs[0], bodyParagraph),
      field("Tempat PKL", company?.nama),
      field("Alamat Perusahaan", company?.alamat),
      paragraph(`${body.paragraphs[1]} ${dates}.`, bodyParagraph),
      paragraph(body.paragraphs[2], bodyParagraph),
      paragraph(body.paragraphs[3], bodyParagraph),
    );
  } else if (isMonitoringTask) {
    children.push(
      paragraph(`Nomor : ${data.surat.nomor ?? "—"}`, {
        alignment: AlignmentType.CENTER,
        after: 180,
      }),
      paragraph("Yang bertanda tangan di bawah ini:"),
      field("Nama", data.school.kepala),
      field("NIY", data.school.niy),
      field("Jabatan", "Kepala Sekolah"),
      field("Unit Kerja", data.school.nama),
      paragraph("Dengan ini menugaskan kepada:"),
      field("Nama", data.application.guru),
      field("Jabatan", "Guru"),
      field("Unit Kerja", data.school.nama),
      ...body.paragraphs.map((text) => paragraph(text, bodyParagraph)),
    );
  } else {
    children.push(
      paragraph(`Nomor : ${data.surat.nomor ?? "—"}`, {
        alignment: AlignmentType.CENTER,
        after: 180,
      }),
      ...studentGroup(data),
      paragraph("", { after: 40 }),
      ...body.paragraphs.map((text) => paragraph(text, bodyParagraph)),
    );
  }

  if (isParentPermit) {
    children.push(
      paragraph(".................................., .................", {
        indent: 0,
        after: 80,
      }),
      paragraph(body.signature, { after: 760 }),
      paragraph("______________________________", { after: 40 }),
      paragraph("(tanda tangan dan nama jelas)", { after: 0 }),
    );
  } else {
    children.push(
      paragraph(`Subang, ${formatSuratDate(data.surat.tanggalTerbit)}`, {
        alignment: AlignmentType.RIGHT,
        after: 80,
      }),
      ...body.signature
        .split("\n")
        .map((text) => paragraph(text, { alignment: AlignmentType.RIGHT, after: 40 })),
      paragraph("", { alignment: AlignmentType.RIGHT, after: 480 }),
      paragraph(body.signer || student?.nama || "", {
        alignment: AlignmentType.RIGHT,
        bold: true,
        after: 40,
      }),
      ...(body.signature.includes("Kepala Sekolah")
        ? [
            paragraph(`NIY. ${data.school.niy}`, {
              alignment: AlignmentType.RIGHT,
              after: 0,
            }),
          ]
        : []),
    );
  }

  return children;
}

export function renderSuratDocx(data: SuratPdfData) {
  const isParentPermit = data.surat.jenis === "izin_orang_tua";
  const isApplication = data.surat.jenis === "pengajuan";
  const header = new Header({ children: [schoolHeader(data)] });
  const footer = new Footer({ children: [schoolFooter(data)] });
  const document = new Document({
    creator: data.school.nama,
    title: getSuratContent(data).title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: {
              top: isParentPermit ? 3840 : isApplication ? 3300 : 3000,
              right: 1417,
              bottom: 1750,
              left: 1417,
              header: 420,
              footer: 420,
            },
          },
        },
        headers: { default: header },
        footers: { default: footer },
        children: getBody(data),
      },
    ],
  });

  return Packer.toBuffer(document);
}
