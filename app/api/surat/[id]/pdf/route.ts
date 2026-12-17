import { getAuthorizedSuratData } from "@/lib/letters/get-authorized-surat-data";
import { renderSuratPdf } from "@/lib/letters/render-surat";
import { createAdminClient } from "@/lib/supabase/admin";
import { suratFileName } from "@/lib/surat";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const url = new URL(request.url);
  const result = await getAuthorizedSuratData(id, url);

  if (!result.ok) {
    return new Response(result.message, { status: result.status });
  }

  const data = result.data;

  const download = url.searchParams.get("download") === "1";

  if (data.surat.filePath) {
    const admin = createAdminClient();
    const { data: file, error } = await admin.storage
      .from("surat")
      .download(data.surat.filePath);

    if (!error && file) {
      const extension =
        data.surat.filePath.split(".").pop()?.toLowerCase() ?? "pdf";
      const contentType =
        extension === "pdf"
          ? "application/pdf"
          : extension === "docx"
            ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            : extension === "png"
              ? "image/png"
              : extension === "jpg" || extension === "jpeg"
                ? "image/jpeg"
                : "application/octet-stream";
      const baseName = suratFileName(
        data.surat.jenis,
        data.surat.nomor,
      ).replace(/\.pdf$/i, "");
      const filename = `${baseName}.${extension}`;

      const forceDownload = extension === "docx";

      return new Response(await file.arrayBuffer(), {
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `${download || forceDownload ? "attachment" : "inline"}; filename="${filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
  }

  const buffer = await renderSuratPdf(data);
  const filename = suratFileName(data.surat.jenis, data.surat.nomor);

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
