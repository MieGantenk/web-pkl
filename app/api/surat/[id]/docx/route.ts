import { getAuthorizedSuratData } from "@/lib/letters/get-authorized-surat-data";
import { renderSuratDocx } from "@/lib/letters/render-surat-docx";
import { suratFileName } from "@/lib/surat";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const result = await getAuthorizedSuratData(id, new URL(request.url));

  if (!result.ok) {
    return new Response(result.message, { status: result.status });
  }

  const buffer = await renderSuratDocx(result.data);
  const filename = suratFileName(
    result.data.surat.jenis,
    result.data.surat.nomor,
  ).replace(/\.pdf$/i, ".docx");

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
