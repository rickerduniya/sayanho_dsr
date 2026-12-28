/**
 * CloudProjectService — Persistent project storage on Cloud Firestore (Spark plan)
 *
 * Schema:
 *   users/{uid}
 *     ├── email, displayName, photoURL, lastLoginAt
 *     └── projectIndex: { slot_1?: CloudProjectSummary, ..., slot_5?: CloudProjectSummary }
 *   users/{uid}/projects/{slot_1..slot_5}
 *     ├── name, schemaVersion, updatedAt, payloadEncoding: "gzip-base64", payloadGzipB64
 *     └── imageManifest: { [backgroundImageId]: CloudImageManifestEntry }
 *   users/{uid}/projects/{slot_1..slot_5}/assets/{floor_1..floor_10}
 *     └── mimeType, width, height, bytes, sha256, base64Data
 *
 * Hard caps (5 projects/user, 10 floor-plan images/project) are mirrored in firestore.rules.
 * IndexedDB (LayoutImageStore) acts as a read-through cache keyed by SHA-256 to minimize reads and egress.
 */

import pako from 'pako';
import { User } from 'firebase/auth';
import {
    doc,
    getDoc,
    setDoc,
    writeBatch,
    deleteField,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../config/firebase';
import { CanvasSheet } from '../types';
import { stripSheetsForApi, LightCanvasSheet } from '../utils/payloadUtils';
import { layoutImageStore } from '../utils/LayoutImageStore';
import { reconstructSheets, restoreSvgContent } from '../utils/projectSerialization';
import { ProjectLayoutPayload } from '../utils/LocalProjectService';
import {
    base64ToBlob,
    base64ToUint8Array,
    compressFloorPlanForCloud,
    sha256Hex,
    uint8ArrayToBase64,
} from '../utils/imageCompression';

export const CLOUD_SLOTS = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'] as const;
export type CloudSlotId = (typeof CLOUD_SLOTS)[number];

export const ASSET_SLOTS = [
    'floor_1', 'floor_2', 'floor_3', 'floor_4', 'floor_5',
    'floor_6', 'floor_7', 'floor_8', 'floor_9', 'floor_10',
] as const;
export type AssetSlotId = (typeof ASSET_SLOTS)[number];

export const MAX_CLOUD_PROJECTS = CLOUD_SLOTS.length;
export const MAX_CLOUD_FLOOR_IMAGES = ASSET_SLOTS.length;
const SCHEMA_VERSION = 1;
const MAX_GZIP_B64_LENGTH = 950_000;

export class CloudStorageError extends Error {
    code: 'NOT_CONFIGURED' | 'SLOTS_FULL' | 'PROJECT_TOO_LARGE' | 'TOO_MANY_IMAGES' | 'NOT_FOUND';

    constructor(code: CloudStorageError['code'], message: string) {
        super(message);
        this.name = 'CloudStorageError';
        this.code = code;
    }
}

export interface CloudProjectSummary {
    id: CloudSlotId;
    name: string;
    updatedAt: string;
    sheetCount: number;
    floorCount: number;
    imageCount: number;
    payloadBytes: number;
}

interface CloudImageManifestEntry {
    assetSlot: AssetSlotId;
    mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
    width: number;
    height: number;
    bytes: number;
    sha256: string;
}

interface CloudProjectDocument {
    name: string;
    schemaVersion: number;
    updatedAt: string;
    payloadEncoding: 'gzip-base64';
    payloadGzipB64: string;
    imageManifest?: Record<string, CloudImageManifestEntry>;
}

interface SerializedCloudPayload {
    version: number;
    sld: {
        sheets: LightCanvasSheet[];
    };
    layout: ProjectLayoutPayload;
}

export interface SaveCloudProjectInput {
    uid: string;
    slotId: CloudSlotId | null;
    projectName: string;
    sheets: CanvasSheet[];
    layout: ProjectLayoutPayload;
}

export interface SaveCloudProjectResult {
    slotId: CloudSlotId;
    summary: CloudProjectSummary;
    uploadedImages: number;
    skippedMissingImages: number;
}

export interface LoadCloudProjectResult {
    id: CloudSlotId;
    name: string;
    sheets: CanvasSheet[];
    layout: ProjectLayoutPayload;
    missingImages: number;
}

function requireFirestore() {
    if (!isFirebaseConfigured || !db) {
        throw new CloudStorageError(
            'NOT_CONFIGURED',
            'Cloud storage is not configured yet. Add VITE_FIREBASE_* keys to .env.local.'
        );
    }
    return db;
}

export function isValidCloudSlot(value: string | null | undefined): value is CloudSlotId {
    return typeof value === 'string' && (CLOUD_SLOTS as readonly string[]).includes(value);
}

export function getSlotLabel(slotId: string): string {
    const idx = (CLOUD_SLOTS as readonly string[]).indexOf(slotId);
    return idx >= 0 ? `Slot ${idx + 1}` : slotId;
}

function findNextAvailableSlot(projectIndex: Record<string, CloudProjectSummary> | undefined): CloudSlotId | null {
    for (const slot of CLOUD_SLOTS) {
        if (!projectIndex || !projectIndex[slot]) {
            return slot;
        }
    }
    return null;
}

function compressProjectPayload(payload: SerializedCloudPayload): { gzipB64: string; byteLength: number } {
    const jsonString = JSON.stringify(payload);
    const compressed = pako.gzip(jsonString);
    const gzipB64 = uint8ArrayToBase64(compressed);
    if (gzipB64.length > MAX_GZIP_B64_LENGTH) {
        throw new CloudStorageError(
            'PROJECT_TOO_LARGE',
            `Project data is too large for a single cloud slot (${Math.round(gzipB64.length / 1024)} KB compressed). Export it locally as a .sayanho file instead.`
        );
    }
    return { gzipB64, byteLength: compressed.byteLength };
}

function decompressProjectPayload(gzipB64: string): SerializedCloudPayload {
    const bytes = base64ToUint8Array(gzipB64);
    const jsonString = pako.ungzip(bytes, { to: 'string' });
    return JSON.parse(jsonString) as SerializedCloudPayload;
}

/**
 * Keeps basic user profile fields up to date on users/{uid} without modifying projectIndex.
 */
export async function syncUserProfile(user: User): Promise<void> {
    if (!isFirebaseConfigured || !db) return;
    const userRef = doc(db, 'users', user.uid);
    const email = user.email || '';
    const displayName = user.displayName?.trim() || (email.includes('@') ? email.split('@')[0] : 'Engineer');

    await setDoc(
        userRef,
        {
            email,
            displayName: displayName.slice(0, 80),
            photoURL: user.photoURL || null,
            lastLoginAt: new Date().toISOString(),
        },
        { merge: true }
    );
}

/**
 * Lists all saved cloud projects for a user in a single Firestore read.
 */
export async function listCloudProjects(uid: string): Promise<CloudProjectSummary[]> {
    const firestore = requireFirestore();
    const userSnap = await getDoc(doc(firestore, 'users', uid));
    if (!userSnap.exists()) return [];

    const data = userSnap.data() as { projectIndex?: Record<string, Partial<CloudProjectSummary>> };
    const index = data.projectIndex || {};

    const results: CloudProjectSummary[] = [];
    for (const slot of CLOUD_SLOTS) {
        const entry = index[slot];
        if (!entry || !entry.name) continue;
        results.push({
            id: slot,
            name: entry.name,
            updatedAt: entry.updatedAt || '',
            sheetCount: Number(entry.sheetCount ?? 0),
            floorCount: Number(entry.floorCount ?? 0),
            imageCount: Number(entry.imageCount ?? 0),
            payloadBytes: Number(entry.payloadBytes ?? 0),
        });
    }

    return results.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

/**
 * Saves SLD + Layout + compressed floor-plan images atomically to slot_1..slot_5.
 */
export async function saveCloudProject(input: SaveCloudProjectInput): Promise<SaveCloudProjectResult> {
    const firestore = requireFirestore();
    const trimmedName = input.projectName.trim().slice(0, 120);
    if (!trimmedName) {
        throw new Error('Project name cannot be empty.');
    }

    const userRef = doc(firestore, 'users', input.uid);
    const userSnap = await getDoc(userRef);
    const existingIndex = (userSnap.data()?.projectIndex || {}) as Record<string, CloudProjectSummary>;

    const targetSlot = input.slotId ?? findNextAvailableSlot(existingIndex);
    if (!targetSlot) {
        throw new CloudStorageError(
            'SLOTS_FULL',
            `All ${MAX_CLOUD_PROJECTS} cloud project slots are full. Overwrite an existing slot or download a .sayanho backup.`
        );
    }

    const projectRef = doc(firestore, 'users', input.uid, 'projects', targetSlot);
    const existingProjectSnap = await getDoc(projectRef);
    const existingManifest: Record<string, CloudImageManifestEntry> = existingProjectSnap.exists()
        ? ((existingProjectSnap.data() as CloudProjectDocument).imageManifest || {})
        : {};

    // Collect unique referenced background images from the project's floor plans.
    const referencedImageIds = Array.from(
        new Set(
            input.layout.floorPlans
                .map(fp => fp.backgroundImageId)
                .filter((id): id is string => Boolean(id))
        )
    );

    if (referencedImageIds.length > MAX_CLOUD_FLOOR_IMAGES) {
        throw new CloudStorageError(
            'TOO_MANY_IMAGES',
            `This project has ${referencedImageIds.length} floor plan images. Free cloud slots allow up to ${MAX_CLOUD_FLOOR_IMAGES} images per project — save locally as a .sayanho file instead.`
        );
    }

    const strippedSheets = stripSheetsForApi(input.sheets, true);
    const { gzipB64, byteLength } = compressProjectPayload({
        version: SCHEMA_VERSION,
        sld: { sheets: strippedSheets },
        layout: {
            floorPlans: input.layout.floorPlans.map(fp => ({ ...fp })),
            activeFloorPlanId: input.layout.activeFloorPlanId,
            stagingComponents: input.layout.stagingComponents,
            placedStagingComponentIds: input.layout.placedStagingComponentIds,
        },
    });

    // Reserve asset slots already used by retained images on this project slot.
    const nextManifest: Record<string, CloudImageManifestEntry> = {};
    const usedAssetSlots = new Set<AssetSlotId>();
    const pendingUploads: Array<{ assetSlot: AssetSlotId; data: Record<string, unknown> }> = [];
    const referencedSet = new Set(referencedImageIds);

    for (const imageId of referencedImageIds) {
        const existingEntry = existingManifest[imageId];
        if (existingEntry && (ASSET_SLOTS as readonly string[]).includes(existingEntry.assetSlot)) {
            usedAssetSlots.add(existingEntry.assetSlot);
        }
    }

    const allocateAssetSlot = (): AssetSlotId => {
        for (const candidate of ASSET_SLOTS) {
            if (!usedAssetSlots.has(candidate)) {
                usedAssetSlots.add(candidate);
                return candidate;
            }
        }
        throw new CloudStorageError(
            'TOO_MANY_IMAGES',
            `Free cloud slots allow up to ${MAX_CLOUD_FLOOR_IMAGES} floor plan images per project.`
        );
    };

    let skippedMissingImages = 0;

    for (const imageId of referencedImageIds) {
        const existingEntry = existingManifest[imageId];
        const record = await layoutImageStore.getImageRecord(imageId);

        if (!record) {
            // Preserve previously uploaded asset if browser cache was cleared.
            if (existingEntry) {
                nextManifest[imageId] = existingEntry;
            } else {
                skippedMissingImages++;
            }
            continue;
        }

        const cachedSha = typeof record.sha256 === 'string'
            ? record.sha256
            : await sha256Hex(await record.blob.arrayBuffer());

        // Skip re-uploading unchanged image blobs.
        if (existingEntry && existingEntry.sha256 === cachedSha) {
            nextManifest[imageId] = existingEntry;
            continue;
        }

        const compressed = await compressFloorPlanForCloud(record.blob);
        const assetSlot = existingEntry?.assetSlot ?? allocateAssetSlot();

        nextManifest[imageId] = {
            assetSlot,
            mimeType: compressed.mimeType,
            width: compressed.width,
            height: compressed.height,
            bytes: compressed.bytes,
            sha256: compressed.sha256,
        };

        pendingUploads.push({
            assetSlot,
            data: {
                mimeType: compressed.mimeType,
                width: compressed.width,
                height: compressed.height,
                bytes: compressed.bytes,
                sha256: compressed.sha256,
                base64Data: compressed.base64Data,
                updatedAt: new Date().toISOString(),
            },
        });
    }

    // Delete any orphaned asset docs removed from this slot.
    const assetSlotsToDelete: AssetSlotId[] = [];
    const retainedAssetSlots = new Set(Object.values(nextManifest).map(entry => entry.assetSlot));
    for (const [oldImageId, oldEntry] of Object.entries(existingManifest)) {
        if (!referencedSet.has(oldImageId) || !retainedAssetSlots.has(oldEntry.assetSlot)) {
            if (!retainedAssetSlots.has(oldEntry.assetSlot)) {
                assetSlotsToDelete.push(oldEntry.assetSlot);
            }
        }
    }

    const updatedAt = new Date().toISOString();
    const summary: CloudProjectSummary = {
        id: targetSlot,
        name: trimmedName,
        updatedAt,
        sheetCount: input.sheets.length,
        floorCount: input.layout.floorPlans.length,
        imageCount: Object.keys(nextManifest).length,
        payloadBytes: byteLength + Object.values(nextManifest).reduce((sum, m) => sum + m.bytes, 0),
    };

    const projectDoc: CloudProjectDocument = {
        name: trimmedName,
        schemaVersion: SCHEMA_VERSION,
        updatedAt,
        payloadEncoding: 'gzip-base64',
        payloadGzipB64: gzipB64,
        imageManifest: nextManifest,
    };

    const batch = writeBatch(firestore);
    batch.set(projectRef, projectDoc);

    for (const upload of pendingUploads) {
        const assetRef = doc(firestore, 'users', input.uid, 'projects', targetSlot, 'assets', upload.assetSlot);
        batch.set(assetRef, upload.data);
    }

    for (const assetSlot of assetSlotsToDelete) {
        const assetRef = doc(firestore, 'users', input.uid, 'projects', targetSlot, 'assets', assetSlot);
        batch.delete(assetRef);
    }

    batch.set(
        userRef,
        {
            projectIndex: {
                [targetSlot]: summary,
            },
        },
        { merge: true }
    );

    await batch.commit();

    return {
        slotId: targetSlot,
        summary,
        uploadedImages: pendingUploads.length,
        skippedMissingImages,
    };
}

/**
 * Loads a cloud project and hydrates floor-plan images into IndexedDB (skipping
 * downloads for images whose SHA-256 already matches the local IndexedDB cache).
 */
export async function loadCloudProject(uid: string, slotId: CloudSlotId): Promise<LoadCloudProjectResult> {
    const firestore = requireFirestore();
    const projectRef = doc(firestore, 'users', uid, 'projects', slotId);
    const snap = await getDoc(projectRef);
    if (!snap.exists()) {
        throw new CloudStorageError('NOT_FOUND', 'This cloud project no longer exists.');
    }

    const docData = snap.data() as CloudProjectDocument;
    if (docData.payloadEncoding !== 'gzip-base64' || !docData.payloadGzipB64) {
        throw new Error('Unsupported cloud project format.');
    }

    const payload = decompressProjectPayload(docData.payloadGzipB64);
    const reconstructedSheets = reconstructSheets(payload.sld?.sheets || []);
    const restoredSheets = await restoreSvgContent(reconstructedSheets);

    let missingImages = 0;
    const manifest = docData.imageManifest || {};
    for (const [imageId, entry] of Object.entries(manifest)) {
        try {
            const cached = await layoutImageStore.getImageRecord(imageId);
            if (cached && cached.sha256 === entry.sha256) {
                continue; // Already cached locally — 0 Firestore reads & 0 egress.
            }

            const assetSnap = await getDoc(
                doc(firestore, 'users', uid, 'projects', slotId, 'assets', entry.assetSlot)
            );
            if (!assetSnap.exists()) {
                missingImages++;
                continue;
            }

            const assetData = assetSnap.data() as { base64Data?: string; mimeType?: string };
            if (!assetData.base64Data) {
                missingImages++;
                continue;
            }

            const blob = base64ToBlob(assetData.base64Data, assetData.mimeType || entry.mimeType || 'image/webp');
            await layoutImageStore.saveImage(imageId, blob, { sha256: entry.sha256 });
        } catch (err) {
            console.warn(`[CloudProject] Failed to hydrate image ${imageId}:`, err);
            missingImages++;
        }
    }

    const layout: ProjectLayoutPayload = payload.layout || {
        floorPlans: [],
        activeFloorPlanId: null,
        stagingComponents: [],
        placedStagingComponentIds: [],
    };

    return {
        id: slotId,
        name: docData.name,
        sheets: restoredSheets,
        layout,
        missingImages,
    };
}

/**
 * Deletes a cloud project slot, all of its asset sub-documents, and its index entry atomically.
 */
export async function deleteCloudProject(uid: string, slotId: CloudSlotId): Promise<void> {
    const firestore = requireFirestore();
    const userRef = doc(firestore, 'users', uid);
    const projectRef = doc(firestore, 'users', uid, 'projects', slotId);
    const projectSnap = await getDoc(projectRef);

    const batch = writeBatch(firestore);
    if (projectSnap.exists()) {
        const docData = projectSnap.data() as CloudProjectDocument;
        const manifest = docData.imageManifest || {};
        for (const entry of Object.values(manifest)) {
            if (entry?.assetSlot) {
                batch.delete(doc(firestore, 'users', uid, 'projects', slotId, 'assets', entry.assetSlot));
            }
        }
        batch.delete(projectRef);
    }

    batch.set(
        userRef,
        {
            projectIndex: {
                [slotId]: deleteField(),
            },
        },
        { merge: true }
    );

    await batch.commit();
}
