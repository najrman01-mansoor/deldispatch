export interface CompressedImageResult {
  dataUrl: string;
  mimeType: 'image/jpeg';
  fileName: string;
}

const MAX_DIMENSION = 1600;
const MAX_DATA_URL_LENGTH = 760000;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode selected image file.'));
    img.src = src;
  });
}

export async function compressImageToDataUrl(
  file: File,
  targetFileName?: string
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const srcW = img.naturalWidth || img.width || 800;
    const srcH = img.naturalHeight || img.height || 600;

    let scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
    const qualities = [0.9, 0.82, 0.7, 0.56, 0.42];

    for (let scaleAttempt = 0; scaleAttempt < 3; scaleAttempt++) {
      const width = Math.max(1, Math.round(srcW * scale));
      const height = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas is unavailable for image compression.');
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (
          dataUrl.startsWith('data:image/jpeg;base64,') &&
          dataUrl.length <= MAX_DATA_URL_LENGTH
        ) {
          return {
            dataUrl,
            mimeType: 'image/jpeg',
            fileName: (targetFileName || file.name || 'consignment.jpg').slice(
              0,
              160
            ),
          };
        }
      }

      scale *= 0.72;
    }

    throw new Error('Consignment image is too large even after compression. Please pick a smaller image.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
