import {
  isSupportedRawPhoto,
  maxComplaintPhotoBytes,
  validateComplaintPhoto,
} from "@/lib/complaint-rules";
import { JPEG_QUALITY, MAX_EDGE, resizedDimensions } from "@/lib/gallery-rules";

const DIRECT_UPLOAD_BYTES = 1_500_000;

async function decodeDrawable(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  close: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        close: () => bitmap.close(),
      };
    } catch {
      // Fallback below handles browsers/codecs that reject createImageBitmap options.
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        close: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read this photo format. Try taking a photo or choosing a JPG/PNG image."));
    };
    img.src = url;
  });
}

async function encodeJpeg(
  drawable: { width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void },
  edge: number,
  quality: number,
): Promise<Blob> {
  const size = resizedDimensions(drawable.width, drawable.height, edge);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing is unavailable.");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, size.width, size.height);
  drawable.draw(ctx, size.width, size.height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not compress this photo."))),
      "image/jpeg",
      quality,
    );
  });
}

/** Ensures mobile camera shots (>5 MB or HEIC/empty MIME) are compressed to a <=5 MB JPEG cleanly. */
export async function prepareComplaintPhoto(file: File): Promise<File> {
  if (!isSupportedRawPhoto(file)) {
    throw new Error("Please select an image file (JPG, PNG, WebP, or HEIC) under 25 MB.");
  }
  if (validateComplaintPhoto(file) && file.size <= DIRECT_UPLOAD_BYTES) {
    return file;
  }

  const drawable = await decodeDrawable(file);
  try {
    let blob = await encodeJpeg(drawable, MAX_EDGE, JPEG_QUALITY);
    if (blob.size > maxComplaintPhotoBytes) {
      blob = await encodeJpeg(drawable, 1280, 0.65);
    }
    if (blob.size > maxComplaintPhotoBytes) {
      throw new Error("Compressed photo still exceeds 5 MB. Please choose a smaller photo.");
    }
    const baseName = (file.name || "photo").replace(/\.[^.]+$/, "").slice(0, 120) || "photo";
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } finally {
    drawable.close();
  }
}

export async function prepareComplaintPhotos(files: File[]): Promise<File[]> {
  const prepared: File[] = [];
  for (const file of files) {
    prepared.push(await prepareComplaintPhoto(file));
  }
  return prepared;
}
