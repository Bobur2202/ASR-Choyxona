import { NextRequest } from "next/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const mediaBase = (
    process.env.S3_ENDPOINT_URL || "http://localhost:9000"
  ).replace(/\/+$/, "");
  const safePath = path.map((seg) => encodeURIComponent(seg)).join("/");
  const upstreamUrl = `${mediaBase}/asr-media/${safePath}`;

  try {
    const res = await fetch(upstreamUrl, { cache: "no-store" });
    if (!res.ok) {
      return new Response("Not Found", { status: res.status });
    }
    const buf = await res.arrayBuffer();
    const contentType = res.headers.get("content-type") || "image/webp";
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buf.byteLength),
        "Cache-Control": "public, max-age=86400, immutable",
      },
    });
  } catch {
    return new Response("Media upstream unavailable", { status: 502 });
  }
}
