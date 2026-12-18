import { safeUrl } from "./content";

export type EpubImage = {
  type: "png" | "jpeg" | "gif";
  bytes: Uint8Array;
};

// Decode in an isolated image context. Never copy SVG markup, scripts or
// external references into a reader, and keep WebP usable on older readers.
async function decodeImage(blob: Blob): Promise<EpubImage> {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    const header = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    const type =
      header[0] === 0xff && header[1] === 0xd8
        ? "jpeg"
        : header[0] === 0x89 && header[1] === 0x50
          ? "png"
          : header[0] === 0x47 && header[1] === 0x49
            ? "gif"
            : null;
    if (type) return { type, bytes: new Uint8Array(await blob.arrayBuffer()) };

    const canvas = document.createElement("canvas");
    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.min(1, 4096 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => (result ? resolve(result) : reject()), "image/png"),
    );
    return { type: "png", bytes: new Uint8Array(await png.arrayBuffer()) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadEpubImage(source: string): Promise<EpubImage> {
  if (!safeUrl(source, true) || source.startsWith("#")) throw new Error();
  const response = await fetch(source, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error();
  return decodeImage(await response.blob());
}
