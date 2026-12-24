export const figureAccept = "image/png,image/jpeg,image/webp,image/gif";
const maxFileBytes = 12 * 1024 * 1024;
// Base64 expands this to roughly 1 MiB of manuscript text.
const maxStoredBytes = 768 * 1024;
const maxEdge = 1600;
const invalid = "이미지를 읽지 못했습니다. 파일이 손상되지 않았는지 확인해 주세요.";

export async function validateFigureFile(file: File) {
  if (!figureAccept.split(",").includes(file.type))
    throw new Error("PNG, JPG, WebP, GIF 파일을 선택해 주세요.");
  if (!file.size) throw new Error("빈 파일은 사용할 수 없습니다.");
  if (file.size > maxFileBytes) throw new Error("12MB 이하의 이미지를 선택해 주세요.");

  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...head);
  const matches = file.type === "image/png" ? signature.startsWith("\x89PNG\r\n\x1a\n")
    : file.type === "image/jpeg" ? signature.startsWith("\xff\xd8\xff")
    : file.type === "image/gif" ? /^GIF8[79]a/.test(signature)
    : signature.startsWith("RIFF") && signature.slice(8) === "WEBP";
  if (!matches) throw new Error("이미지 형식이 파일 내용과 일치하지 않습니다.");
}

export function figureSize(width: number, height: number) {
  const edge = Math.max(width, height);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || Math.min(width, height) < 1)
    throw new Error(invalid);
  if (edge > 16384 || width * height > 50_000_000)
    throw new Error("해상도가 너무 높습니다. 이미지 크기를 줄여 주세요.");
  const scale = Math.min(1, maxEdge / edge);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(invalid)), type, 0.86);
  });
}

async function optimize(file: File, image: HTMLImageElement) {
  const { naturalWidth, naturalHeight } = image;
  const { width, height } = figureSize(naturalWidth, naturalHeight);
  const resize = width !== naturalWidth || height !== naturalHeight;
  const fits = !resize && file.size <= maxStoredBytes;
  // Drawing an animated GIF onto a canvas would silently discard frames.
  if (!fits && file.type === "image/gif")
    throw new Error("GIF는 긴 변이 1,600px 이하이고 용량이 768KB 이하여야 합니다.");

  // Check dimensions before requesting a full pixel decode.
  await image.decode().catch(() => { throw new Error(invalid); });
  if (fits) return file;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error(invalid);
  for (const scale of [1, 0.75, 0.5]) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Preserve transparency, and prefer lossless PNG for diagrams.
    if (scale === 1 && file.type === "image/png") {
      const png = await encode(canvas, "image/png");
      if (png.size <= maxStoredBytes) return png;
    }
    const result = await encode(canvas, file.type === "image/jpeg" ? "image/jpeg" : "image/webp");
    if (result.size <= maxStoredBytes) return result;
  }
  throw new Error("저장하기에 이미지 용량이 너무 큽니다. 크기를 줄여 다시 선택해 주세요.");
}

export async function uploadFigure(file: File) {
  await validateFigureFile(file);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(invalid));
      image.src = url;
    });
    const result = await optimize(file, image);
    const src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(invalid));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(result);
    });
    return { src, optimized: result !== file };
  } finally {
    URL.revokeObjectURL(url);
  }
}
