import { requestMediaPresign } from "./api-client";

/**
 * Compress browser image file client-side via Canvas to WebP/JPEG (max 1600px)
 * before uploading directly to S3/MinIO presigned PUT URL.
 */
export async function compressImageForUpload(
  file: File,
  maxDimension = 1600,
  quality = 0.82,
): Promise<{ blob: Blob; contentType: "image/webp" | "image/jpeg"; filename: string }> {
  if (!file.type.startsWith("image/") || typeof document === "undefined") {
    throw new Error("Only image files can be compressed.");
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    if (webpBlob && webpBlob.size > 0) {
      return { blob: webpBlob, contentType: "image/webp", filename: `${baseName}.webp` };
    }
    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!jpegBlob) throw new Error("Image compression failed");
    return { blob: jpegBlob, contentType: "image/jpeg", filename: `${baseName}.jpg` };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export async function uploadMediaWithPresign(params: {
  file: File;
  entityType: "space" | "menu_item" | "venue_logo";
  token: string;
}): Promise<{ publicUrl: string; mediaType: "image" | "video" }> {
  const isVideo = params.file.type.startsWith("video/");
  let uploadBody: Blob = params.file;
  let filename = params.file.name;
  let contentType = (params.file.type || "image/webp") as
    | "image/jpeg"
    | "image/png"
    | "image/webp"
    | "video/mp4"
    | "video/webm";

  if (!isVideo) {
    const compressed = await compressImageForUpload(params.file);
    uploadBody = compressed.blob;
    filename = compressed.filename;
    contentType = compressed.contentType;
  }

  const presign = await requestMediaPresign(
    { filename, content_type: contentType, entity_type: params.entityType },
    params.token,
  );
  const putRes = await fetch(presign.upload_url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: uploadBody,
  });
  if (!putRes.ok) {
    throw new Error(`Storage upload failed (${putRes.status})`);
  }
  return {
    publicUrl: presign.public_url,
    mediaType: isVideo ? "video" : "image",
  };
}
