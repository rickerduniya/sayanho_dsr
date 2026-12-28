import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import {
    CloudProjectSummary,
    CloudSlotId,
    MAX_CLOUD_PROJECTS,
    getSlotLabel,
} from '../services/CloudProjectService';

interface SaveProjectDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (projectName: string, targetSlotId: CloudSlotId | null) => void;
    onSaveLocal?: () => void;
    projects: CloudProjectSummary[];
    currentName: string;
    isSaving?: boolean;
}

export const SaveProjectDialog: React.FC<SaveProjectDialogProps> = ({
    isOpen,
    onClose,
    onSave,
    onSaveLocal,
    projects,
    currentName,
    isSaving = false,
}) => {
    const { colors, theme } = useTheme();
    const [projectName, setProjectName] = useState(currentName);
    const [replaceSlotId, setReplaceSlotId] = useState<CloudSlotId | null>(null);
    const [error, setError] = useState<string | null>(null);

    const isFull = projects.length >= MAX_CLOUD_PROJECTS;

    useEffect(() => {
        if (isOpen) {
            setProjectName(currentName);
            setError(null);
            // If all 5 slots are full, pre-select the oldest/first slot for convenience.
            if (projects.length >= MAX_CLOUD_PROJECTS && projects.length > 0) {
                setReplaceSlotId(projects[projects.length - 1].id);
            } else {
                setReplaceSlotId(null);
            }
        }
    }, [isOpen, currentName, projects]);

    const handleSave = () => {
        if (isSaving) return;
        const trimmedName = projectName.trim();

        if (!trimmedName) {
            setError('Project name cannot be empty.');
            return;
        }
        if (trimmedName.length > 120) {
            setError('Project name must be 120 characters or fewer.');
            return;
        }

        if (isFull && !replaceSlotId) {
            setError(`All ${MAX_CLOUD_PROJECTS} cloud slots are full. Choose a slot to replace or save locally.`);
            return;
        }

        // Prevent duplicate names except for the slot explicitly being replaced.
        const isDuplicate = projects.some(
            p => p.name.toLowerCase() === trimmedName.toLowerCase() && p.id !== replaceSlotId
        );
        if (isDuplicate) {
            setError('A saved project already uses this name. Pick a different name or replace that slot.');
            return;
        }

        onSave(trimmedName, replaceSlotId);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleSave();
        } else if (e.key === 'Escape') {
            onClose();
        }
    };

    if (!isOpen) return null;

    return createPortal(
        <div data-modal-open="true" className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
            <div
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                onClick={onClose}
            />

            <div
                className="relative rounded-lg shadow-2xl w-[440px] max-w-full animate-fade-in"
                style={{
                    backgroundColor: theme === 'dark' ? '#0d131f' : '#ffffff',
                    color: colors.text,
                    border: `1px solid ${colors.border}`
                }}
            >
                <div
                    className="flex items-center justify-between px-4 py-3 border-b"
                    style={{ borderColor: colors.border }}
                >
                    <div className="flex items-center gap-2">
                        <h2 className="text-lg font-semibold">Save to Cloud</h2>
                        <span
                            className="text-xs px-2 py-0.5 rounded-full font-medium"
                            style={{
                                backgroundColor: isFull ? 'rgba(239, 68, 68, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                                color: isFull ? '#ef4444' : '#6366f1',
                            }}
                        >
                            {projects.length} / {MAX_CLOUD_PROJECTS} slots
                        </span>
                    </div>
                    <button
                        onClick={onClose}
                        className="text-gray-500 hover:text-gray-700 text-xl font-bold"
                        aria-label="Close"
                    >
                        ×
                    </button>
                </div>

                <div className="p-4 space-y-4">
                    <div>
                        <label className="block text-sm font-medium mb-2">
                            Project Name
                        </label>
                        <input
                            type="text"
                            value={projectName}
                            maxLength={120}
                            onChange={(e) => {
                                setProjectName(e.target.value);
                                setError(null);
                            }}
                            onKeyDown={handleKeyDown}
                            placeholder="Enter project name..."
                            autoFocus
                            className="w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                            style={{
                                backgroundColor: colors.canvasBackground,
                                borderColor: error ? '#ef4444' : colors.border,
                                color: colors.text
                            }}
                        />
                    </div>

                    {projects.length > 0 && (
                        <div className="space-y-2">
                            <p className="text-xs opacity-75">
                                {isFull
                                    ? `All ${MAX_CLOUD_PROJECTS} cloud slots are used. Select a project to replace or export a local .sayanho backup.`
                                    : 'Save to an empty cloud slot, or pick an existing project to replace:'}
                            </p>
                            <div className="max-h-44 overflow-y-auto space-y-1.5">
                                {!isFull && (
                                    <button
                                        type="button"
                                        onClick={() => { setReplaceSlotId(null); setError(null); }}
                                        className="w-full text-left px-3 py-2 rounded-md border text-sm transition-colors"
                                        style={{
                                            borderColor: replaceSlotId === null ? '#6366f1' : colors.border,
                                            backgroundColor: replaceSlotId === null ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                                        }}
                                    >
                                        <span className="font-medium">New empty slot</span>
                                        <span className="text-xs opacity-60 ml-2">
                                            ({MAX_CLOUD_PROJECTS - projects.length} remaining)
                                        </span>
                                    </button>
                                )}
                                {projects.map((p) => {
                                    const selected = replaceSlotId === p.id;
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => {
                                                setReplaceSlotId(p.id);
                                                setError(null);
                                            }}
                                            className="w-full text-left px-3 py-2 rounded-md border text-sm transition-colors flex items-center justify-between gap-2"
                                            style={{
                                                borderColor: selected ? '#f59e0b' : colors.border,
                                                backgroundColor: selected ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                                            }}
                                        >
                                            <span className="truncate">
                                                <span className="text-xs opacity-60 mr-2">{getSlotLabel(p.id)}</span>
                                                <span className="font-medium">{p.name}</span>
                                            </span>
                                            <span className="text-[11px] opacity-60 shrink-0">
                                                {selected ? 'Will replace' : `${p.sheetCount}S · ${p.floorCount}F`}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {error && (
                        <p className="text-sm text-red-500">{error}</p>
                    )}
                </div>

                <div
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t"
                    style={{ borderColor: colors.border }}
                >
                    <div>
                        {onSaveLocal && (
                            <button
                                type="button"
                                onClick={onSaveLocal}
                                disabled={isSaving}
                                className="px-3 py-2 text-xs border rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                                style={{ borderColor: colors.border }}
                            >
                                Save .sayanho locally
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSaving}
                            className="px-4 py-2 border rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                            style={{ borderColor: colors.border }}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={isSaving}
                            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors font-medium disabled:opacity-60"
                        >
                            {isSaving ? 'Saving…' : replaceSlotId ? 'Replace Slot' : 'Save'}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
