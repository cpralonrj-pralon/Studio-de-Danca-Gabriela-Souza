import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getServerCmsContext } from "@/lib/cms/server-permissions";
import { sanitizeSvgContent } from "@/lib/cms/svg-sanitizer";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(request: NextRequest) {
  const ctx = await getServerCmsContext();
  if (!ctx || !ctx.can("website.manage_media")) {
    return NextResponse.json(
      { ok: false, error: "Sem permissão (website.manage_media) para enviar imagens do website." },
      { status: 403 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Envio inválido de arquivo." }, { status: 400 });
  }

  const file = formData.get("file");
  const folderRaw = String(formData.get("folder") ?? "geral");
  const folder = folderRaw.replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "geral";
  const title = String(formData.get("title") ?? "").trim();
  const altText = String(formData.get("alt_text") ?? "").trim();
  const category = String(formData.get("category") ?? folder).trim().slice(0, 48) || "geral";
  const galleryId = String(formData.get("gallery_id") ?? "").trim() || null;
  const width = Number(formData.get("width") ?? 0) || null;
  const height = Number(formData.get("height") ?? 0) || null;
  const replaceMediaId = String(formData.get("replace_media_id") ?? "").trim() || null;
  const registerInLibrary = String(formData.get("register_in_library") ?? "true") !== "false";

  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Selecione um arquivo de imagem." }, { status: 400 });
  }

  const ext = ALLOWED_MIME_TYPES[file.type];
  if (!ext) {
    return NextResponse.json(
      { ok: false, error: "Formato não suportado. Envie JPG, PNG, WebP ou SVG." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "A imagem deve ter no máximo 5 MB." },
      { status: 400 }
    );
  }

  let buffer: Buffer;
  if (file.type === "image/svg+xml") {
    const rawText = await file.text();
    const sanitized = sanitizeSvgContent(rawText);
    if (!sanitized.ok) {
      return NextResponse.json({ ok: false, error: sanitized.error }, { status: 400 });
    }
    buffer = Buffer.from(sanitized.sanitized, "utf8");
  } else {
    const arrayBuffer = await file.arrayBuffer();
    buffer = Buffer.from(arrayBuffer);
  }

  const storagePath = `${ctx.school.id}/${folder}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
  const admin = createAdminSupabaseClient();

  const { error: uploadErr } = await admin.storage
    .from("website-media")
    .upload(storagePath, buffer, {
      contentType: file.type,
      upsert: false,
      cacheControl: "31536000",
    });

  if (uploadErr) {
    return NextResponse.json(
      {
        ok: false,
        error: `Falha ao enviar imagem para o Storage: ${uploadErr.message}`,
      },
      { status: 500 }
    );
  }

  const { data: publicData } = admin.storage.from("website-media").getPublicUrl(storagePath);
  const publicUrl = publicData.publicUrl;

  let mediaId: string | null = replaceMediaId;
  if (replaceMediaId) {
    const { data: existingMedia } = await admin
      .from("website_media")
      .select("id, storage_path")
      .eq("id", replaceMediaId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (existingMedia) {
      await admin
        .from("website_media")
        .update({
          mime_type: file.type,
          file_size_bytes: buffer.length,
          width,
          height,
          storage_path: storagePath,
          public_url: publicUrl,
          ...(title ? { title } : {}),
          ...(altText ? { alt_text: altText } : {}),
        })
        .eq("id", replaceMediaId)
        .eq("school_id", ctx.school.id);

      if (existingMedia.storage_path && existingMedia.storage_path !== storagePath) {
        await admin.storage.from("website-media").remove([existingMedia.storage_path]);
      }
    }
  } else if (registerInLibrary) {
    const cleanTitle = title || file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Imagem do site";
    const { data: inserted } = await admin
      .from("website_media")
      .insert({
        school_id: ctx.school.id,
        gallery_id: galleryId,
        title: cleanTitle,
        alt_text: altText || cleanTitle,
        media_type: folder === "banners" ? "banner" : "image",
        category,
        mime_type: file.type,
        file_size_bytes: buffer.length,
        width,
        height,
        storage_path: storagePath,
        public_url: publicUrl,
        uploaded_by: ctx.user.id,
      })
      .select("id")
      .maybeSingle();

    mediaId = (inserted?.id as string | undefined) ?? null;
  }

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: replaceMediaId ? "WEBSITE_IMAGE_REPLACED" : "WEBSITE_IMAGE_UPLOADED",
    entity_type: "website_media",
    entity_id: mediaId,
    new_data: {
      storage_path: storagePath,
      mime_type: file.type,
      size_bytes: buffer.length,
      width,
      height,
      folder,
      category,
    },
  });

  return NextResponse.json({
    ok: true,
    mediaId,
    publicUrl,
    storagePath,
    mimeType: file.type,
    sizeBytes: buffer.length,
  });
}
