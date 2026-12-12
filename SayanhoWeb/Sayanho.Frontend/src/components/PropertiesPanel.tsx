import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/useStore';
import { shallow } from 'zustand/shallow';
import { CanvasItem, Connector } from '../types';
import { X, Plus, Save, ChevronDown } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { updateItemVisuals } from '../utils/SvgUpdater';
import { fetchProperties } from '../utils/api';
import { calculateGeometry } from '../utils/GeometryCalculator';
import { sortOptionStringsAsc } from '../utils/sortUtils';

import { LOAD_ITEM_DEFAULTS, DefaultRulesEngine } from '../utils/DefaultRulesEngine';
import { PanelDesignerDialog } from './PanelDesignerDialog.tsx';
import { findIncompatibleConnectorsForItem } from '../utils/PhaseCompatibility';

// Property Options Constants
const OPTIONS = {
    INCOMING_DEVICE: ["ACB", "SFU", "MCCB"],
    OUTGOING_DEVICE: ["SFU", "MCCB"],
    METERING_TYPE: ["Analog", "Digital"],
    METER_MAKE: ["L&T", "ABB", "AE"],
    METER_PROTECTION: ["Fuse", "MCB"],
    BUSBAR_POSITION: ["Vertical", "Horizontal"],
    SOURCE_TYPE: ["1-phase", "3-phase"],
    SOURCE_VOLTAGE: ["230 V", "415 V", "440 V"],
    // India uses 50 Hz exclusively — 60 Hz is deliberately not offered, so
    // neither a human nor the agent can select it. Single option auto-selects.
    SOURCE_FREQUENCY: ["50 Hz"],
    RATINGS: ["32A", "63A", "100A", "125A", "160A", "200A", "250A", "400A", "630A", "800A", "1000A", "1250A", "1600A", "2000A", "2500A", "3200A", "4000A"],
    TYPE: ["Lighting", "Appliance", "Other"],
    SWITCH_VOLTAGE: ["230V DP", "415V TPN", "415V FP"],
    FINISHING_METHOD: ["Crimping", "Soldering"]

};

// Pricing, schedule reference, and internal sync metadata columns are displayed
// read-only rather than treated as cascading editable dropdown attributes.
const NON_SELECTABLE_PROPERTY_KEYS = new Set([
    "Item",
    "Rate",
    "Rate_Excl_Tax",
    "Rate_Incl_Tax",
    "Tax Basis",
    "Unit",
    "Description",
    "GS",
    "Source",
    "_layoutComponentId"
]);

const CATALOG_METADATA_KEYS = [
    "Rate",
    "Rate_Excl_Tax",
    "Rate_Incl_Tax",
    "Tax Basis",
    "Unit",
    "Description",
    "GS",
    "Source"
] as const;

const getSelectablePropertyKeys = (sampleRow?: Record<string, string>): string[] => {
    if (!sampleRow) return [];
    return Object.keys(sampleRow).filter(k => !NON_SELECTABLE_PROPERTY_KEYS.has(k));
};

// Reusable Dropdown Component with Auto-Select Logic
const DropdownField = ({ label, value, options, onChange, editMode, colors, placeholder = "Select..." }: any) => {
    const cleanOptions = useMemo<string[]>(
        () =>
            Array.from(
                new Set<string>(
                    ((options || []) as unknown[]).filter(
                        (opt: unknown): opt is string =>
                            typeof opt === "string" && opt.trim() !== "" && opt !== placeholder
                    )
                )
            ),
        [options, placeholder]
    );

    useEffect(() => {
        if (editMode && cleanOptions.length === 1 && value !== cleanOptions[0]) {
            onChange(cleanOptions[0]);
        }
    }, [editMode, cleanOptions, value, onChange]);

    return (
        <div className="mb-2">
            {label && <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>{label}</label>}
            {editMode ? (
                <div className="relative">
                    <select
                        value={value || ""}
                        onChange={(e) => onChange(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs rounded-lg appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                        style={{ color: colors.text }}
                    >
                        <option value="" className="bg-white dark:bg-slate-800">{placeholder}</option>
                        {cleanOptions.map((opt: string, idx: number) => (
                            <option key={`${opt}__${idx}`} value={opt} className="bg-white dark:bg-slate-800">{opt}</option>
                        ))}
                    </select>
                    <div className="absolute right-2 top-1/2 transform -translate-y-1/2 pointer-events-none">
                        <ChevronDown size={12} style={{ color: colors.text }} />
                    </div>
                </div>
            ) : (
                <div
                    className="text-xs font-medium px-2 py-1.5 rounded-lg border bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                    style={{ color: colors.text }}
                >
                    {value || "—"}
                </div>
            )}
        </div>
    );
};

export const PropertiesPanel: React.FC = React.memo(() => {
    const { sheets, activeSheetId, selectedItemIds, selectedConnectorIndices, updateSheet, updateConnector, editMode, setEditMode, isPropertiesPanelOpen } = useStore(
        state => ({
            sheets: state.sheets,
            activeSheetId: state.activeSheetId,
            selectedItemIds: state.selectedItemIds,
            selectedConnectorIndices: state.selectedConnectorIndices,
            updateSheet: state.updateSheet,
            updateConnector: state.updateConnector,
            editMode: state.editMode,
            setEditMode: state.setEditMode,
            isPropertiesPanelOpen: state.isPropertiesPanelOpen
        }),
        shallow
    );
    const currentSheet = sheets.find(s => s.sheetId === activeSheetId);
    const { colors } = useTheme();
    const [editedProperties, setEditedProperties] = useState<Record<string, string>>({});
    const [editedAccessories, setEditedAccessories] = useState<Record<string, string>>({});
    const [editedIncomer, setEditedIncomer] = useState<Record<string, string>>({});
    const [editedOutgoing, setEditedOutgoing] = useState<Record<string, string>[]>([]);
    const [editedLaying, setEditedLaying] = useState<Record<string, string>>({});
    const [editedAltComp1, setEditedAltComp1] = useState<string>("");
    const [editedAltComp2, setEditedAltComp2] = useState<string>("");
    const [dynamicSelectionError, setDynamicSelectionError] = useState<string | null>(null);

    // Dynamic Property State
    const [availableProperties, setAvailableProperties] = useState<Record<string, string>[]>([]);
    const [dbIncomerOptions, setDbIncomerOptions] = useState<string[]>([]);
    const [dbIncomerFullProperties, setDbIncomerFullProperties] = useState<Record<string, string>[]>([]);
    const [dbOutgoingOptions, setDbOutgoingOptions] = useState<string[]>([]);
    const [dbOutgoingFullProperties, setDbOutgoingFullProperties] = useState<Record<string, string>[]>([]);
    const [layingOptions, setLayingOptions] = useState<Record<string, string>[]>([]);

    // Helper to select default rating >= threshold
    const selectDefaultRating = (options: string[], threshold: number): string => {
        if (!options || options.length === 0 || threshold <= 0) return "";

        // Options are like "6 A", "10 A", etc.
        // We want the first option where value >= threshold
        // Assuming options are already sorted ascendingly by value

        for (const opt of options) {
            const val = parseFloat(opt.replace(" A", ""));
            if (val >= threshold) {
                return opt;
            }
        }

        // If no option meets the threshold (e.g. all are smaller), return the largest (last)
        // OR return the first available?
        // Logic: ">= threshold". If none exist >= threshold, fallback to first/default behavior
        return options[0];
    };

    const parseWayCount = (itemName: string, wayText: string): number => {
        const txt = (wayText || '').toString();
        if (!txt) return 0;

        if (itemName === "SPN DB") {
            const match = txt.match(/2\s*\+\s*(\d+)/);
            return match ? (parseInt(match[1], 10) || 0) : 0;
        }

        const match = txt.match(/(\d+)/);
        return match ? (parseInt(match[1], 10) || 0) : 0;
    };

    const resizeDbOutgoing = (
        itemName: string,
        prev: Record<string, string>[],
        oldWayCount: number,
        newWayCount: number,
        defaultRating: string,
        fullProperties: Record<string, string>[]
    ): Record<string, string>[] => {
        if (newWayCount <= 0) return [];

        // Determine preferred company from existing items
        const companyCounts: Record<string, number> = {};
        let preferredCompany = "";

        prev.forEach(item => {
            if (item && item["Company"]) {
                companyCounts[item["Company"]] = (companyCounts[item["Company"]] || 0) + 1;
            }
        });

        // Find the most frequent company
        let maxCount = 0;
        for (const [comp, count] of Object.entries(companyCounts)) {
            if (count > maxCount) {
                maxCount = count;
                preferredCompany = comp;
            }
        }

        // Find default props, prioritizing the preferred company
        let defaultProps = fullProperties.find(p => p["Current Rating"] === defaultRating && p["Company"] === preferredCompany);

        // Fallback if no match with preferred company
        if (!defaultProps) {
            defaultProps = fullProperties.find(p => p["Current Rating"] === defaultRating) || { "Current Rating": defaultRating };
        }

        if (itemName === "HTPN") {
            let effectiveOldWayCount = oldWayCount;
            if (effectiveOldWayCount <= 0 && prev.length > 0) {
                effectiveOldWayCount = Math.floor(prev.length / 3);
            }

            const next: Record<string, string>[] = [];
            for (let phaseIndex = 0; phaseIndex < 3; phaseIndex++) {
                for (let i = 0; i < newWayCount; i++) {
                    if (effectiveOldWayCount > 0 && i < effectiveOldWayCount) {
                        const oldIndex = (phaseIndex * effectiveOldWayCount) + i;
                        const existing = prev[oldIndex];
                        next.push(existing ? { ...existing } : { ...defaultProps });
                    } else {
                        next.push({ ...defaultProps });
                    }
                }
            }
            return next;
        }

        const totalSlots = newWayCount;
        const base = prev.slice(0, totalSlots).map(v => ({ ...v }));
        if (base.length < totalSlots) {
            const missing = totalSlots - base.length;
            for (let i = 0; i < missing; i++) {
                base.push({ ...defaultProps });
            }
        }
        return base;
    };
    const [isLoadingProperties, setIsLoadingProperties] = useState(false);
    const [panelDevices, setPanelDevices] = useState<{ mccb: Record<string, string>[], acb: Record<string, string>[], sfu: Record<string, string>[], mcb: Record<string, string>[], changeOver?: Record<string, string>[] }>({ mccb: [], acb: [], sfu: [], mcb: [] });

    // State for 2-page wizard
    const [currentPage, setCurrentPage] = useState(1);

    // Reset page when item changes
    useEffect(() => {
        setCurrentPage(1);
    }, [selectedItemIds, selectedConnectorIndices]);

    // Only show properties if exactly one item is selected
    const selectedItemId = selectedItemIds.length === 1 ? selectedItemIds[0] : null;
    const selectedItem = selectedItemId ? currentSheet?.canvasItems.find(item => item.uniqueID === selectedItemId) : null;
    // Only show connector properties if exactly one connector is selected
    const selectedConnectorIndex = selectedConnectorIndices.length === 1 ? selectedConnectorIndices[0] : null;
    const selectedConnector = selectedConnectorIndex !== null && currentSheet ? currentSheet.storedConnectors[selectedConnectorIndex] : null;
    const isConnectorVirtual = !!(selectedConnector && (selectedConnector.isVirtual || (selectedConnector.properties && (selectedConnector.properties as any)["IsVirtual"] === 'True')));

    // Effect 1: Fetch dynamic properties from API (only when item/connector TYPE changes)
    useEffect(() => {
        // Force read-only mode if virtual connector is selected
        if (selectedConnector && isConnectorVirtual && editMode) {
            setEditMode(false);
        }
        const loadDynamicProperties = async () => {
            if (!selectedItem) return;

            setIsLoadingProperties(true);
            setDynamicSelectionError(null);
            try {
                // 1. Load main properties for the item
                const data = await fetchProperties(selectedItem.name);
                setAvailableProperties(data.properties);

                // 2. Load DB specific options
                if (selectedItem.name === "VTPN") {
                    const incomerData = await fetchProperties("MCCB");
                    const outgoingData = await fetchProperties("MCB");

                    const tpOutgoing = outgoingData.properties.filter(p => p["Pole"] === "TP");
                    const tpOutgoingOptions = sortOptionStringsAsc(
                        Array.from(new Set(tpOutgoing.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    const mccbIncomer = sortOptionStringsAsc(
                        Array.from(new Set(incomerData.properties.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    setDbIncomerOptions(mccbIncomer);
                    setDbIncomerFullProperties(incomerData.properties);
                    setDbOutgoingOptions(tpOutgoingOptions);
                    setDbOutgoingFullProperties(tpOutgoing);
                } else if (selectedItem.name === "SPN DB") {
                    // CPWD DSR 2025 / IS 732:2019: SPN DB defaults to 2P RCCB incomer (fallback DP MCB)
                    const [rccbData, mcbData] = await Promise.all([
                        fetchProperties("RCCB"),
                        fetchProperties("MCB")
                    ]);

                    const twoPoleRccbs = rccbData.properties.filter(p => p["Pole"] === "2P");
                    const dpMcbs = mcbData.properties.filter(p => p["Pole"] === "DP");
                    const incomerRows = twoPoleRccbs.length > 0 ? [...twoPoleRccbs, ...dpMcbs] : dpMcbs;

                    const dpIncomer = sortOptionStringsAsc(
                        Array.from(new Set(incomerRows.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    const spOutgoing = mcbData.properties.filter(p => p["Pole"] === "SP");
                    const spOutgoingOptions = sortOptionStringsAsc(
                        Array.from(new Set(spOutgoing.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    setDbIncomerOptions(dpIncomer);
                    setDbIncomerFullProperties(incomerRows);
                    setDbOutgoingOptions(spOutgoingOptions);
                    setDbOutgoingFullProperties(spOutgoing);
                } else if (selectedItem.name === "HTPN") {
                    // CPWD DSR 2025 / IS 732:2019: HTPN defaults to 4P RCCB incomer (or FP MCB)
                    const [rccbData, mcbData] = await Promise.all([
                        fetchProperties("RCCB"),
                        fetchProperties("MCB")
                    ]);

                    const fourPoleRccbs = rccbData.properties.filter(p => p["Pole"] === "4P");
                    const fpMcbs = mcbData.properties.filter(p => p["Pole"] === "FP");
                    const incomerRows = fourPoleRccbs.length > 0 ? [...fourPoleRccbs, ...fpMcbs] : fpMcbs;

                    const fpIncomer = sortOptionStringsAsc(
                        Array.from(new Set(incomerRows.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    const spOutgoing = mcbData.properties.filter(p => p["Pole"] === "SP");
                    const spOutgoingOptions = sortOptionStringsAsc(
                        Array.from(new Set(spOutgoing.map(p => p["Current Rating"]).filter(Boolean)))
                    );

                    setDbIncomerOptions(fpIncomer);
                    setDbIncomerFullProperties(incomerRows);
                    setDbOutgoingOptions(spOutgoingOptions);
                    setDbOutgoingFullProperties(spOutgoing);

                } else if (selectedItem.name === "LT Cubical Panel") {
                    // Fetch all device types for Panel Configuration
                    const mccbData = await fetchProperties("MCCB");
                    const acbData = await fetchProperties("ACB");
                    const sfuData = await fetchProperties("Main Switch Open"); // Represents SFU
                    const mcbData = await fetchProperties("MCB");
                    const changeOverData = await fetchProperties("Change Over Switch Open");

                    setPanelDevices({
                        mccb: mccbData.properties,
                        acb: acbData.properties,
                        sfu: sfuData.properties,
                        mcb: mcbData.properties,
                        changeOver: changeOverData.properties
                    });
                    setDbIncomerFullProperties([]);
                } else {
                    setDbIncomerOptions([]);
                    setDbIncomerFullProperties([]);
                    setDbOutgoingOptions([]);
                    setDbOutgoingFullProperties([]);
                }

            } catch (error) {
                console.error("Failed to load dynamic properties", error);
            } finally {
                setIsLoadingProperties(false);
            }
        };

        const loadConnectorProperties = async () => {
            if (!selectedConnector) return;

            setIsLoadingProperties(true);
            setDynamicSelectionError(null);
            try {
                const materialName = selectedConnector.materialType === "Wiring"
                    ? "Wiring"
                    : selectedConnector.materialType === "Earthing"
                        ? "Earthing"
                        : "Cable";
                const data = await fetchProperties(materialName);
                if (selectedConnector.materialType === "Earthing") {
                    const conductorRows = (data.properties || []).filter(row => {
                        const unit = (row["Unit"] || "").trim().toLowerCase();
                        const rowType = (row["Type"] || row["Item"] || "").toLowerCase();
                        return unit === "meter" && !rowType.includes("busbar");
                    });
                    setAvailableProperties(conductorRows.length > 0 ? conductorRows : data.properties);
                } else {
                    setAvailableProperties(data.properties);
                }

                if (selectedConnector.materialType === "Cable") {
                    const layingData = await fetchProperties("Laying");
                    setLayingOptions(layingData.properties);
                } else {
                    setLayingOptions([]);
                }

            } catch (error) {
                console.error("Failed to load connector properties", error);
            } finally {
                setIsLoadingProperties(false);
            }
        };

        if (selectedItem) {
            loadDynamicProperties();
        } else if (selectedConnector) {
            loadConnectorProperties();
        } else {
            // Clear all when nothing is selected
            setAvailableProperties([]);
            setDbIncomerOptions([]);
            setDbIncomerFullProperties([]);
            setDbOutgoingOptions([]);
            setDbOutgoingFullProperties([]);
            setLayingOptions([]);
            setDynamicSelectionError(null);
        }
    }, [selectedItem?.name, selectedConnector?.materialType]); // Only re-fetch when TYPE changes

    // Effect 2: Sync form state with store data (when selection or properties change)
    useEffect(() => {
        setDynamicSelectionError(null);
        if (selectedItem) {
            if (selectedItem.properties && selectedItem.properties[0]) {
                // Busbar Chamber Default
                if (selectedItem.name === "Busbar Chamber" && !selectedItem.properties[0]?.["Length"]) {
                    setEditedProperties({ ...selectedItem.properties[0], "Length": "1" });
                } else {
                    setEditedProperties({ ...selectedItem.properties[0] });
                }
            } else {
                // Check if it's a load item with defaults
                if (LOAD_ITEM_DEFAULTS[selectedItem.name]) {
                    setEditedProperties({ ...LOAD_ITEM_DEFAULTS[selectedItem.name] });
                } else if (selectedItem.name === "Source") {
                    setEditedProperties({
                        "Type": "1-phase",
                        "Voltage": "230 V",
                        "Frequency": "50 Hz"
                    });
                } else if (selectedItem.name === "Busbar Chamber") {
                    setEditedProperties({ "Length": "1" });
                } else {
                    setEditedProperties({});
                }
            }

            if (selectedItem.accessories && selectedItem.accessories[0]) {
                setEditedAccessories({ ...selectedItem.accessories[0] });
            } else {
                setEditedAccessories({});
            }

            if (selectedItem.incomer) {
                setEditedIncomer({ ...selectedItem.incomer });
            } else {
                setEditedIncomer({});
            }

            if (selectedItem.outgoing && selectedItem.outgoing.length > 0) {
                setEditedOutgoing([...selectedItem.outgoing]);
            } else if (selectedItem.name === "SPN DB" || selectedItem.name === "VTPN" || selectedItem.name === "HTPN") {
                // Initialize with logical defaults if empty
                // We depend on dbOutgoingOptions being populated. 
                // Since data fetching is async in Effect 1, and this is Effect 2, we might not have options yet.
                // However, Effect 2 runs when selectedItem changes. Effect 1 also runs then.
                // We need to wait for dbOutgoingOptions to be populated.
                // Actually, let's just use the threshold logic if options are available. 
                // If not available yet, we might need another effect or dependency.
                // Simpler approach: Re-run this logic when dbOutgoingOptions changes IF outgoing is empty.

                const threshold = DefaultRulesEngine.getDefaultOutgoingThreshold(selectedItem.name);
                const defaultRating = selectDefaultRating(dbOutgoingOptions, threshold);

                if (defaultRating) {
                    // Calculate expected slots based on Way property
                    const wayStr = selectedItem.properties?.[0]?.["Way"] || DefaultRulesEngine.getDefaultWay(selectedItem.name) || "0";
                    const waysCount = parseWayCount(selectedItem.name, wayStr);
                    setEditedOutgoing(resizeDbOutgoing(selectedItem.name, [], 0, waysCount, defaultRating, dbOutgoingFullProperties));
                } else {
                    setEditedOutgoing([]);
                }
            }

            setEditedAltComp1(selectedItem.alternativeCompany1 || "");
            setEditedAltComp2(selectedItem.alternativeCompany2 || "");

        } else if (selectedConnector) {
            // Connector Logic
            setEditedProperties(selectedConnector.properties || {});
            setEditedProperties(selectedConnector.properties || {});

            // Auto-set accessories defaults for Cable if not present
            const acc = selectedConnector.accessories && selectedConnector.accessories[0] ? { ...selectedConnector.accessories[0] } : {};
            if (selectedConnector.materialType === "Cable") {
                if (!Object.prototype.hasOwnProperty.call(acc, "glands_required")) {
                    acc["glands_required"] = "true";
                    acc["number_of_glands"] = "2";
                }
                if (!Object.prototype.hasOwnProperty.call(acc, "finishing_required")) {
                    acc["finishing_required"] = "true";
                    acc["number_of_finishing"] = "2";
                    acc["finishing_method"] = "Crimping";
                }
            }
            setEditedAccessories(acc);
            setEditedLaying(selectedConnector.laying || {});
            setEditedIncomer({});
            setEditedOutgoing([]);

            setEditedAltComp1(selectedConnector.alternativeCompany1 || "");
            setEditedAltComp2(selectedConnector.alternativeCompany2 || "");

        } else {
            setEditedProperties({});
            setEditedAccessories({});
            setEditedIncomer({});
            setEditedOutgoing([]);
            setEditedLaying({});
            setEditedAltComp1("");
            setEditedAltComp2("");
            setDynamicSelectionError(null);
        }
    }, [
        selectedItemId,
        selectedConnectorIndex,
        selectedItem?.properties,
        selectedItem?.accessories,
        selectedItem?.incomer,
        selectedItem?.outgoing,
        selectedItem?.alternativeCompany1,
        selectedItem?.alternativeCompany2,
        selectedConnector?.properties,
        selectedConnector?.accessories,
        selectedConnector?.laying,
        selectedConnector?.alternativeCompany1,
        selectedConnector?.alternativeCompany2,
        selectedConnector?.alternativeCompany2,
        dbOutgoingOptions, // Important dependency for default rating logic
        dbOutgoingFullProperties
    ]); // React to selection changes and property updates, but NOT position changes


    // Helper to filter options based on preceding selections
    const getFilteredOptions = (key: string, currentValues: Record<string, string>) => {
        if (availableProperties.length === 0) return [];
        const allKeys = getSelectablePropertyKeys(availableProperties[0]);

        const keyIndex = allKeys.indexOf(key);
        if (keyIndex === -1) return []; // Should not happen for dropdown keys

        // Filter rows based on all preceding keys
        const precedingKeys = allKeys.slice(0, keyIndex);
        const filteredRows = availableProperties.filter(row => {
            return precedingKeys.every(prevKey => {
                const selectedValue = currentValues[prevKey];
                return !selectedValue || row[prevKey] === selectedValue;
            });
        });

        const options = Array.from(new Set(filteredRows.map(r => r[key]).filter(Boolean)));
        return sortOptionStringsAsc(options);
    };

    const handlePropertyChange = (key: string, value: string) => {
        const newProperties = { ...editedProperties, [key]: value };

        // Auto-clear downstream properties if they become invalid
        if (availableProperties.length > 0) {
            const allKeys = getSelectablePropertyKeys(availableProperties[0]);
            const keyIndex = allKeys.indexOf(key);

            // If the changed key is part of the cascading sequence
            if (keyIndex !== -1 && keyIndex < allKeys.length - 1) {
                const subsequentKeys = allKeys.slice(keyIndex + 1);

                subsequentKeys.forEach(subKey => {
                    const currentVal = newProperties[subKey];
                    if (currentVal) {
                        // Check if this value is still valid given the new upstream selection
                        const validOptions = getFilteredOptions(subKey, newProperties);
                        if (!validOptions.includes(currentVal)) {
                            newProperties[subKey] = ""; // Clear invalid selection
                        }
                    }
                });
            }
        }

        // Auto-uncheck End Box for Main Switch if Type changes to non-TPN SFU
        if (selectedItem?.name === "Main Switch" && key === "Type" && value !== "TPN SFU") {
            setEditedAccessories(prev => ({ ...prev, endbox_required: "false" }));
        }

        // Handle "Way" changes for DBs to auto-populate outgoing slots
        if (key === "Way" && selectedItem && (selectedItem.name === "SPN DB" || selectedItem.name === "VTPN" || selectedItem.name === "HTPN")) {
            const oldWaysCount = parseWayCount(selectedItem.name, editedProperties["Way"] || "");
            const newWaysCount = parseWayCount(selectedItem.name, value);
            const threshold = DefaultRulesEngine.getDefaultOutgoingThreshold(selectedItem.name);
            const defaultRating = selectDefaultRating(dbOutgoingOptions, threshold);

            setEditedOutgoing(prev => resizeDbOutgoing(selectedItem.name, prev, oldWaysCount, newWaysCount, defaultRating, dbOutgoingFullProperties));
        }

        if (availableProperties.length > 0) {
            const dynamicKeys = getSelectablePropertyKeys(availableProperties[0]);
            const candidates = availableProperties.filter(row =>
                dynamicKeys.every(k => {
                    const v = (newProperties[k] || "").trim();
                    return !v || row[k] === v;
                })
            );

            const isCompleteSelection = dynamicKeys.every(k => (newProperties[k] || "").trim() !== "");

            if (candidates.length === 0) {
                setDynamicSelectionError('Invalid combo box selection. Please select the combo box properly.');
            } else if (isCompleteSelection && candidates.length !== 1) {
                setDynamicSelectionError('Multiple matches found for this selection. Please select the combo box properly.');
            } else {
                setDynamicSelectionError(null);
            }

            if (candidates.length === 1) {
                const match = candidates[0];
                const merged: Record<string, string> = { ...newProperties };

                dynamicKeys.forEach(k => {
                    if (!merged[k] || merged[k].trim() === "") {
                        const v = (match[k] || "").toString();
                        if (v) merged[k] = v;
                    }
                });

                for (const metaKey of CATALOG_METADATA_KEYS) {
                    if (Object.prototype.hasOwnProperty.call(match, metaKey)) {
                        merged[metaKey] = (match[metaKey] || "").toString();
                    }
                }

                setEditedProperties(merged);
                return;
            }
        }

        setEditedProperties(newProperties);
    };

    const handleAccessoryChange = (key: string, value: string) => {
        const newAcc = { ...editedAccessories, [key]: value };

        // Auto-set count to 2 if checked and count is missing
        if (key === "finishing_required" && value === "true" && !newAcc["number_of_finishing"]) {
            newAcc["number_of_finishing"] = "2";
        }
        // Auto-set default method if checked and method is missing
        if (key === "finishing_required" && value === "true" && !newAcc["finishing_method"]) {
            newAcc["finishing_method"] = "Crimping";
        }

        // Auto-set endbox count
        if (key === "endbox_required" && value === "true" && !newAcc["number_of_endbox"]) {
            newAcc["number_of_endbox"] = "2";
        }

        // Auto-set gland count
        if (key === "glands_required" && value === "true" && !newAcc["number_of_glands"]) {
            newAcc["number_of_glands"] = "2";
        }

        // Auto-set onboard count
        if (key === "orboard_required" && value === "true" && !newAcc["number_of_onboard"]) {
            newAcc["number_of_onboard"] = "1";
        }

        setEditedAccessories(newAcc);
    };

    const handleIncomerChange = (key: string, value: string) => {
        setEditedIncomer(prev => {
            if (key === "Current Rating" && dbIncomerFullProperties.length > 0) {
                const match = dbIncomerFullProperties.find(p => p["Current Rating"] === value);
                if (match) {
                    return {
                        ...match,
                        ...(prev["SelectedSensitivity"] ? { SelectedSensitivity: prev["SelectedSensitivity"] } : {})
                    };
                }
            }
            return { ...prev, [key]: value };
        });
    };

    const handleOutgoingChange = (index: number, key: string, value: string) => {
        const newOutgoing = [...editedOutgoing];
        if (!newOutgoing[index]) {
            newOutgoing[index] = {};
        }
        newOutgoing[index][key] = value;
        // If rating changes, update other properties
        if (key === "Current Rating" && dbOutgoingFullProperties.length > 0) {
            const match = dbOutgoingFullProperties.find(p => p["Current Rating"] === value);
            if (match) {
                newOutgoing[index] = { ...match };
            }
        }
        setEditedOutgoing(newOutgoing);
    };

    const handleAddProperty = () => {
        const key = prompt('Enter property name:');
        if (key && key.trim()) {
            setEditedProperties(prev => ({ ...prev, [key.trim()]: '' }));
        }
    };

    const handleRemoveProperty = (key: string) => {
        const newProps = { ...editedProperties };
        delete newProps[key];
        setEditedProperties(newProps);
    };

    const handleAlternativeCompanyChange = (key: 'alternativeCompany1' | 'alternativeCompany2', value: string) => {
        if (key === 'alternativeCompany1') {
            setEditedAltComp1(value);
        } else {
            setEditedAltComp2(value);
        }
    };

    const handleSave = () => {
        if (selectedItem && currentSheet && updateSheet) {
            if (selectedItem.name === "Busbar Chamber") {
                const lengthStr = (editedProperties["Length"] || "1").toString();
                const length = parseFloat(lengthStr);
                const validLength = isNaN(length) ? 1 : length;
                const nextCount = Math.max(1, Math.floor(validLength * 6));

                const connected = currentSheet.storedConnectors.filter(c =>
                    c.sourceItem.uniqueID === selectedItem.uniqueID || c.targetItem.uniqueID === selectedItem.uniqueID
                );

                const getIndex = (key: string): number | null => {
                    if (!key) return null;
                    if (!key.toLowerCase().startsWith('out')) return null;
                    const idxPart = key.substring(3).split('_')[0];
                    const idx = parseInt(idxPart, 10);
                    return Number.isFinite(idx) ? idx : null;
                };

                const invalid = connected.some(c => {
                    const key = c.sourceItem.uniqueID === selectedItem.uniqueID ? c.sourcePointKey : c.targetPointKey;
                    const idx = getIndex(key);
                    return idx !== null && idx > nextCount;
                });

                if (invalid) {
                    alert(`Cannot save. This Length would remove some existing Busbar outgoing connection points (out${nextCount + 1}+). Please delete those connectors or increase the Length.`);
                    return;
                }
            }
            let savedProperties: Record<string, string> = { ...editedProperties };
            if (availableProperties.length > 0) {
                const dynamicKeys = getSelectablePropertyKeys(availableProperties[0]);
                const candidates = availableProperties.filter(row =>
                    dynamicKeys.every(k => (editedProperties[k] || "").trim() !== "" && row[k] === (editedProperties[k] || "").trim())
                );
                if (candidates.length !== 1) {
                    alert('Please select the combo box properly.');
                    return;
                }
                const match = candidates[0];
                for (const metaKey of CATALOG_METADATA_KEYS) {
                    if (Object.prototype.hasOwnProperty.call(match, metaKey)) {
                        savedProperties[metaKey] = (match[metaKey] || "").toString();
                    }
                }
            }
            // Phase compatibility pre-check: build the prospective item first
            // (including geometry) and block the save if it would invalidate
            // existing wiring (single-phase vs 3-phase mismatch).
            if (selectedItem) {
                let preview: CanvasItem = {
                    ...selectedItem,
                    properties: [savedProperties],
                    accessories: [editedAccessories],
                    incomer: editedIncomer,
                    outgoing: editedOutgoing,
                    alternativeCompany1: editedAltComp1,
                    alternativeCompany2: editedAltComp2
                };
                const previewGeometry = calculateGeometry(preview);
                if (previewGeometry) {
                    preview = { ...preview, size: previewGeometry.size, connectionPoints: previewGeometry.connectionPoints };
                }
                const phaseIssues = findIncompatibleConnectorsForItem(
                    preview,
                    currentSheet.storedConnectors,
                    currentSheet.canvasItems.map(ci => ci.uniqueID === preview.uniqueID ? preview : ci)
                );
                if (phaseIssues.length > 0) {
                    const details = phaseIssues.slice(0, 3).map(i => `• ${i.error}`).join('\n');
                    const more = phaseIssues.length > 3 ? `\n...and ${phaseIssues.length - 3} more.` : '';
                    alert(`Cannot save. This change would make ${phaseIssues.length} existing connection(s) phase-incompatible (single-phase vs 3-phase).\n\n${details}${more}\n\nDelete or rewire those connections first, or choose a compatible configuration.`);
                    return;
                }
            }
            const updatedItems = currentSheet.canvasItems.map(item => {
                if (item.uniqueID === selectedItemId) {
                    let finalAccessories = [editedAccessories];

                    // Safely ensure defaults are present if required flags are true
                    const acc = finalAccessories[0];
                    if (acc["endbox_required"] === "true" && !acc["number_of_endbox"]) acc["number_of_endbox"] = "2";
                    if (acc["glands_required"] === "true" && !acc["number_of_glands"]) acc["number_of_glands"] = "2";
                    if (acc["finishing_required"] === "true" && !acc["number_of_finishing"]) acc["number_of_finishing"] = "2";
                    if (acc["orboard_required"] === "true" && !acc["number_of_onboard"]) acc["number_of_onboard"] = "1";

                    // Validation for Main Switch End Box
                    if (item.name === "Main Switch" && editedAccessories["endbox_required"] === "true") {
                        const ratingStr = editedProperties["Current Rating"] || "";
                        const ratingMatch = ratingStr.match(/(\d+)/);
                        if (ratingMatch) {
                            const rating = parseInt(ratingMatch[1], 10);
                            // End box only available for 63A and above
                            if (rating < 63) {
                                alert(`No end box available for this rating (${ratingStr}). End box requirement will be unchecked.`);
                                finalAccessories = [{ ...editedAccessories, endbox_required: "false" }];
                            }
                        }
                    }

                    let updatedItem = {
                        ...item,
                        properties: [savedProperties],
                        accessories: finalAccessories,
                        incomer: editedIncomer,
                        outgoing: editedOutgoing,
                        alternativeCompany1: editedAltComp1,
                        alternativeCompany2: editedAltComp2
                    };

                    // Update Geometry (Size, Connection Points)
                    const geometry = calculateGeometry(updatedItem);
                    if (geometry) {
                        updatedItem = {
                            ...updatedItem,
                            size: geometry.size,
                            connectionPoints: geometry.connectionPoints
                        };
                    }

                    // Update visuals (SVG Content)
                    updatedItem.svgContent = updateItemVisuals(updatedItem);

                    return updatedItem;
                }
                return item;
            });
            updateSheet({ canvasItems: updatedItems });
            setEditMode(false);
        } else if (selectedConnector && updateConnector && selectedConnectorIndex !== null) {
            if (isConnectorVirtual) {
                alert('This connector mirrors properties across portals and cannot be edited.');
                setEditMode(false);
                return;
            }
            let savedConnectorProps: Record<string, string> = { ...editedProperties };
            if (availableProperties.length > 0) {
                const dynamicKeys = getSelectablePropertyKeys(availableProperties[0]);
                const candidates = availableProperties.filter(row =>
                    dynamicKeys.every(k => (editedProperties[k] || "").trim() !== "" && row[k] === (editedProperties[k] || "").trim())
                );
                if (candidates.length !== 1) {
                    alert('Please select the combo box properly.');
                    return;
                }
                const match = candidates[0];
                for (const metaKey of CATALOG_METADATA_KEYS) {
                    if (Object.prototype.hasOwnProperty.call(match, metaKey)) {
                        savedConnectorProps[metaKey] = (match[metaKey] || "").toString();
                    }
                }
            }
            // Connector Save Logic
            updateConnector(selectedConnectorIndex, {
                properties: savedConnectorProps,
                accessories: [editedAccessories],
                laying: editedLaying,
                alternativeCompany1: editedAltComp1,
                alternativeCompany2: editedAltComp2
                // Length is handled separately or within properties if mapped
            });
            setEditMode(false);
        }
    };

    const handleCancel = () => {
        setEditMode(false);
        setDynamicSelectionError(null);
        // Reset changes
        if (selectedItem && selectedItem.properties && selectedItem.properties[0]) {
            setEditedProperties({ ...selectedItem.properties[0] });
        } else if (selectedConnector) {
            setEditedProperties(selectedConnector.properties || {});
        } else {
            setEditedProperties({});
        }
    };

    // Helper to render a dropdown field
    const renderDropdown = (
        label: string,
        key: string,
        options: string[],
        values: Record<string, string> = editedProperties,
        onChange: (key: string, value: string) => void = handlePropertyChange
    ) => (
        <DropdownField
            label={label}
            value={values[key]}
            options={options}
            onChange={(val: string) => onChange(key, val)}
            editMode={editMode}
            colors={colors}
        />
    );

    // Helper to render a checkbox field
    const renderCheckbox = (
        label: string,
        key: string,
        values: Record<string, string> = editedProperties,
        onChange: (key: string, value: string) => void = handlePropertyChange
    ) => (
        <div className="mb-3 flex items-center gap-2">
            {editMode ? (
                <input
                    type="checkbox"
                    checked={values[key] === 'true'}
                    onChange={(e) => onChange(key, e.target.checked.toString())}
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border-white/20 dark:border-white/10"
                />
            ) : (
                <div className={`w-4 h-4 rounded border flex items-center justify-center ${values[key] === 'true' ? 'bg-blue-600 border-blue-600' : 'border-gray-400 bg-white/30 dark:bg-white/5'}`}>
                    {values[key] === 'true' && <div className="w-2 h-2 bg-white rounded-sm" />}
                </div>
            )}
            <label className="text-xs font-medium" style={{ color: colors.text }}>{label}</label>
        </div>
    );

    // Helper to render a numeric input
    const renderNumberInput = (
        label: string,
        key: string,
        min: number = 0,
        max: number = 100,
        values: Record<string, string> = editedProperties,
        onChange: (key: string, value: string) => void = handlePropertyChange,
        defaultValue: number = 0,
        step: number = 1
    ) => (
        <div className="mb-3">
            <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>{label}</label>
            {editMode ? (
                <input
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={values[key] || defaultValue.toString()}
                    onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!isNaN(val) && val > max) return; // Prevent exceeding max
                        onChange(key, e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                    style={{
                        color: colors.text,
                    }}
                />
            ) : (
                <div
                    className="text-xs font-medium px-3 py-2 rounded-lg border bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                    style={{
                        color: colors.text,
                    }}
                >
                    {values[key] || defaultValue.toString()}
                </div>
            )}
        </div>
    );

    // Generic Editor for other items
    const renderGenericProperties = () => (
        <div className="space-y-2">
            <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold" style={{ color: colors.text }}>Custom Properties</h3>
                {editMode && (
                    <button
                        onClick={handleAddProperty}
                        className="text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                        title="Add Property"
                    >
                        <Plus size={16} />
                    </button>
                )}
            </div>
            {Object.entries(editedProperties).length === 0 ? (
                <p className="text-xs italic" style={{ color: colors.text, opacity: 0.6 }}>No properties set</p>
            ) : (
                Object.entries(editedProperties).map(([key, value]) => (
                    <div key={key} className="flex items-center gap-2 mb-2">
                        <div className="flex-1">
                            <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>{key}</label>
                            {editMode ? (
                                <input
                                    type="text"
                                    value={value}
                                    onChange={(e) => handlePropertyChange(key, e.target.value)}
                                    className="w-full px-3 py-2 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                />
                            ) : (
                                <div
                                    className="text-xs font-medium px-3 py-2 rounded-lg border bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                >
                                    {value || '—'}
                                </div>
                            )}
                        </div>
                        {editMode && (
                            <button
                                onClick={() => handleRemoveProperty(key)}
                                className="text-red-600 hover:text-red-700 mt-5"
                                title="Remove Property"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>
                ))
            )}
        </div>
    );

    // Helper to render LT Cubical Panel properties
    const [isDesignerOpen, setIsDesignerOpen] = useState(false);

    // Lazy import would be better but simple import for now
    // We need to move this import to top level, but for this tool call we can't.
    // Assuming we do a multi-replace to add import at top + change here.

    const renderLTCubicalPanel = () => {
        return (
            <div className="space-y-4">
                <div className="p-4 bg-white/40 dark:bg-black/20 rounded-lg border border-white/20 text-center">
                    <p className="text-sm opacity-70 mb-3">LT Cubical Panel requires complex configuration.</p>
                    <button
                        onClick={() => setIsDesignerOpen(true)}
                        className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                    >
                        Open Visual Designer
                    </button>
                </div>

                {/* Show basic summary */}
                <div className="text-xs opacity-60">
                    Incomers: {editedProperties["Incomer Count"] || 0}<br />
                    Outgoings: {editedOutgoing.length}
                </div>

                {/* Dialog Component - Rendered via Portal to break out of sidebar container */}
                {isDesignerOpen && selectedItem &&
                    createPortal(
                        <PanelDesignerDialog
                            isOpen={isDesignerOpen}
                            onClose={() => setIsDesignerOpen(false)}
                            item={{
                                ...selectedItem,
                                properties: [editedProperties],
                                outgoing: editedOutgoing,
                                incomer: editedIncomer
                            }}
                            onSave={(updatedItem) => {
                                setEditedProperties(updatedItem.properties[0]);
                                setEditedOutgoing(updatedItem.outgoing);
                                if (currentSheet) {
                                    // Recalculate Geometry (Size & Connection Points)
                                    const geometry = calculateGeometry(updatedItem);
                                    if (geometry) {
                                        updatedItem.size = geometry.size;
                                        updatedItem.connectionPoints = geometry.connectionPoints;
                                    }

                                    const newItems = currentSheet.canvasItems.map(i =>
                                        i.uniqueID === updatedItem.uniqueID ? updatedItem : i
                                    );
                                    updateSheet({ canvasItems: newItems });
                                }
                                setIsDesignerOpen(false);
                            }}
                            availableDevices={panelDevices}
                        />,
                        document.body
                    )
                }
            </div>
        );
    };



    // Helper to render dynamic properties
    const renderDynamicProperties = (children?: React.ReactNode) => {
        if (isLoadingProperties) {
            return <div className="text-xs p-2">Loading options...</div>;
        }

        if (selectedItem?.name === "LT Cubical Panel") {
            return renderLTCubicalPanel();
        }

        if (availableProperties.length === 0) {
            // Check if it's a load item
            if (selectedItem && LOAD_ITEM_DEFAULTS[selectedItem.name]) {
                return (
                    <div className="space-y-2">
                        {renderDropdown("Type", "Type", OPTIONS.TYPE)}

                        {/* Custom render for Power to handle " W" suffix stripping/adding */}
                        <div className="mb-3">
                            <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>Power (W)</label>
                            {editMode ? (
                                <input
                                    type="number"
                                    min={0}
                                    max={10000}
                                    value={editedProperties["Power"] ? parseInt(editedProperties["Power"].replace(" W", "")) : 0}
                                    onChange={(e) => handlePropertyChange("Power", e.target.value + " W")}
                                    className="w-full px-3 py-2 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                />
                            ) : (
                                <div
                                    className="text-xs font-medium px-3 py-2 rounded-lg border bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                >
                                    {editedProperties["Power"] || "—"}
                                </div>
                            )}
                        </div>

                        <div className="mb-3">
                            <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>Description</label>
                            {editMode ? (
                                <input
                                    type="text"
                                    value={editedProperties["Description"] || ""}
                                    onChange={(e) => handlePropertyChange("Description", e.target.value)}
                                    className="w-full px-3 py-2 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                />
                            ) : (
                                <div
                                    className="text-xs font-medium px-3 py-2 rounded-lg border bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                >
                                    {editedProperties["Description"] || "—"}
                                </div>
                            )}
                        </div>
                    </div>
                );
            }

            // Check if it's a Source item
            if (selectedItem && selectedItem.name === "Source") {
                return (
                    <div className="space-y-2">
                        {renderDropdown("Type", "Type", OPTIONS.SOURCE_TYPE)}
                        {renderDropdown("Voltage", "Voltage", OPTIONS.SOURCE_VOLTAGE)}
                        {renderDropdown("Frequency", "Frequency", OPTIONS.SOURCE_FREQUENCY)}
                    </div>
                );
            }

            // Check if it's a Text item
            if (selectedItem && selectedItem.name === "Text") {
                return (
                    <div className="space-y-3">
                        <div className="mb-3">
                            <label className="text-xs block mb-1 font-medium" style={{ color: colors.text, opacity: 0.8 }}>Content</label>
                            {editMode ? (
                                <textarea
                                    value={editedProperties["Text"] || ""}
                                    onChange={(e) => handlePropertyChange("Text", e.target.value)}
                                    className="w-full px-3 py-2 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[60px] bg-white/50 dark:bg-black/20 border border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                    }}
                                />
                            ) : (
                                <div
                                    className="text-xs font-medium px-3 py-2 rounded-lg border whitespace-pre-wrap bg-white/30 dark:bg-white/5 border-white/20 dark:border-white/10"
                                    style={{
                                        color: colors.text,
                                        minHeight: '24px'
                                    }}
                                >
                                    {editedProperties["Text"] || "—"}
                                </div>
                            )}
                        </div>

                        {renderNumberInput("Font Size", "FontSize", 8, 72, editedProperties, handlePropertyChange, 10)}

                        {renderDropdown("Font Family", "FontFamily", ["Arial", "Verdana", "Times New Roman", "Courier New", "Georgia", "Tahoma", "Trebuchet MS"], editedProperties, handlePropertyChange)}

                        <div className="mb-3">
                            <label className="text-xs block mb-1" style={{ color: colors.text, opacity: 0.8 }}>Color</label>
                            {editMode ? (
                                <div className="flex gap-2">
                                    <input
                                        type="color"
                                        value={editedProperties["Color"] || "#000000"}
                                        onChange={(e) => handlePropertyChange("Color", e.target.value)}
                                        className="h-8 w-8 p-0 border-0 rounded cursor-pointer"
                                    />
                                    <input
                                        type="text"
                                        value={editedProperties["Color"] || "#000000"}
                                        onChange={(e) => handlePropertyChange("Color", e.target.value)}
                                        className="flex-1 px-2 py-1 text-xs border rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        style={{
                                            backgroundColor: colors.panelBackground,
                                            color: colors.text,
                                            borderColor: colors.border
                                        }}
                                    />
                                </div>
                            ) : (
                                <div className="flex items-center gap-2">
                                    <div
                                        className="w-4 h-4 rounded border border-gray-300"
                                        style={{ backgroundColor: editedProperties["Color"] || "#000000" }}
                                    />
                                    <span className="text-xs" style={{ color: colors.text }}>
                                        {editedProperties["Color"] || "#000000"}
                                    </span>
                                </div>
                            )}
                        </div>

                        {renderDropdown("Alignment", "Align", ["left", "center", "right"], editedProperties, handlePropertyChange)}

                        {/* Text Styling Toggles */}
                        <div className="mb-3">
                            <label className="text-xs block mb-2" style={{ color: colors.text, opacity: 0.8 }}>Text Style</label>
                            <div className="flex gap-2 flex-wrap">
                                {editMode ? (
                                    <>
                                        <button
                                            onClick={() => {
                                                const isBold = editedProperties["Bold"] === "true";
                                                handlePropertyChange("Bold", (!isBold).toString());
                                            }}
                                            className={`px-3 py-1 text-xs font-bold border rounded transition-colors ${editedProperties["Bold"] === "true"
                                                ? 'bg-blue-500 text-white border-blue-600'
                                                : 'border-gray-300'
                                                }`}
                                            style={{
                                                backgroundColor: editedProperties["Bold"] === "true" ? '#3b82f6' : colors.panelBackground,
                                                color: editedProperties["Bold"] === "true" ? '#ffffff' : colors.text,
                                                borderColor: editedProperties["Bold"] === "true" ? '#2563eb' : colors.border
                                            }}
                                        >
                                            B
                                        </button>
                                        <button
                                            onClick={() => {
                                                const isItalic = editedProperties["Italic"] === "true";
                                                handlePropertyChange("Italic", (!isItalic).toString());
                                            }}
                                            className={`px-3 py-1 text-xs italic border rounded transition-colors ${editedProperties["Italic"] === "true"
                                                ? 'bg-blue-500 text-white border-blue-600'
                                                : 'border-gray-300'
                                                }`}
                                            style={{
                                                backgroundColor: editedProperties["Italic"] === "true" ? '#3b82f6' : colors.panelBackground,
                                                color: editedProperties["Italic"] === "true" ? '#ffffff' : colors.text,
                                                borderColor: editedProperties["Italic"] === "true" ? '#2563eb' : colors.border
                                            }}
                                        >
                                            I
                                        </button>
                                        <button
                                            onClick={() => {
                                                const isUnderline = editedProperties["Underline"] === "true";
                                                handlePropertyChange("Underline", (!isUnderline).toString());
                                            }}
                                            className={`px-3 py-1 text-xs underline border rounded transition-colors ${editedProperties["Underline"] === "true"
                                                ? 'bg-blue-500 text-white border-blue-600'
                                                : 'border-gray-300'
                                                }`}
                                            style={{
                                                backgroundColor: editedProperties["Underline"] === "true" ? '#3b82f6' : colors.panelBackground,
                                                color: editedProperties["Underline"] === "true" ? '#ffffff' : colors.text,
                                                borderColor: editedProperties["Underline"] === "true" ? '#2563eb' : colors.border
                                            }}
                                        >
                                            U
                                        </button>
                                        <button
                                            onClick={() => {
                                                const isStrikethrough = editedProperties["Strikethrough"] === "true";
                                                handlePropertyChange("Strikethrough", (!isStrikethrough).toString());
                                            }}
                                            className={`px-3 py-1 text-xs line-through border rounded transition-colors ${editedProperties["Strikethrough"] === "true"
                                                ? 'bg-blue-500 text-white border-blue-600'
                                                : 'border-gray-300'
                                                }`}
                                            style={{
                                                backgroundColor: editedProperties["Strikethrough"] === "true" ? '#3b82f6' : colors.panelBackground,
                                                color: editedProperties["Strikethrough"] === "true" ? '#ffffff' : colors.text,
                                                borderColor: editedProperties["Strikethrough"] === "true" ? '#2563eb' : colors.border
                                            }}
                                        >
                                            S
                                        </button>
                                    </>
                                ) : (
                                    <div className="flex gap-2 text-xs" style={{ color: colors.text }}>
                                        {editedProperties["Bold"] === "true" && <span className="font-bold">Bold</span>}
                                        {editedProperties["Italic"] === "true" && <span className="italic">Italic</span>}
                                        {editedProperties["Underline"] === "true" && <span className="underline">Underline</span>}
                                        {editedProperties["Strikethrough"] === "true" && <span className="line-through">Strikethrough</span>}
                                        {!editedProperties["Bold"] && !editedProperties["Italic"] && !editedProperties["Underline"] && !editedProperties["Strikethrough"] && "None"}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                );
            }

            // Fallback to generic if no dynamic properties found
            return renderGenericProperties();
        }

        const keys = getSelectablePropertyKeys(availableProperties[0]);
        const matchedRow = availableProperties.find(row =>
            keys.every(k => row[k] === editedProperties[k])
        );
        const metaSource = matchedRow || editedProperties;

        return (
            <div className="space-y-2">
                {keys.map(key => {
                    const options = getFilteredOptions(key, editedProperties);

                    const dropdown = renderDropdown(
                        key,
                        key,
                        options,
                        editedProperties,
                        (k, v) => {
                            handlePropertyChange(k, v);
                        }
                    );

                    // Inject Alternative Companies after "Company"
                    if (key === "Company") {
                        // Get all unique companies for alternatives
                        const allCompanies = sortOptionStringsAsc(Array.from(new Set(availableProperties.map(r => r["Company"]).filter(Boolean))));

                        return (
                            <React.Fragment key={key}>
                                {dropdown}
                                <div className="mb-3">
                                    <label className="text-xs block mb-1" style={{ color: colors.text, opacity: 0.8 }}>Alternative Company - 1</label>
                                    {editMode ? (
                                        <div className="relative">
                                            <select
                                                value={editedAltComp1}
                                                onChange={(e) => handleAlternativeCompanyChange('alternativeCompany1', e.target.value)}
                                                className="w-full px-2 py-1 text-xs border rounded appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                style={{
                                                    backgroundColor: colors.panelBackground,
                                                    color: colors.text,
                                                    borderColor: colors.border
                                                }}
                                            >
                                                <option value="">Select...</option>
                                                {allCompanies.map(opt => (
                                                    <option key={opt} value={opt}>{opt}</option>
                                                ))}
                                            </select>
                                            <div className="absolute right-2 top-1/2 transform -translate-y-1/2 pointer-events-none">
                                                <ChevronDown size={12} style={{ color: colors.text }} />
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            className="text-xs font-medium px-2 py-1 rounded border"
                                            style={{
                                                backgroundColor: colors.panelBackground,
                                                color: colors.text,
                                                borderColor: colors.border
                                            }}
                                        >
                                            {editedAltComp1 || "—"}
                                        </div>
                                    )}
                                </div>
                                <div className="mb-3">
                                    <label className="text-xs block mb-1" style={{ color: colors.text, opacity: 0.8 }}>Alternative Company - 2</label>
                                    {editMode ? (
                                        <div className="relative">
                                            <select
                                                value={editedAltComp2}
                                                onChange={(e) => handleAlternativeCompanyChange('alternativeCompany2', e.target.value)}
                                                className="w-full px-2 py-1 text-xs border rounded appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                style={{
                                                    backgroundColor: colors.panelBackground,
                                                    color: colors.text,
                                                    borderColor: colors.border
                                                }}
                                            >
                                                <option value="">Select...</option>
                                                {allCompanies.map(opt => (
                                                    <option key={opt} value={opt}>{opt}</option>
                                                ))}
                                            </select>
                                            <div className="absolute right-2 top-1/2 transform -translate-y-1/2 pointer-events-none">
                                                <ChevronDown size={12} style={{ color: colors.text }} />
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            className="text-xs font-medium px-2 py-1 rounded border"
                                            style={{
                                                backgroundColor: colors.panelBackground,
                                                color: colors.text,
                                                borderColor: colors.border
                                            }}
                                        >
                                            {editedAltComp2 || "—"}
                                        </div>
                                    )}
                                </div>
                            </React.Fragment>
                        );
                    }

                    return <React.Fragment key={key}>{dropdown}</React.Fragment>;
                })}

                {/* Point Switch Board Accessories */}
                {selectedItem && selectedItem.name === "Point Switch Board" && (
                    <div className="border-t pt-2 mt-2">
                        <label className="text-xs font-semibold block mb-2" style={{ color: colors.text }}>Accessories</label>

                        <div className="grid grid-cols-2 gap-2 mb-2 items-center">
                            <label className="text-xs" style={{ color: colors.text }}>On-Board Socket Required:</label>
                            {renderCheckbox("", "orboard_required", editedAccessories, handleAccessoryChange)}
                        </div>

                        <div className="grid grid-cols-2 gap-2 mb-2 items-center">
                            <label className="text-xs" style={{ color: colors.text }}>Number of On-Board Sockets:</label>
                            {renderNumberInput("", "number_of_onboard", 1, 4, editedAccessories, handleAccessoryChange, 1)}
                        </div>
                    </div>
                )}

                {/* Main Switch / VTPN / HTPN Accessories */}
                {selectedItem && (
                    (selectedItem.name === "Main Switch" && editedProperties["Type"] === "TPN SFU") ||
                    selectedItem.name.includes("VTPN") ||
                    selectedItem.name.includes("HTPN")
                ) && (
                        <div className="border-t pt-2 mt-2">
                            <label className="text-xs font-semibold block mb-2" style={{ color: colors.text }}>Accessories</label>

                            <div className="grid grid-cols-2 gap-2 mb-2 items-center">
                                <label className="text-xs" style={{ color: colors.text }}>Endbox Required:</label>
                                {renderCheckbox("", "endbox_required", editedAccessories, handleAccessoryChange)}
                            </div>

                            <div className="grid grid-cols-2 gap-2 mb-2 items-center">
                                <label className="text-xs" style={{ color: colors.text }}>Number of Endbox:</label>
                                {renderNumberInput("", "number_of_endbox", 1, 2, editedAccessories, handleAccessoryChange, 2)}
                            </div>
                        </div>
                    )}

                {children}

                {dynamicSelectionError && (
                    <div className="text-xs text-red-500">
                        {dynamicSelectionError}
                    </div>
                )}

                {!selectedConnector && selectedItem &&
                    ["Cable Tray", "Lightning Conductor", "Pole Erection"].includes(selectedItem.name) &&
                    metaSource["Unit"]?.toLowerCase() === "meter" && (
                        renderNumberInput("Length (m)", "Length", 0.5, 5000, editedProperties, handlePropertyChange, 1, 0.5)
                    )}

                {/* Schedule Pricing & Reference Metadata (read-only) */}
                <div className="mb-3 space-y-1.5 border-t pt-2" style={{ borderColor: colors.border }}>
                    <div>
                        <label className="text-xs block mb-1" style={{ color: colors.text, opacity: 0.8 }}>Rate</label>
                        <div
                            className="text-xs font-medium px-2 py-1 rounded border"
                            style={{
                                backgroundColor: colors.panelBackground,
                                color: colors.text,
                                borderColor: colors.border
                            }}
                        >
                            {metaSource["Rate"]
                                ? `₹ ${metaSource["Rate"]}${metaSource["Unit"] ? ` / ${metaSource["Unit"]}` : ''}`
                                : "—"}
                        </div>
                    </div>
                    {metaSource["GS"] && (
                        <div className="flex items-center justify-between text-[11px]" style={{ color: colors.text, opacity: 0.75 }}>
                            <span>Schedule Ref:</span>
                            <span className="font-mono font-medium">{metaSource["GS"]}</span>
                        </div>
                    )}
                    {metaSource["Rate_Excl_Tax"] && metaSource["Rate_Incl_Tax"] && metaSource["Rate_Excl_Tax"] !== metaSource["Rate_Incl_Tax"] && (
                        <div className="flex items-center justify-between text-[10px]" style={{ color: colors.text, opacity: 0.65 }}>
                            <span>Excl / Incl Tax:</span>
                            <span className="font-mono">{metaSource["Rate_Excl_Tax"]} / {metaSource["Rate_Incl_Tax"]}</span>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    // New Render Helper for Laying
    const renderLayingProperties = () => {
        if (layingOptions.length === 0) return null;

        const keys = getSelectablePropertyKeys(layingOptions[0]);

        // Helper to filter laying options
        const getFilteredLayingOptions = (key: string, currentValues: Record<string, string>) => {
            const keyIndex = keys.indexOf(key);
            if (keyIndex === -1) return [];

            const precedingKeys = keys.slice(0, keyIndex);
            const filteredRows = layingOptions.filter(row => {
                return precedingKeys.every(prevKey => {
                    const selectedValue = currentValues[prevKey];
                    return !selectedValue || row[prevKey] === selectedValue;
                });
            });

            return sortOptionStringsAsc(Array.from(new Set(filteredRows.map(r => r[key]).filter(Boolean))));
        };

        const handleLayingChange = (key: string, value: string) => {
            const newLaying = { ...editedLaying, [key]: value };
            // Auto-clear downstream
            const keyIndex = keys.indexOf(key);
            if (keyIndex !== -1 && keyIndex < keys.length - 1) {
                const subsequentKeys = keys.slice(keyIndex + 1);
                subsequentKeys.forEach(subKey => {
                    const currentVal = newLaying[subKey];
                    if (currentVal) {
                        const validOptions = getFilteredLayingOptions(subKey, newLaying);
                        if (!validOptions.includes(currentVal)) {
                            newLaying[subKey] = "";
                        }
                    }
                });
            }
            setEditedLaying(newLaying);
        };

        return (
            <div className="mt-4 pt-4 border-t border-gray-200">
                <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Laying Details</h4>
                {keys.map(key => (
                    <React.Fragment key={key}>
                        {renderDropdown(
                            key,
                            key,
                            getFilteredLayingOptions(key, editedLaying),
                            editedLaying,
                            handleLayingChange
                        )}
                    </React.Fragment>
                ))}
            </div>
        );
    };

    // Helper to render DB specific properties (Page 2 equivalent)
    const renderDBProperties = () => {
        if (!selectedItem || !currentSheet) return null;

        const isSPN = selectedItem.name === "SPN DB";
        const isHTPN = selectedItem.name.includes("HTPN");
        const isVTPN = selectedItem.name.includes("VTPN") || selectedItem.name.includes("Cubicle Panel");

        if (!isSPN && !isHTPN && !isVTPN) return null;

        // Parse Way
        let ways = 0;
        const wayStr = editedProperties["Way"] || "0";
        if (isSPN) {
            const match = wayStr.match(/(?<=2\+)\d+/);
            ways = match ? parseInt(match[0]) : 0;
        } else {
            const match = wayStr.match(/\d+/);
            ways = match ? parseInt(match[0]) : 0;
        }

        if (ways === 0) return <div className="text-xs text-red-500">Invalid Way selection</div>;

        // Get Connected Connectors
        const incomingConnectors = currentSheet.storedConnectors.filter(c => c.targetItem.uniqueID === selectedItem.uniqueID);
        const outgoingConnectors = currentSheet.storedConnectors.filter(c => c.sourceItem.uniqueID === selectedItem.uniqueID);

        // Calculate Max Incoming Load
        let maxIncomingLoad = "0 A";
        if (incomingConnectors.length > 0) {
            const c = incomingConnectors[0];
            if (c.currentValues) {
                const r = parseFloat(c.currentValues["R_Current"]?.replace(" A", "") || "0");
                const y = parseFloat(c.currentValues["Y_Current"]?.replace(" A", "") || "0");
                const b = parseFloat(c.currentValues["B_Current"]?.replace(" A", "") || "0");
                maxIncomingLoad = Math.max(r, y, b).toFixed(2) + " A";
            }
        }

        return (
            <div className="space-y-4">
                {/* Incomer Section */}
                <div className="border-b pb-2">
                    <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Incomer</h4>
                    <div className="mb-2">
                        <DropdownField
                            label={`Select I/C (Max load: ${maxIncomingLoad})`}
                            value={editedIncomer["Current Rating"]}
                            options={dbIncomerOptions}
                            onChange={(val: string) => handleIncomerChange("Current Rating", val)}
                            editMode={editMode}
                            colors={colors}
                        />
                    </div>
                </div>

                {/* Outgoing Section */}
                <div>
                    <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Outgoing Ways</h4>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        {Array.from({ length: ways }).map((_, i) => {
                            const index = i + 1;
                            let label = `O/G-${index}`;
                            let maxLoad = "0 A";
                            let phaseColor = colors.text;
                            let bgColor = "transparent";
                            let textColor = colors.text;

                            // HTPN Phase Logic
                            if (isHTPN) {
                                const phases = ["R", "Y", "B"];
                                const phase = phases[i % 3]; // Simplified distribution, ideally matches connector point
                                label = `O/G ${phase}-${Math.ceil((i + 1) / 3)}`;

                                if (phase === "R") { bgColor = "#DB7093"; textColor = "white"; } // PaleVioletRed
                                else if (phase === "Y") { bgColor = "#FFD700"; textColor = "black"; } // Gold
                                else if (phase === "B") { bgColor = "#00008B"; textColor = "white"; } // DarkBlue
                            }

                            // Find outgoing connector for this way
                            // Note: This relies on sourcePointKey convention "out{i}" or "out{i}_{phase}"
                            // We need to match the logic in NetworkAnalyzer/C# to find the specific connector
                            let connector: Connector | undefined;

                            if (isHTPN) {
                                // HTPN logic: check for phase specific keys
                                // In C#: out{i}_{phase} where i resets per phase? No, i is 1..way
                                // Let's look at HTPNHandler.cs: key = $"out{i}_{phase}"
                                // But wait, the loop in HTPNHandler is:
                                // foreach phase { for i=1 to way } -> so there are way * 3 outputs?
                                // Re-reading HTPNHandler.cs:
                                // svgDocument.Width = 56 * way * 3;
                                // It seems HTPN has 'way' number of TPN sets? Or 'way' per phase?
                                // C# HTPNHandler line 74: for (int i = 1; i <= way; i++) inside foreach phase.
                                // So yes, 3 * way outgoing circuits.
                                // But here 'ways' parsed from property usually means "Total Ways" or "Ways per phase"?
                                // In C# PropertyEditor line 611: for (int i = 0; i < wayValue; i++) inside foreach phase.
                                // So it renders wayValue * 3 dropdowns.

                                // For now, let's stick to the simple loop. If HTPN, we might need a nested loop or adjust 'ways'.
                                // If 'Way' property says "4 Way TPN", does it mean 4 TP ways or 12 SP ways?
                                // Usually TPN DB means 4 TP ways.
                                // But HTPNHandler seems to generate SP outputs for each phase.
                            } else {
                                // SPN/VTPN logic
                                const key = `out${index}`;
                                connector = outgoingConnectors.find(c => c.sourcePointKey?.startsWith(key));
                            }

                            // HTPN Special Handling for Loop
                            // If HTPN, we shouldn't use the simple map. We should probably render by phase.
                            // But to keep it simple in this first pass, let's just try to find *any* connector.

                            if (connector && connector.currentValues) {
                                // For SP outgoing, we just want the total current (which is single phase)
                                const cur = parseFloat(connector.currentValues["Current"]?.replace(" A", "") || "0");
                                maxLoad = cur.toFixed(2) + " A";
                            }

                            return (
                                <div key={i} className="mb-2">
                                    <label
                                        className="text-[10px] block mb-1 px-1 rounded"
                                        style={{
                                            color: textColor,
                                            backgroundColor: bgColor,
                                            opacity: bgColor === "transparent" ? 0.8 : 1
                                        }}
                                    >
                                        {label} (Max: {maxLoad})
                                    </label>
                                    <DropdownField
                                        value={editedOutgoing[i]?.["Current Rating"]}
                                        options={dbOutgoingOptions}
                                        onChange={(val: string) => handleOutgoingChange(i, "Current Rating", val)}
                                        editMode={editMode}
                                        colors={colors}
                                    />
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    };

    // HTPN Specific Render (Override if HTPN)
    const renderHTPNProperties = () => {
        if (!selectedItem || !currentSheet || !selectedItem.name.includes("HTPN")) return null;

        const wayStr = editedProperties["Way"] || "0";
        const match = wayStr.match(/\d+/);
        const ways = match ? parseInt(match[0]) : 0;

        if (ways === 0) return <div className="text-xs text-red-500">Invalid Way selection</div>;

        const outgoingConnectors = currentSheet.storedConnectors.filter(c => c.sourceItem.uniqueID === selectedItem.uniqueID);

        // Calculate Max Incoming Load (Same as generic)
        const incomingConnectors = currentSheet.storedConnectors.filter(c => c.targetItem.uniqueID === selectedItem.uniqueID);
        let maxIncomingLoad = "0 A";
        if (incomingConnectors.length > 0) {
            const c = incomingConnectors[0];
            if (c.currentValues) {
                const r = parseFloat(c.currentValues["R_Current"]?.replace(" A", "") || "0");
                const y = parseFloat(c.currentValues["Y_Current"]?.replace(" A", "") || "0");
                const b = parseFloat(c.currentValues["B_Current"]?.replace(" A", "") || "0");
                maxIncomingLoad = Math.max(r, y, b).toFixed(2) + " A";
            }
        }

        const phases = [
            { name: "Red Phase", code: "R", color: "#DB7093", text: "white" },
            { name: "Yellow Phase", code: "Y", color: "#FFD700", text: "black" },
            { name: "Blue Phase", code: "B", color: "#00008B", text: "white" }
        ];

        return (
            <div className="space-y-4">
                {/* Incomer Section */}
                <div className="border-b pb-2">
                    <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Incomer</h4>
                    <div className="mb-2">
                        <DropdownField
                            label={`Select I/C (Max load: ${maxIncomingLoad})`}
                            value={editedIncomer["Current Rating"]}
                            options={dbIncomerOptions}
                            onChange={(val: string) => handleIncomerChange("Current Rating", val)}
                            editMode={editMode}
                            colors={colors}
                        />
                    </div>
                </div>

                {phases.map((phase, phaseIndex) => (
                    <div key={phase.name} className="border-b pb-2 last:border-0">
                        <h4 className="text-xs font-bold mb-2" style={{ color: phase.color }}>{phase.name}</h4>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            {Array.from({ length: ways }).map((_, i) => {
                                const index = i + 1;
                                // Calculate global index for editedOutgoing array
                                // HTPNHandler.cs fills outgoing group sequentially: R1..Rn, Y1..Yn, B1..Bn
                                // So R is 0..ways-1, Y is ways..2*ways-1, B is 2*ways..3*ways-1
                                const globalIndex = (phaseIndex * ways) + i;

                                const label = `O/G ${phase.code}-${index}`;

                                // Find connector
                                // HTPNHandler.cs key: $"out{i}_{phase.name}"
                                const key = `out${index}_${phase.name}`;
                                const connector = outgoingConnectors.find(c => c.sourcePointKey === key);

                                let maxLoad = "0 A";
                                if (connector && connector.currentValues) {
                                    const cur = parseFloat(connector.currentValues["Current"]?.replace(" A", "") || "0");
                                    maxLoad = cur.toFixed(2) + " A";
                                }

                                return (
                                    <div key={globalIndex} className="mb-2">
                                        <label
                                            className="text-[10px] block mb-1 px-1 rounded"
                                            style={{
                                                color: phase.text,
                                                backgroundColor: phase.color,
                                            }}
                                        >
                                            {label} (Max: {maxLoad})
                                        </label>
                                        <DropdownField
                                            value={editedOutgoing[globalIndex]?.["Current Rating"]}
                                            options={dbOutgoingOptions}
                                            onChange={(val: string) => handleOutgoingChange(globalIndex, "Current Rating", val)}
                                            editMode={editMode}
                                            colors={colors}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    if ((!selectedItem && !selectedConnector) || !isPropertiesPanelOpen) {
        return null;
    }

    // Point Switch Board OUTGOING circuits to luminaires/fans/bell are billed per point (CPWD DSR Ch. 1);
    // INCOMING submain feeders (e.g. SPN DB -> Point Switch Board) remain editable as DSR 1.14 wiring.
    const isFixedSpecConnector = selectedConnector && (
        selectedConnector.sourceItem.name === "Point Switch Board" ||
        selectedConnector.sourceItem.name === "Avg. 5A Switch Board"
    );

    if (isFixedSpecConnector) {
        return (
            <div className="h-full flex flex-col" style={{ backgroundColor: colors.panelBackground }}>
                <div className="p-3 border-b flex items-center justify-between" style={{ borderColor: colors.border }}>
                    <h2 className="font-semibold text-sm" style={{ color: colors.text }}>Point Wiring Connection</h2>
                </div>
                <div className="p-4 text-xs opacity-75 space-y-2" style={{ color: colors.text }}>
                    <p>Point wiring from a switch board to lights, fans, or call bell is billed per point under CPWD DSR Ch. 1 (fixed 1.5 sq.mm FRLS/HFFR Cu run).</p>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full flex flex-col" style={{ backgroundColor: colors.panelBackground }}>
            <div className="px-2.5 py-2 border-b flex items-center justify-between" style={{ borderColor: colors.border }}>
                <h2 className="font-semibold text-sm truncate" style={{ color: colors.text }}>
                    {selectedItem ? selectedItem.name : (selectedConnector?.materialType === "Wiring" ? "Wire Properties" : selectedConnector?.materialType === "Earthing" ? "Earthing Conductor Properties" : "Cable Properties")}
                </h2>
                {editMode ? (
                    <div className="flex gap-2 shrink-0">
                        <button onClick={handleSave} className="text-green-600 hover:text-green-700" title="Save">
                            <Save size={15} />
                        </button>
                        <button onClick={handleCancel} className="text-red-600 hover:text-red-700" title="Cancel">
                            <X size={15} />
                        </button>
                    </div>
                ) : (
                    <button
                        onClick={() => setEditMode(true)}
                        className="text-blue-600 hover:text-blue-700 text-xs font-medium shrink-0"
                    >
                        Edit
                    </button>
                )}
            </div>

            <div className="flex-1 overflow-y-auto p-2">
                {selectedItem && (
                    <>
                        {/* Page 1: Main Properties */}
                        {renderDynamicProperties()}

                        {/* Page 2: DB Specifics */}
                        {selectedItem.name.includes("HTPN") ? renderHTPNProperties() : renderDBProperties()}

                        {/* Add other item specific renders here if needed */}
                        {selectedItem.name === "Busbar Chamber" && (
                            <div className="mt-4 pt-4 border-t border-gray-200">
                                <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Configuration</h4>
                                {renderNumberInput("Length (m)", "Length", 0, 2.5, editedProperties, handlePropertyChange, 1, 0.1)}

                                {editedProperties["Bars"] !== "2" && (
                                    <div className="mt-4">
                                        <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Outgoing Phases</h4>
                                        <div className="grid grid-cols-3 gap-2">
                                            {Array.from({ length: Math.max(1, Math.floor((parseFloat(editedProperties["Length"] || "1") || 1) * 6)) }).map((_, idx) => (
                                                <div key={idx} className="flex flex-col">
                                                    <label className="text-[10px] mb-1" style={{ color: colors.text }}>O{idx + 1}</label>
                                                    {editMode ? (
                                                        <select
                                                            value={editedOutgoing[idx]?.["Phase"] || (["R", "Y", "B"][idx % 3])}
                                                            onChange={(e) => handleOutgoingChange(idx, "Phase", e.target.value)}
                                                            className="px-2 py-1 text-[10px] rounded border focus:outline-none bg-white/50 dark:bg-black/20 border-white/20 dark:border-white/10"
                                                            style={{ color: colors.text }}
                                                        >
                                                            <option value="R">R</option>
                                                            <option value="Y">Y</option>
                                                            <option value="B">B</option>
                                                            <option value="ALL">ALL</option>
                                                        </select>
                                                    ) : (
                                                        <div
                                                            className="px-2 py-1 text-[10px] rounded border border-transparent"
                                                            style={{ color: colors.text }}
                                                        >
                                                            {editedOutgoing[idx]?.["Phase"] || (["R", "Y", "B"][idx % 3])}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}

                {selectedConnector && (
                    <div className="space-y-2">
                        {renderDynamicProperties()}

                        {/* Length Input */}
                        {renderNumberInput("Length (m)", "Length", 0, 1000, editedProperties, handlePropertyChange, 0)}

                        {/* Cable Specifics */}
                        {selectedConnector.materialType === "Cable" && (
                            <>
                                <div className="mt-4 pt-4 border-t border-gray-200">
                                    <h4 className="text-xs font-bold mb-2" style={{ color: colors.text }}>Accessories</h4>
                                    {renderCheckbox("Glands Required", "glands_required", editedAccessories, handleAccessoryChange)}
                                    {editedAccessories["glands_required"] === "true" &&
                                        renderNumberInput("Number of Glands", "number_of_glands", 1, 2, editedAccessories, handleAccessoryChange, 2)
                                    }

                                    {/* Finishing Cable Ends */}
                                    {renderCheckbox("Finishing Required", "finishing_required", editedAccessories, handleAccessoryChange)}
                                    {editedAccessories["finishing_required"] === "true" && (
                                        <>
                                            {renderNumberInput("Number of Ends", "number_of_finishing", 1, 2, editedAccessories, handleAccessoryChange, 2)}
                                            {renderDropdown("Method", "finishing_method", OPTIONS.FINISHING_METHOD, editedAccessories, handleAccessoryChange)}
                                        </>
                                    )}
                                </div>
                                {renderLayingProperties()}
                            </>
                        )}


                    </div>
                )}
            </div>
        </div>
    );
});
