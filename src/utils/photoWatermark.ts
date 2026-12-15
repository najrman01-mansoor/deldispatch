import { formatIstDisplayDateTime } from './istTime';

export interface PhotoStampMetadata {
  dispatchDate: string;
  capturedAtIso: string;
  locationText: string;
}

function formatCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lng).toFixed(5)}° ${lngDir}`;
}

export async function resolveDeviceLocationLabel(): Promise<string> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'GPS not supported on this device';
  }

  const coords = await new Promise<{ lat: number; lng: number } | null>(
    (resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          }),
        () => resolve(null),
        {
          enableHighAccuracy: true,
          timeout: 7000,
          maximumAge: 60000,
        }
      );
    }
  );

  if (!coords) {
    return 'Location permission unavailable';
  }

  const coordText = formatCoords(coords.lat, coords.lng);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        coords.lat
      )}&longitude=${encodeURIComponent(coords.lng)}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (res.ok) {
      const geo = (await res.json()) as {
        locality?: string;
        city?: string;
        principalSubdivision?: string;
      };
      const placeParts = Array.from(
        new Set(
          [geo.locality, geo.city, geo.principalSubdivision]
            .map((v) => (v || '').trim())
            .filter(Boolean)
        )
      );
      if (placeParts.length > 0) {
        return `${placeParts.join(', ')} (${coordText})`;
      }
    }
  } catch {
    // Fall back to GPS coordinates cleanly
  }

  return coordText;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to read image file.'));
    img.src = src;
  });
}

function wrapTextLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

export async function stampConsignmentPhoto(
  file: File,
  meta: PhotoStampMetadata
): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const srcW = img.naturalWidth || img.width || 1280;
    const srcH = img.naturalHeight || img.height || 960;

    // Keep high quality up to 1920px on longest side
    const maxDim = 1920;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const fontSize = Math.max(14, Math.round(width * 0.022));
    const lineHeight = Math.round(fontSize * 1.4);
    const padX = Math.max(14, Math.round(width * 0.024));
    const padY = Math.max(12, Math.round(fontSize * 0.75));
    const maxTextWidth = width - padX * 2;

    const capturedLabel = formatIstDisplayDateTime(meta.capturedAtIso);
    const line1 = `SHREEJI DISPATCH  |  Pick Date: ${meta.dispatchDate || 'Not Set'}`;
    const line2 = `Timestamp: ${capturedLabel}`;
    const line3 = `Location: ${meta.locationText}`;

    ctx.font = `600 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    const wrappedLines = [
      ...wrapTextLine(ctx, line1, maxTextWidth),
      ...wrapTextLine(ctx, line2, maxTextWidth),
      ...wrapTextLine(ctx, line3, maxTextWidth),
    ];

    const bannerHeight = wrappedLines.length * lineHeight + padY * 2;
    const bannerY = Math.max(0, height - bannerHeight);

    // Dark readable overlay with Shreeji dark-red accent border
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, bannerY, width, bannerHeight);

    ctx.fillStyle = '#991b1b';
    ctx.fillRect(0, bannerY, width, Math.max(3, Math.round(fontSize * 0.18)));

    ctx.textBaseline = 'top';
    wrappedLines.forEach((line, idx) => {
      ctx.font =
        idx === 0
          ? `700 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`
          : `500 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      ctx.fillStyle = idx === 0 ? '#fecaca' : '#f8fafc';
      ctx.fillText(line, padX, bannerY + padY + idx * lineHeight);
    });

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
    );
    if (!blob) return file;

    const baseName = (file.name || 'consignment').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
