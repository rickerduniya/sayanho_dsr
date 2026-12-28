/**
 * LocalProjectService — Save/Load entire Sayanho projects as .sayanho files
 *
 * Exports: SLD sheets + Layout floor plans + floor plan images (from IndexedDB)
 * Imports: Restores all state from a .sayanho file, including images back into IndexedDB
 *
 * File format is versioned JSON with base64-encoded images embedded.
 */

import { CanvasSheet } from '../types';
import { FloorPlan, LayoutComponent } from '../types/layout';
import { stripSheetsForApi, LightCanvasSheet } from './payloadUtils';
import { layoutImageStore } from './LayoutImageStore';
import { reconstructSheets, restoreSvgContent, sanitizeFilename } from './projectSerialization';

// ============================================================================
// File Format Types
// ============================================================================

const CURRENT_VERSION = 1;
const FORMAT_IDENTIFIER = 'sayanho-project';

export interface ProjectLayoutPayload {
    floorPlans: FloorPlan[];
    activeFloorPlanId: string | null;
    stagingComponents: LayoutComponent[];
    placedStagingComponentIds: string[];
}

interface SayanhoProjectFile {
    version: number;
    format: typeof FORMAT_IDENTIFIER;
    savedAt: string;
    projectName: string;
    sld: {
        sheets: LightCanvasSheet[];
    };
    layout: ProjectLayoutPayload;
    images: Record<string, string>; // id → data URL
}

export interface ImportResult {
    success: boolean;
    projectName: string;
    sheets: CanvasSheet[];
    layoutData?: ProjectLayoutPayload;
    error?: string;
}

// ============================================================================
// EXPORT — Save project to a local .sayanho file
// ============================================================================

export async function exportProjectToFile(
    sheets: CanvasSheet[],
    floorPlans: FloorPlan[],
    activeFloorPlanId: string | null,
    stagingComponents: LayoutComponent[],
    placedStagingComponentIds: string[],
    projectName: string
): Promise<void> {
    console.log('[LocalProject] Starting export...');

    const strippedSheets = stripSheetsForApi(sheets, true);
    const cleanedFloorPlans = floorPlans.map(fp => ({ ...fp }));

    const images: Record<string, string> = {};
    const imageIds = new Set<string>();
    for (const fp of floorPlans) {
        if (fp.backgroundImageId) {
            imageIds.add(fp.backgroundImageId);
        }
    }

    for (const imageId of imageIds) {
        try {
            const dataUrl = await layoutImageStore.getImageAsDataUrl(imageId);
            if (dataUrl) {
                images[imageId] = dataUrl;
                console.log(`[LocalProject] Embedded image: ${imageId}`);
            }
        } catch (err) {
            console.warn(`[LocalProject] Failed to read image ${imageId}:`, err);
        }
    }

    const projectFile: SayanhoProjectFile = {
        version: CURRENT_VERSION,
        format: FORMAT_IDENTIFIER,
        savedAt: new Date().toISOString(),
        projectName,
        sld: {
            sheets: strippedSheets,
        },
        layout: {
            floorPlans: cleanedFloorPlans,
            activeFloorPlanId,
            stagingComponents,
            placedStagingComponentIds,
        },
        images,
    };

    const jsonString = JSON.stringify(projectFile);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const sizeKB = (blob.size / 1024).toFixed(1);
    const suggestedName = `${sanitizeFilename(projectName)}.sayanho`;

    if ('showSaveFilePicker' in window) {
        try {
            const fileHandle = await (window as any).showSaveFilePicker({
                suggestedName,
                types: [
                    {
                        description: 'Sayanho Project File',
                        accept: { 'application/json': ['.sayanho'] },
                    },
                ],
            });
            const writable = await fileHandle.createWritable();
            await writable.write(blob);
            await writable.close();
            console.log(`[LocalProject] Saved "${projectName}" via File System Access API (${sizeKB} KB, ${Object.keys(images).length} images)`);
            return;
        } catch (err: any) {
            if (err.name === 'AbortError') {
                console.log('[LocalProject] Save cancelled by user.');
                throw new Error('CANCELLED');
            }
            console.warn('[LocalProject] File System Access API failed, falling back to download:', err);
        }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    console.log(`[LocalProject] Exported "${projectName}" via download (${sizeKB} KB, ${Object.keys(images).length} images)`);
}

// ============================================================================
// IMPORT — Load project from a local .sayanho file
// ============================================================================

export function importProjectFromFile(): Promise<ImportResult> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.sayanho';
        input.style.display = 'none';

        input.onchange = async (event) => {
            const file = (event.target as HTMLInputElement).files?.[0];
            if (!file) {
                resolve({ success: false, projectName: '', sheets: [], error: 'No file selected' });
                document.body.removeChild(input);
                return;
            }

            try {
                console.log(`[LocalProject] Importing file: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
                const text = await file.text();
                const projectFile = JSON.parse(text) as SayanhoProjectFile;

                if (projectFile.format !== FORMAT_IDENTIFIER) {
                    throw new Error(`Invalid file format. Expected "${FORMAT_IDENTIFIER}", got "${projectFile.format}"`);
                }
                if (!projectFile.version || projectFile.version > CURRENT_VERSION) {
                    throw new Error(`Unsupported file version: ${projectFile.version}. Max supported: ${CURRENT_VERSION}`);
                }
                if (!projectFile.sld?.sheets) {
                    throw new Error('File is missing SLD sheet data');
                }

                const reconstructedSheets = reconstructSheets(projectFile.sld.sheets);
                const restoredSheets = await restoreSvgContent(reconstructedSheets);

                if (projectFile.images) {
                    await restoreImages(projectFile.images);
                }

                resolve({
                    success: true,
                    projectName: projectFile.projectName || file.name.replace('.sayanho', ''),
                    sheets: restoredSheets,
                    layoutData: projectFile.layout,
                });
            } catch (err: any) {
                console.error('[LocalProject] Import failed:', err);
                resolve({
                    success: false,
                    projectName: '',
                    sheets: [],
                    error: err.message || 'Failed to parse project file',
                });
            } finally {
                document.body.removeChild(input);
            }
        };

        input.oncancel = () => {
            resolve({ success: false, projectName: '', sheets: [], error: 'Cancelled' });
            document.body.removeChild(input);
        };

        document.body.appendChild(input);
        input.click();
    });
}

async function restoreImages(images: Record<string, string>): Promise<void> {
    for (const [id, dataUrl] of Object.entries(images)) {
        try {
            const response = await fetch(dataUrl);
            const blob = await response.blob();
            await layoutImageStore.saveImage(id, blob);
            console.log(`[LocalProject] Restored image to IndexedDB: ${id}`);
        } catch (err) {
            console.warn(`[LocalProject] Failed to restore image ${id}:`, err);
        }
    }
}
