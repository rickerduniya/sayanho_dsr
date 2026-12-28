/**
 * Client-side binary/base64 and floor-plan image compression helpers so cloud
 * project assets stay safely below Firestore's 1 MiB per-document limit.
 */

export const MAX_CLOUD_IMAGE_BYTES = 650 * 1024; // ~867 KB after Base64 encoding
export const MAX_CLOUD_IMAGE_B64_LENGTH = 950_000;

export interface CompressedCloudImage {
    base64Data: string;
    mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
    width: number;
    height: number;
    bytes: number;
    sha256: string;
}

const DIMENSION_STEPS = [1600, 1400, 1200, 1000, 800];
const QUALITY_STEPS = [0.78, 0.68, 0.56, 0.45];

export function uint8ArrayToBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        const bytes = new Uint8Array(digest);
        return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    }
    // Non-secure-context fallback (should not happen on HTTPS or localhost)
    const bytes = new Uint8Array(buffer);
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < bytes.length; i++) {
        h1 = Math.imul(h1 ^ bytes[i], 16777619) >>> 0;
        h2 = Math.imul(h2 ^ bytes[bytes.length - 1 - i], 2246822507) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}-${bytes.length}`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
    const buffer = await blob.arrayBuffer();
    return uint8ArrayToBase64(new Uint8Array(buffer));
}

export function base64ToBlob(base64Data: string, mimeType: string): Blob {
    const bytes = base64ToUint8Array(base64Data);
    return new Blob([bytes as BlobPart], { type: mimeType });
}

interface DecodedImage {
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup: () => void;
}

async function decodeImageBlob(blob: Blob): Promise<DecodedImage> {
    if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        return {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            cleanup: () => bitmap.close(),
        };
    }

    const objectUrl = URL.createObjectURL(blob);
    return new Promise<DecodedImage>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            resolve({
                source: img,
                width: img.naturalWidth || img.width,
                height: img.naturalHeight || img.height,
                cleanup: () => URL.revokeObjectURL(objectUrl),
            });
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Could not decode floor plan image for compression.'));
        };
        img.src = objectUrl;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), type, quality);
    });
}

/**
 * Compresses a floor-plan image Blob to WebP (with JPEG fallback) so it fits
 * inside a single Firestore asset document while keeping lines readable.
 */
export async function compressFloorPlanForCloud(sourceBlob: Blob): Promise<CompressedCloudImage> {
    const sourceBuffer = await sourceBlob.arrayBuffer();
    const sourceSha = await sha256Hex(sourceBuffer);
    const decoded = await decodeImageBlob(sourceBlob);

    try {
        const originalLongEdge = Math.max(decoded.width, decoded.height);

        // If the image is already tiny and in an allowed format, keep it untouched.
        if (
            sourceBlob.size <= MAX_CLOUD_IMAGE_BYTES &&
            (sourceBlob.type === 'image/webp' || sourceBlob.type === 'image/jpeg' || sourceBlob.type === 'image/png')
        ) {
            const base64Data = uint8ArrayToBase64(new Uint8Array(sourceBuffer));
            if (base64Data.length <= MAX_CLOUD_IMAGE_B64_LENGTH) {
                return {
                    base64Data,
                    mimeType: sourceBlob.type,
                    width: decoded.width,
                    height: decoded.height,
                    bytes: sourceBlob.size,
                    sha256: sourceSha,
                };
            }
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Canvas 2D context is unavailable for image compression.');
        }

        let bestBlob: Blob | null = null;
        let bestWidth = decoded.width;
        let bestHeight = decoded.height;

        for (const maxEdge of DIMENSION_STEPS) {
            const scale = originalLongEdge > maxEdge ? maxEdge / originalLongEdge : 1;
            const targetW = Math.max(1, Math.round(decoded.width * scale));
            const targetH = Math.max(1, Math.round(decoded.height * scale));
            canvas.width = targetW;
            canvas.height = targetH;

            // Fill white so transparent PNG blueprints stay crisp on JPEG fallback.
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

            for (const quality of QUALITY_STEPS) {
                let candidate = await canvasToBlob(canvas, 'image/webp', quality);
                if (!candidate || candidate.type !== 'image/webp') {
                    candidate = await canvasToBlob(canvas, 'image/jpeg', quality);
                }
                if (!candidate) continue;

                bestBlob = candidate;
                bestWidth = targetW;
                bestHeight = targetH;

                if (candidate.size <= MAX_CLOUD_IMAGE_BYTES) {
                    const outBuffer = await candidate.arrayBuffer();
                    const base64Data = uint8ArrayToBase64(new Uint8Array(outBuffer));
                    if (base64Data.length <= MAX_CLOUD_IMAGE_B64_LENGTH) {
                        const mimeType = candidate.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
                        return {
                            base64Data,
                            mimeType,
                            width: targetW,
                            height: targetH,
                            bytes: candidate.size,
                            sha256: sourceSha,
                        };
                    }
                }
            }
        }

        if (bestBlob) {
            const outBuffer = await bestBlob.arrayBuffer();
            const base64Data = uint8ArrayToBase64(new Uint8Array(outBuffer));
            if (base64Data.length <= MAX_CLOUD_IMAGE_B64_LENGTH) {
                const mimeType = bestBlob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
                return {
                    base64Data,
                    mimeType,
                    width: bestWidth,
                    height: bestHeight,
                    bytes: bestBlob.size,
                    sha256: sourceSha,
                };
            }
        }

        throw new Error('A floor plan image is still too large for cloud storage after compression. Export locally as .sayanho instead.');
    } finally {
        decoded.cleanup();
    }
}
