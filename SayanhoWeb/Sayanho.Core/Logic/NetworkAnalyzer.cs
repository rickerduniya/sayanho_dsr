using System;
using System.Collections.Generic;
using System.Linq;
using Sayanho.Core.Models;

namespace Sayanho.Core.Logic
{
    public class NetworkAnalyzer
    {
        private List<CanvasItem> allItems = new List<CanvasItem>();
        private List<Connector> allConnectors = new List<Connector>();
        private List<CanvasSheet> allSheets;
        private Dictionary<string, CanvasSheet> sheetLookup;

        public NetworkAnalyzer(List<CanvasSheet> sheets)
        {
            allSheets = sheets;
            sheetLookup = new Dictionary<string, CanvasSheet>();
            
            // Create lookup dictionary for quick sheet access by ID
            foreach (var sheet in sheets)
            {
                sheetLookup[sheet.SheetId] = sheet;
            }
            
            // Initialize with items from all sheets
            if (allSheets != null && allSheets.Count > 0)
            { 
                // Collect items and connectors from all sheets
                foreach (var sheet in allSheets)
                {
                    allItems.AddRange(sheet.CanvasItems);
                    allConnectors.AddRange(sheet.StoredConnectors);
                }

                var byId = allItems
                    .Where(i => i != null && !string.IsNullOrEmpty(i.UniqueID))
                    .GroupBy(i => i.UniqueID)
                    .ToDictionary(g => g.Key, g => g.First());
                foreach (var c in allConnectors)
                {
                    if (c.SourceItem == null && !string.IsNullOrEmpty(c.SourceItemId) && byId.TryGetValue(c.SourceItemId, out var s))
                        c.SourceItem = s;
                    if (c.TargetItem == null && !string.IsNullOrEmpty(c.TargetItemId) && byId.TryGetValue(c.TargetItemId, out var t))
                        c.TargetItem = t;
                }
            }
        }

        public void AnalyzeNetwork()
        {
            // Reset all current values
            if (allConnectors.Count > 0)
            { 
                foreach (var connector in allConnectors)
                {    
                    if (connector.CurrentValues == null)
                    {
                        connector.CurrentValues = new Dictionary<string, string>();
                        connector.CurrentValues["Current"] = "0 A";
                        connector.CurrentValues["R_Current"] = "0 A";
                        connector.CurrentValues["Y_Current"] = "0 A";
                        connector.CurrentValues["B_Current"] = "0 A";
                    }
                    // Initialize Phase property if not exists
                    if (!connector.CurrentValues.ContainsKey("Phase"))
                    {
                        connector.CurrentValues["Phase"] = "";
                    }
                }
            }

            // Find all sources (including standalone substation VCB/Transformer/DG roots if no Source block is present)
            var sources = allItems.Where(item => item.Name == "Source").ToList();
            if (!sources.Any())
            {
                sources = allItems.Where(item =>
                    (item.Name == "VCB Panel" || item.Name == "Transformer" || item.Name == "DG Set") &&
                    !allConnectors.Any(c => c.TargetItem == item)
                ).ToList();
            }
            else
            {
                var dgSources = allItems.Where(item =>
                    item.Name == "DG Set" &&
                    !allConnectors.Any(c => c.TargetItem == item)
                ).ToList();
                sources.AddRange(dgSources);
            }
            
            // Process each source
            foreach (var source in sources)
            {
                // Get source voltage
                string voltageStr = "230 V";
                string phaseType = "1-phase";
                
                if (source.Properties != null && source.Properties.Any())
                {
                    var props = source.Properties.First();
                    if (props.ContainsKey("Voltage"))
                    {
                        voltageStr = props["Voltage"];
                    }
                    if (props.ContainsKey("Type"))
                    {
                        phaseType = props["Type"];
                    }
                }

                // Parse voltage value
                float voltage = 230f; // Default to 230V
                if (source.Name == "VCB Panel")
                {
                    voltage = 11000f;
                    phaseType = "3-phase";
                }
                else if (source.Name == "Transformer" || source.Name == "DG Set")
                {
                    voltage = 415f;
                    phaseType = "3-phase";
                }
                else if (voltageStr.Contains("11kV", StringComparison.OrdinalIgnoreCase) || voltageStr.Contains("11000"))
                {
                    voltage = 11000f;
                    phaseType = "3-phase";
                }
                else if (voltageStr.Contains("415"))
                {
                    voltage = 415f;
                }
                else if (voltageStr.Contains("440"))
                {
                    voltage = 440f;
                }

                // Find all power connectors connected to this source (skip earthing conductors)
                var sourceConnectors = allConnectors.Where(c => c.SourceItem == source && !IsEarthingConnector(c)).ToList();
                
                // Process each connector from the source
                foreach (var connector in sourceConnectors)
                { 
                    TraceAndCalculateCurrent(connector, voltage, phaseType, inheritedPhase: "", visited: new HashSet<string>());
                }
            }

            // Orphan phase propagation: networks not (yet) fed by a Source — e.g. an
            // HTPN / Busbar / LT-panel subtree wired before the Source is connected —
            // should still carry their device-derived phase downstream so connectors
            // color correctly. Only fills connectors whose Phase is still unknown;
            // never overwrites phases established by the Source-rooted trace above.
            PropagateOrphanPhases();
        }

        private static string ParseHtpnPointPhase(string pointKey)
        {
            if (string.IsNullOrEmpty(pointKey)) return "";
            var upper = pointKey.ToUpperInvariant();
            if (upper.Contains("YELLOW")) return "Y";
            if (upper.Contains("BLUE")) return "B";
            if (upper.Contains("RED")) return "R";
            if (upper.Contains("_Y") || upper.Contains("-Y") || upper.Contains("(Y)") || upper.Contains(" Y")) return "Y";
            if (upper.Contains("_B") || upper.Contains("-B") || upper.Contains("(B)") || upper.Contains(" B")) return "B";
            if (upper.Contains("_R") || upper.Contains("-R") || upper.Contains("(R)") || upper.Contains(" R")) return "R";
            var trimmed = upper.Trim();
            if (trimmed == "R" || trimmed.StartsWith("R")) return "R";
            if (trimmed == "Y" || trimmed.StartsWith("Y")) return "Y";
            if (trimmed == "B" || trimmed.StartsWith("B")) return "B";
            if (pointKey.Contains("R")) return "R";
            if (pointKey.Contains("Y")) return "Y";
            if (pointKey.Contains("B")) return "B";
            return "";
        }

        private static int GetOutgoingIndex(string pointKey)
        {
            if (string.IsNullOrEmpty(pointKey)) return -1;
            if (!pointKey.StartsWith("out", StringComparison.OrdinalIgnoreCase)) return -1;
            var indexPart = pointKey.Substring(3).Split('_')[0];
            if (int.TryParse(indexPart, out int n)) return n - 1;
            return -1;
        }

        private static bool IsSinglePhasePole(string pole)
        {
            if (string.IsNullOrEmpty(pole)) return false;
            return pole.StartsWith("DP", StringComparison.OrdinalIgnoreCase)
                || pole.StartsWith("SP", StringComparison.OrdinalIgnoreCase)
                || pole.StartsWith("1P", StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsSinglePhaseSwitchItem(CanvasItem item)
        {
            if (item == null) return false;
            var voltage = "";
            if (item.Properties != null && item.Properties.Any()
                && item.Properties.First().TryGetValue("Voltage", out var v)) voltage = v ?? "";
            if (item.Name == "Main Switch") return voltage.Contains("DP");
            if (item.Name == "Change Over Switch") return voltage.Contains("DP") || voltage.Contains("230V");
            return false;
        }

        private static string NormalizePhaseValue(string phase)
        {
            if (phase == "R" || phase == "Y" || phase == "B" || phase == "ALL") return phase;
            return "";
        }

        /// <summary>
        /// Locally-determined outgoing phase for any device that can emit
        /// single-phase outputs — HTPN ways, Busbar taps, LT panel feeders,
        /// SPN DBs, single-phase switches — mirroring the tracer's per-device rules.
        /// Returns the phase when the device's own point keys / outgoing config /
        /// properties decide it, null when the phase must be inherited from the
        /// upstream (incoming) connector, or "" when it cannot be determined.
        /// </summary>
        private static string GetLocalOutgoingPhase(Connector connector, CanvasItem sourceItem)
        {
            var srcName = sourceItem?.Name ?? "";
            var props = (sourceItem?.Properties != null && sourceItem.Properties.Any())
                ? sourceItem.Properties.First() : new Dictionary<string, string>();
            var outgoings = sourceItem?.Outgoing ?? new List<Dictionary<string, string>>();

            if (srcName.Contains("HTPN"))
            {
                return ParseHtpnPointPhase(connector.SourcePointKey);
            }
            if (srcName == "Busbar Chamber")
            {
                var bars = (props.GetValueOrDefault("Bars", "4") ?? "4").Trim();
                // 2-bar busbar is a single-phase system: every tap carries the incomer phase.
                if (string.Equals(bars, "2", StringComparison.OrdinalIgnoreCase)) return null;
                // 4-bar busbar: per-tap phase configuration (R/Y/B or ALL).
                int idx = GetOutgoingIndex(connector.SourcePointKey);
                string configured = "";
                if (idx >= 0 && idx < outgoings.Count)
                    configured = outgoings[idx].GetValueOrDefault("Phase", "") ?? "";
                var defaults = new[] { "R", "Y", "B" };
                var normalized = NormalizePhaseValue(
                    !string.IsNullOrWhiteSpace(configured) ? configured : defaults[Math.Max(idx, 0) % 3]);
                if (normalized == "ALL") return "ALL";
                return normalized;
            }
            if (srcName.Contains("Cubical Panel"))
            {
                int idx = GetOutgoingIndex(connector.SourcePointKey);
                Dictionary<string, string> outProp = null;
                if (idx >= 0 && idx < outgoings.Count) outProp = outgoings[idx];
                // Unconfigured panel outgoing: fall back to upstream inheritance.
                if (outProp == null) return null;
                var pole = outProp.GetValueOrDefault("Pole", "");
                if (IsSinglePhasePole(pole))
                {
                    var selected = NormalizePhaseValue(outProp.GetValueOrDefault("Phase", ""));
                    return string.IsNullOrEmpty(selected) ? "R" : selected;
                }
                return "ALL";
            }
            // SPN DB is single-phase: the whole board (and every outgoing) rides the incomer phase.
            if (srcName == "SPN DB") return null;
            if (srcName == "Main Switch" || srcName == "Change Over Switch")
            {
                return IsSinglePhaseSwitchItem(sourceItem) ? null : "ALL";
            }
            if (srcName.Contains("VTPN") || srcName == "DG Set" || srcName == "Transformer" || srcName == "VCB Panel") return "ALL";
            if (srcName == "UPS")
            {
                var cfg = props.GetValueOrDefault("Phase Configuration", "") ?? "";
                return cfg.Contains("3-Ph Out", StringComparison.OrdinalIgnoreCase) ? "ALL" : null;
            }
            if (srcName == "Source")
            {
                var type = props.GetValueOrDefault("Type", "") ?? "";
                return type.Contains("3-phase") ? "ALL" : "R";
            }
            // Generic passthrough (switch boards, chained loads…): inherit upstream.
            return null;
        }

        private string ResolveUpstreamPhase(Connector connector, HashSet<string> visited, int depth = 0)
        {
            if (depth > 50) return "";
            if (connector.CurrentValues != null && connector.CurrentValues.TryGetValue("Phase", out var stored))
            {
                if (stored == "R" || stored == "Y" || stored == "B" || stored == "ALL") return stored;
            }

            string edgeKey = GetConnectorKey(connector);
            if (visited.Contains(edgeKey)) return "";
            visited.Add(edgeKey);

            // Prefer the fresh item (outgoing config / properties may have changed
            // after the connector snapshot was taken).
            var srcId = connector.SourceItem?.UniqueID;
            var fresh = (!string.IsNullOrEmpty(srcId))
                ? allItems.FirstOrDefault(i => i.UniqueID == srcId) : null;
            var local = GetLocalOutgoingPhase(connector, fresh ?? connector.SourceItem);
            if (local == "R" || local == "Y" || local == "B" || local == "ALL") return local;
            if (local == "") return "";

            if (string.IsNullOrEmpty(srcId)) return "";
            var incoming = allConnectors.FirstOrDefault(c => c.TargetItem?.UniqueID == srcId && GetConnectorKey(c) != edgeKey);
            if (incoming == null) return "";
            return ResolveUpstreamPhase(incoming, visited, depth + 1);
        }

        private void PropagateOrphanPhases()
        {
            bool changed = true;
            int passes = 0;
            int maxPasses = allConnectors.Count + 5;
            while (changed && passes < maxPasses)
            {
                changed = false;
                passes++;
                foreach (var connector in allConnectors)
                {
                    string cur = "";
                    if (connector.CurrentValues != null && connector.CurrentValues.TryGetValue("Phase", out var v)) cur = v ?? "";
                    if (cur == "R" || cur == "Y" || cur == "B" || cur == "ALL") continue;
                    var resolved = ResolveUpstreamPhase(connector, new HashSet<string>());
                    if (resolved == "R" || resolved == "Y" || resolved == "B" || resolved == "ALL")
                    {
                        if (connector.CurrentValues == null) connector.CurrentValues = new Dictionary<string, string>();
                        connector.CurrentValues["Phase"] = resolved;
                        changed = true;
                    }
                }
            }
        }

        private static bool IsEarthingConnector(Connector c)
        {
            if (c == null) return false;
            if (string.Equals(c.MaterialType, "Earthing", StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(c.SourcePointKey) && c.SourcePointKey.StartsWith("earth", StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(c.TargetPointKey) && c.TargetPointKey.StartsWith("earth", StringComparison.OrdinalIgnoreCase)) return true;
            if (c.SourceItem?.Name is "Earthing" or "Earth Busbar") return true;
            if (c.TargetItem?.Name is "Earthing" or "Earth Busbar") return true;
            return false;
        }

        private void TraceAndCalculateCurrent(Connector connector, float voltage, string phaseType, string inheritedPhase = "", HashSet<string> visited = null)
        {
            if (IsEarthingConnector(connector)) return;
            if (visited == null) visited = new HashSet<string>();
            string edgeKey = GetConnectorKey(connector);
            if (visited.Contains(edgeKey))
            {
                // Cycle detected; prevent infinite recursion
                return;
            }
            visited.Add(edgeKey);

            // Get the target item
            var targetItem = connector.TargetItem;
            
            // Determine the correct voltage to use based on device type
            float currentVoltage = voltage;
            
            // Determine which phase this connector is on
            string phase = inheritedPhase;
            
            // If no inherited phase, determine phase based on source connection
            if (string.IsNullOrEmpty(phase))
            {
                // If the source item is SPN DB, it is single-phase (230V); normalize "ALL" -> R/Y/B
                if (connector.SourceItem != null && connector.SourceItem.Name == "SPN DB")
                {
                    currentVoltage = 230f;

                    var incomingConnectors = allConnectors.Where(c => c.TargetItem == connector.SourceItem).ToList();
                    string inPhase = incomingConnectors.Any() ? incomingConnectors[0].CurrentValues.GetValueOrDefault("Phase", "") : "";
                    if (inPhase != "R" && inPhase != "Y" && inPhase != "B")
                    {
                        inPhase = ParseHtpnPointPhase(incomingConnectors.FirstOrDefault()?.SourcePointKey ?? "");
                    }
                    phase = (inPhase == "R" || inPhase == "Y" || inPhase == "B") ? inPhase : "R";
                }
                // If the source item is HTPN DB, determine the phase based on the connection point
                else if (connector.SourceItem != null && connector.SourceItem.Name.Contains("HTPN"))
                {
                    // For outgoing connections from HTPN DB, use 230V (single phase)
                    currentVoltage = 230f;

                    // Determine phase based on the connection point key
                    string sourcePointKey = connector.SourcePointKey;
                    string parsed = ParseHtpnPointPhase(sourcePointKey);
                    phase = string.IsNullOrEmpty(parsed) ? "R" : parsed; // Default to R phase if not specified
                }
                // For Main Switch and Change Over Switch, determine phase based on Voltage property
                else if (connector.SourceItem != null && 
                        (connector.SourceItem.Name == "Main Switch" || connector.SourceItem.Name == "Change Over Switch"))
                {
                    if (connector.SourceItem.Name == "Change Over Switch")
                    {
                        // Use the centralized handler for Change Over Switch
                        (currentVoltage, phase) = ChangeOverSwitchHandler.DeterminePhaseAndVoltage(connector.SourceItem);
                        
                        // If it's single phase, try to find the phase that feeds this switch
                        if (currentVoltage == 230f)
                        {
                            var incomingConnectors = allConnectors.Where(c => c.TargetItem == connector.SourceItem).ToList();
                            if (incomingConnectors.Any() && incomingConnectors[0].CurrentValues.ContainsKey("Phase"))
                            {
                                phase = incomingConnectors[0].CurrentValues["Phase"];
                            }
                        }
                    }
                    else // Main Switch
                    {
                        // Default to three phase (415V)
                        currentVoltage = 415f;
                        phase = "ALL";
                        
                        // Check if properties exist and contain Voltage information
                        if (connector.SourceItem.Properties != null && 
                            connector.SourceItem.Properties.Any() && 
                            connector.SourceItem.Properties.First().ContainsKey("Voltage"))
                        {
                            string voltageInfo = connector.SourceItem.Properties.First()["Voltage"];
                            
                            // Check if it's single phase (DP)
                            if (voltageInfo.Contains("DP"))
                            {
                                // Single phase - use 230V
                                currentVoltage = 230f;
                                
                                // Try to find the phase that feeds this switch (like SPN DB)
                                var incomingConnectors = allConnectors.Where(c => c.TargetItem == connector.SourceItem).ToList();
                                if (incomingConnectors.Any() && incomingConnectors[0].CurrentValues.ContainsKey("Phase"))
                                {
                                    phase = incomingConnectors[0].CurrentValues["Phase"];
                                }
                                else
                                {
                                    phase = "R"; // Default to R phase if not specified
                                }
                            }
                        }
                    }
                }
                // For VTPN, Cubical Panel, Rising Mains, Transformer, VCB Panel, DG Set: three-phase
                else if (connector.SourceItem != null &&
                         (connector.SourceItem.Name.Contains("VTPN") ||
                          connector.SourceItem.Name.Contains("Cubical Panel") ||
                          connector.SourceItem.Name.Contains("Rising Mains") ||
                          connector.SourceItem.Name.Contains("Transformer") ||
                          connector.SourceItem.Name.Contains("VCB Panel") ||
                          connector.SourceItem.Name == "DG Set"))
                {
                    phase = "ALL";
                }
                else if (connector.SourceItem != null && connector.SourceItem.Name == "UPS")
                {
                    var cfg = connector.SourceItem.Properties?.FirstOrDefault()?.GetValueOrDefault("Phase Configuration", "") ?? "";
                    if (cfg.Contains("3-Ph Out", StringComparison.OrdinalIgnoreCase))
                    {
                        currentVoltage = 415f;
                        phase = "ALL";
                    }
                    else
                    {
                        currentVoltage = 230f;
                        var incomingConnectors = allConnectors.Where(c => c.TargetItem == connector.SourceItem).ToList();
                        var inPhase = incomingConnectors.Any() ? incomingConnectors[0].CurrentValues.GetValueOrDefault("Phase", "") : "";
                        phase = (inPhase == "R" || inPhase == "Y" || inPhase == "B") ? inPhase : "R";
                    }
                }
                // For Source items, determine phase based on the Type property
                else if (connector.SourceItem != null && connector.SourceItem.Name == "Source")
                {  
                    if (connector.SourceItem.Properties != null && connector.SourceItem.Properties.Any())
                    {
                        var props = connector.SourceItem.Properties.First();
                        if (props.ContainsKey("Type") && props["Type"].Contains("3-phase"))
                        {
                            phase = "ALL";
                        }
                        else
                        {
                            phase = "R"; // Default to R phase for single-phase sources
                        }
                    }
                    else
                    {
                        phase = "R"; // Default to R phase if no properties
                    }
                }
                // For MCB, MCCB, and other components, inherit phase from incoming connections if available
                else if (connector.SourceItem != null)
                {
                    // Try to find incoming connections to determine phase
                    var incomingConnectors = allConnectors.Where(c => c.TargetItem == connector.SourceItem).ToList();
                    if (incomingConnectors.Any() && incomingConnectors[0].CurrentValues.ContainsKey("Phase"))
                    {
                        phase = incomingConnectors[0].CurrentValues["Phase"];
                    }
                    else
                    {
                        phase = "R";
                    }
                }
            }
            
            // Store the phase information in the connector CurrentValues
            connector.CurrentValues["Phase"] = phase;
            
            // Check if target is an APFC capacitor bank (branch current from kVAR rating)
            if (targetItem.Name == "APFC Panel" &&
                targetItem.Properties != null &&
                targetItem.Properties.Any())
            {
                string capStr = targetItem.Properties.First().GetValueOrDefault("Capacity", "50 kVAR");
                string capNum = new string(capStr.Where(c => char.IsDigit(c) || c == '.').ToArray());
                if (float.TryParse(capNum, out float kvar) && kvar > 0)
                {
                    float lineVoltage = currentVoltage >= 380f ? currentVoltage : 415f;
                    float capCurrent = (float)(kvar * 1000.0 / (1.7320508 * lineVoltage));
                    connector.CurrentValues["Current"] = $"{capCurrent:F2} A";
                    connector.CurrentValues["R_Current"] = $"{capCurrent:F2} A";
                    connector.CurrentValues["Y_Current"] = $"{capCurrent:F2} A";
                    connector.CurrentValues["B_Current"] = $"{capCurrent:F2} A";
                    CalculateVoltageDropForConnector(connector, capCurrent, lineVoltage);
                }
            }
            // Check if target is a load with power value (or fan/light spec containing wattage like "52W, 1200mm")
            else if (targetItem.Properties != null && 
                targetItem.Properties.Any() && 
                (targetItem.Properties.First().ContainsKey("Power") || targetItem.Properties.First().ContainsKey("Power / Sweep")))
            {
                var pDict = targetItem.Properties.First();
                string powerStr = pDict.GetValueOrDefault("Power / Sweep", "");
                if (string.IsNullOrWhiteSpace(powerStr) || !System.Text.RegularExpressions.Regex.IsMatch(powerStr, @"\d"))
                    powerStr = pDict.GetValueOrDefault("Power", "");
                var pm = System.Text.RegularExpressions.Regex.Match(powerStr, @"(\d+(?:\.\d+)?)");
                if (pm.Success && float.TryParse(pm.Groups[1].Value, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out float power))
                {
                    // Get diversification factor based on load type
                    double diversificationFactor = 1.0; // Default value
                    
                    // Get the load type from the item name
                    string loadType = targetItem.Name;
                    
                    // Apply diversification factor from settings
                    diversificationFactor = ApplicationSettings.GetDiversificationFactor(loadType);
                    
                    // Calculate line current (3-phase balanced I = P/(sqrt(3)*V) when 415V ALL, else I = P/V)
                    bool isThreePhaseBalancedLoad = phase == "ALL" && currentVoltage >= 380f;
                    float current = isThreePhaseBalancedLoad
                        ? (float)(power * diversificationFactor / (1.7320508 * currentVoltage))
                        : (float)(power * diversificationFactor / currentVoltage);
                    
                    // Store current value in connector properties
                    connector.CurrentValues["Current"] = $"{current:F2} A";
                    
                    // Store which phase this load belongs to in the load's properties
                    if (targetItem.Properties.First().ContainsKey("Phase"))
                    {
                        targetItem.Properties.First()["Phase"] = phase;
                    }
                    else
                    {
                        targetItem.Properties.First().Add("Phase", phase);
                    }
                    
                    // Update phase-specific current values
                    if (phase == "R")
                    {
                        connector.CurrentValues["R_Current"] = $"{current:F2} A";
                        connector.CurrentValues["Y_Current"] = "0 A";
                        connector.CurrentValues["B_Current"] = "0 A";
                    }
                    else if (phase == "Y")
                    {
                        connector.CurrentValues["R_Current"] = "0 A";
                        connector.CurrentValues["Y_Current"] = $"{current:F2} A";
                        connector.CurrentValues["B_Current"] = "0 A";
                    }
                    else if (phase == "B")
                    {
                        connector.CurrentValues["R_Current"] = "0 A";
                        connector.CurrentValues["Y_Current"] = "0 A";
                        connector.CurrentValues["B_Current"] = $"{current:F2} A";
                    }
                    else if (phase == "ALL")
                    {
                        float phaseCurrentValue = isThreePhaseBalancedLoad ? current : current / 3;
                        connector.CurrentValues["R_Current"] = $"{phaseCurrentValue:F2} A";
                        connector.CurrentValues["Y_Current"] = $"{phaseCurrentValue:F2} A";
                        connector.CurrentValues["B_Current"] = $"{phaseCurrentValue:F2} A";
                    }
                }
            }
            else if (targetItem.Name == "Portal")
            {
                // Helper to get property value safely
                string GetProp(CanvasItem item, string key) {
                    if (item.Properties != null && item.Properties.Any() && item.Properties.First().ContainsKey(key))
                        return item.Properties.First()[key];
                    return "";
                }

                string dir = GetProp(targetItem, "Direction").ToLower();
                string netId = GetProp(targetItem, "NetId").Trim();

                if (string.IsNullOrEmpty(netId)) return;
                
                // Find counterpart
                var portals = allItems.Where(i => i.Name == "Portal").ToList();
                var sameNet = portals.Where(p => GetProp(p, "NetId").Trim() == netId).ToList();

                // Validation: We expect exactly 2 portals in a pair (IN/OUT agnostic)
                if (sameNet.Count == 2)
                {
                    var counterpart = sameNet.FirstOrDefault(p => p.UniqueID != targetItem.UniqueID);

                    if (counterpart != null)
                    {
                        // Trace from counterpart's outgoing connectors
                        // We filter for connectors where the SOURCE is the counterpart
                        var outConnectors = allConnectors.Where(c => c.SourceItem == counterpart).ToList();
                        
                        float totalCurrent = 0;
                        float rPhaseCurrent = 0;
                        float yPhaseCurrent = 0;
                        float bPhaseCurrent = 0;

                        foreach (var outC in outConnectors)
                        {
                            // Continue trace from the jump point
                            TraceAndCalculateCurrent(outC, currentVoltage, phaseType, phase, visited);

                            // Collect currents
                             if (outC.CurrentValues.ContainsKey("Current"))
                                totalCurrent += float.Parse(outC.CurrentValues["Current"].Split(' ')[0]);
                             if (outC.CurrentValues.ContainsKey("R_Current"))
                                rPhaseCurrent += float.Parse(outC.CurrentValues["R_Current"].Split(' ')[0]);
                             if (outC.CurrentValues.ContainsKey("Y_Current"))
                                yPhaseCurrent += float.Parse(outC.CurrentValues["Y_Current"].Split(' ')[0]);
                             if (outC.CurrentValues.ContainsKey("B_Current"))
                                bPhaseCurrent += float.Parse(outC.CurrentValues["B_Current"].Split(' ')[0]);
                        }

                        // Update THIS incoming connector with the aggregated current
                        connector.CurrentValues["Current"] = $"{totalCurrent:F2} A";
                        connector.CurrentValues["R_Current"] = $"{rPhaseCurrent:F2} A";
                        connector.CurrentValues["Y_Current"] = $"{yPhaseCurrent:F2} A";
                        connector.CurrentValues["B_Current"] = $"{bPhaseCurrent:F2} A";
                    }
                }
            }
            else
            {
                // Find all outgoing power connectors from this item (ignore earthing links)
                var outgoingConnectors = allConnectors.Where(c => c.SourceItem == targetItem && !IsEarthingConnector(c)).ToList();
                
                // If there are outgoing connectors, trace them
                if (outgoingConnectors.Any())
                {
                    float totalCurrent = 0;
                    float rPhaseCurrent = 0;
                    float yPhaseCurrent = 0;
                    float bPhaseCurrent = 0;
                    
                    // For VTPN, we need to handle the three phases
// For VTPN, we need to handle the three phases
                    if (targetItem.Name != null && targetItem.Name.Contains("VTPN"))
                    {
                        // For VTPN, sum up the currents from all phases
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // VTPN outgoing connections use 415V (three phase)
                            // Pass the phase information to the next level
                            TraceAndCalculateCurrent(outConnector, 415f, phaseType, phase, visited);
                            
                            // Add current from this branch
                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }
                            
                            // Add phase-specific currents
                            if (outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                {
                                    rPhaseCurrent += rBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                {
                                    yPhaseCurrent += yBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                {
                                    bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    else if (targetItem.Name != null && targetItem.Name.Contains("Cubical Panel"))
                    {
                        // Cubical Panel Logic: Map Input Section to Output Section
                        int inputSection = 1;
                        string inKey = connector.TargetPointKey ?? "";
                        if (inKey.StartsWith("in"))
                        {
                            int.TryParse(inKey.Substring(2), out inputSection);
                        }

                        foreach (var outConnector in outgoingConnectors)
                        {
                            string outKey = outConnector.SourcePointKey ?? "";
                            int outIndex = -1;
                            if (outKey.StartsWith("out"))
                            {
                                if (int.TryParse(outKey.Substring(3), out int parsedIdx))
                                {
                                    outIndex = parsedIdx - 1; // 1-based to 0-based
                                }
                            }

                            bool belongsToSection = false;
                            if (outIndex >= 0 && targetItem.Outgoing != null && outIndex < targetItem.Outgoing.Count)
                            {
                                var outProp = targetItem.Outgoing[outIndex];
                                if (outProp.ContainsKey("Section"))
                                {
                                    if (int.TryParse(outProp["Section"], out int secId) && secId == inputSection)
                                    {
                                        belongsToSection = true;
                                    }
                                }
                                else if (inputSection == 1) // Default to section 1
                                {
                                    belongsToSection = true;
                                }
                            }

                            if (belongsToSection)
                            {
                                // Determine correct voltage/phase for this outgoing based on its configuration.
                                // This keeps backend analysis aligned with the frontend NetworkAnalyzer.
                                float linkVoltage = 415f;
                                string linkPhase = "ALL";

                                if (outIndex >= 0 && targetItem.Outgoing != null && outIndex < targetItem.Outgoing.Count)
                                {
                                    var outProp = targetItem.Outgoing[outIndex];
                                    string pole = outProp.GetValueOrDefault("Pole", "");
                                    string selectedPhase = outProp.GetValueOrDefault("Phase", "");

                                    // Single-phase outgoings (DP/SP/1P) should be analyzed at 230V on the selected phase.
                                    if (!string.IsNullOrEmpty(pole) &&
                                        (pole.StartsWith("DP", StringComparison.OrdinalIgnoreCase) ||
                                         pole.StartsWith("SP", StringComparison.OrdinalIgnoreCase) ||
                                         pole.StartsWith("1P", StringComparison.OrdinalIgnoreCase)))
                                    {
                                        linkVoltage = 230f;

                                        if (!string.IsNullOrEmpty(selectedPhase))
                                        {
                                            linkPhase = selectedPhase;
                                        }
                                        else
                                        {
                                            // If phase isn't explicitly set, fall back to inherited phase if it's a single phase.
                                            // If inherited is "ALL", default to R.
                                            linkPhase = string.Equals(phase, "ALL", StringComparison.OrdinalIgnoreCase) ? "R" : phase;
                                            if (string.IsNullOrEmpty(linkPhase)) linkPhase = "R";
                                        }
                                    }
                                    else
                                    {
                                        linkVoltage = 415f;
                                        linkPhase = "ALL";
                                    }
                                }

                                TraceAndCalculateCurrent(outConnector, linkVoltage, phaseType, linkPhase, visited);

                                if (outConnector.CurrentValues.ContainsKey("Current"))
                                {
                                    string currentStr = outConnector.CurrentValues["Current"];
                                    if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                    {
                                        totalCurrent += branchCurrent;
                                    }
                                }
                                
                                if (outConnector.CurrentValues.ContainsKey("R_Current"))
                                {
                                    string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                    if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                        rPhaseCurrent += rBranchCurrent;
                                }
                                
                                if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                                {
                                    string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                    if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                        yPhaseCurrent += yBranchCurrent;
                                }
                                
                                if (outConnector.CurrentValues.ContainsKey("B_Current"))
                                {
                                    string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                    if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                        bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    else if (targetItem.Name != null && targetItem.Name == "SPN DB")
                    {
                        // SPN DB is strictly single-phase (230V). If fed from a 3-phase feeder ("ALL"), map to a single phase.
                        string spnPhase = (phase == "R" || phase == "Y" || phase == "B")
                            ? phase
                            : (ParseHtpnPointPhase(connector.SourcePointKey ?? "") is string p && !string.IsNullOrEmpty(p) ? p : "R");
                        phase = spnPhase;
                        connector.CurrentValues["Phase"] = spnPhase;
                        
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // Pass the inherited phase to all outgoing connections
                            TraceAndCalculateCurrent(outConnector, 230f, phaseType, spnPhase, visited);
                            
                            // Add current from this branch
                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }
                            
                            // Add current to the appropriate phase based on the inherited phase
                            if (spnPhase == "R" && outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                {
                                    rPhaseCurrent += rBranchCurrent;
                                }
                            }
                            else if (spnPhase == "Y" && outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                {
                                    yPhaseCurrent += yBranchCurrent;
                                }
                            }
                            else if (spnPhase == "B" && outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                {
                                    bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    else if (targetItem.Name != null && targetItem.Name == "Busbar Chamber")
                    {
                        // Busbar Chamber phase/voltage logic:
                        // - 2-bar: single-phase system, all outgoing inherit incomer phase (R/Y/B), 230V
                        // - 4-bar: outgoing phase per configuration (R/Y/B => 230V, ALL => 415V)
                        string bars = "4";
                        if (targetItem.Properties != null && targetItem.Properties.Any())
                        {
                            bars = targetItem.Properties.First().GetValueOrDefault("Bars", "4") ?? "4";
                        }

                        foreach (var outConnector in outgoingConnectors)
                        {
                            string outKey = outConnector.SourcePointKey ?? "";
                            int outIndex = -1;
                            if (outKey.StartsWith("out", StringComparison.OrdinalIgnoreCase))
                            {
                                // Accept keys like out1 or out1_R etc.
                                var indexPart = outKey.Substring(3).Split('_')[0];
                                if (int.TryParse(indexPart, out int parsedIdx))
                                {
                                    outIndex = parsedIdx - 1;
                                }
                            }

                            float linkVoltage = 415f;
                            string linkPhase = "ALL";

                            if (string.Equals(bars, "2", StringComparison.OrdinalIgnoreCase))
                            {
                                linkVoltage = 230f;
                                linkPhase = phase;
                                if (linkPhase != "R" && linkPhase != "Y" && linkPhase != "B")
                                {
                                    linkPhase = "R";
                                }
                            }
                            else
                            {
                                string configuredPhase = "";
                                if (outIndex >= 0 && targetItem.Outgoing != null && outIndex < targetItem.Outgoing.Count)
                                {
                                    configuredPhase = targetItem.Outgoing[outIndex].GetValueOrDefault("Phase", "") ?? "";
                                }

                                // Default to round-robin if not configured
                                if (string.IsNullOrWhiteSpace(configuredPhase))
                                {
                                    var defaultPhases = new[] { "R", "Y", "B" };
                                    configuredPhase = defaultPhases[Math.Max(outIndex, 0) % 3];
                                }

                                if (string.Equals(configuredPhase, "ALL", StringComparison.OrdinalIgnoreCase))
                                {
                                    linkVoltage = 415f;
                                    linkPhase = "ALL";
                                }
                                else
                                {
                                    linkVoltage = 230f;
                                    if (string.Equals(configuredPhase, "Y", StringComparison.OrdinalIgnoreCase)) linkPhase = "Y";
                                    else if (string.Equals(configuredPhase, "B", StringComparison.OrdinalIgnoreCase)) linkPhase = "B";
                                    else linkPhase = "R";
                                }
                            }

                            TraceAndCalculateCurrent(outConnector, linkVoltage, phaseType, linkPhase, visited);

                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }

                            if (outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                    rPhaseCurrent += rBranchCurrent;
                            }

                            if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                    yPhaseCurrent += yBranchCurrent;
                            }

                            if (outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                    bPhaseCurrent += bBranchCurrent;
                            }
                        }
                    }
                    else if (targetItem.Name != null && targetItem.Name.Contains("HTPN"))
                    {
                        // For HTPN DB, each outgoing connection has its own phase based on the connection point
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // Determine phase based on the connection point key
                            string outPointKey = outConnector.SourcePointKey;
                            string parsedPhase = ParseHtpnPointPhase(outPointKey);
                            string outPhase = string.IsNullOrEmpty(parsedPhase) ? "R" : parsedPhase; // Default
                            
                            // Pass the specific phase to this outgoing connection
                            TraceAndCalculateCurrent(outConnector, 230f, phaseType, outPhase, visited);
                            
                            // Add current from this branch
                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }
                            
                            // Add phase-specific currents
                            if (outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                {
                                    rPhaseCurrent += rBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                {
                                    yPhaseCurrent += yBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                {
                                    bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    // Handle Transformer step-down (11kV HT primary <- 415V LT secondary) & VCB Panel
                    else if (targetItem.Name != null && targetItem.Name.Contains("Transformer"))
                    {
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // Transformer LT secondary is 415V 3-phase
                            TraceAndCalculateCurrent(outConnector, 415f, "3-phase", "ALL", visited);
                            if (outConnector.CurrentValues.ContainsKey("Current") &&
                                float.TryParse(outConnector.CurrentValues["Current"].Split(' ')[0], out float ltBranchCurrent))
                            {
                                totalCurrent += ltBranchCurrent;
                            }
                            if (outConnector.CurrentValues.ContainsKey("R_Current") &&
                                float.TryParse(outConnector.CurrentValues["R_Current"].Split(' ')[0], out float rBranchCurrent))
                                rPhaseCurrent += rBranchCurrent;
                            if (outConnector.CurrentValues.ContainsKey("Y_Current") &&
                                float.TryParse(outConnector.CurrentValues["Y_Current"].Split(' ')[0], out float yBranchCurrent))
                                yPhaseCurrent += yBranchCurrent;
                            if (outConnector.CurrentValues.ContainsKey("B_Current") &&
                                float.TryParse(outConnector.CurrentValues["B_Current"].Split(' ')[0], out float bBranchCurrent))
                                bPhaseCurrent += bBranchCurrent;
                        }

                        // Scale HT incoming side current when upstream voltage >= 3300V (e.g., 11 kV VCB feeder)
                        if (currentVoltage >= 3300f && totalCurrent > 0)
                        {
                            float ratio = 415f / currentVoltage;
                            totalCurrent *= ratio;
                            rPhaseCurrent *= ratio;
                            yPhaseCurrent *= ratio;
                            bPhaseCurrent *= ratio;
                        }
                    }
                    else if (targetItem.Name != null && targetItem.Name.Contains("Rising Mains"))
                    {
                        foreach (var outConnector in outgoingConnectors)
                        {
                            float tapVoltage = 415f;
                            string tapPhase = "ALL";
                            string pole = targetItem.Properties?.FirstOrDefault()?.GetValueOrDefault("Pole", "") ?? "";
                            if (pole.StartsWith("SP", StringComparison.OrdinalIgnoreCase) || pole.StartsWith("DP", StringComparison.OrdinalIgnoreCase))
                            {
                                tapVoltage = 230f;
                                tapPhase = string.IsNullOrEmpty(phase) || phase == "ALL" ? "R" : phase;
                            }
                            TraceAndCalculateCurrent(outConnector, tapVoltage, phaseType, tapPhase, visited);

                            if (outConnector.CurrentValues.ContainsKey("Current") &&
                                float.TryParse(outConnector.CurrentValues["Current"].Split(' ')[0], out float branchCurrent))
                                totalCurrent += branchCurrent;
                            if (outConnector.CurrentValues.ContainsKey("R_Current") &&
                                float.TryParse(outConnector.CurrentValues["R_Current"].Split(' ')[0], out float rBranchCurrent))
                                rPhaseCurrent += rBranchCurrent;
                            if (outConnector.CurrentValues.ContainsKey("Y_Current") &&
                                float.TryParse(outConnector.CurrentValues["Y_Current"].Split(' ')[0], out float yBranchCurrent))
                                yPhaseCurrent += yBranchCurrent;
                            if (outConnector.CurrentValues.ContainsKey("B_Current") &&
                                float.TryParse(outConnector.CurrentValues["B_Current"].Split(' ')[0], out float bBranchCurrent))
                                bPhaseCurrent += bBranchCurrent;
                        }
                    }
                    // Handle Main Switch and Change Over Switch
                    else if (targetItem.Name != null && 
                            (targetItem.Name == "Main Switch" || targetItem.Name == "Change Over Switch"))
                    {
                        // Declare variables at the beginning of the block for scope
                        bool isSinglePhase = false;
                        string switchPhase = phase; // Inherit phase from incoming connection
                        float switchVoltage = currentVoltage;
                        
                        if (targetItem.Name == "Change Over Switch")
                        {
                            // Use the centralized handler for Change Over Switch
                            (switchVoltage, switchPhase) = ChangeOverSwitchHandler.DeterminePhaseAndVoltage(targetItem);
                            
                            // Determine if it's single phase
                            isSinglePhase = (switchVoltage == 230f);
                        }
                        else // Main Switch
                        {
                            // Check properties to determine phase type
                            if (targetItem.Properties != null && 
                                targetItem.Properties.Any() && 
                                targetItem.Properties.First().ContainsKey("Voltage"))
                            {
                                string voltageInfo = targetItem.Properties.First()["Voltage"];
                                if (voltageInfo.Contains("DP"))
                                {
                                    isSinglePhase = true;
                                    switchVoltage = 230f;
                                }
                                else
                                {
                                    // Three phase
                                    switchVoltage = 415f;
                                    switchPhase = "ALL";
                                }
                            }
                        }
                        
                        // Process outgoing connections
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // Pass the appropriate voltage and phase
                            TraceAndCalculateCurrent(outConnector, switchVoltage, phaseType, switchPhase, visited);
                            
                            // Add current from this branch
                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }
                            
                            // Add phase-specific currents
                            if (outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                {
                                    rPhaseCurrent += rBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                {
                                    yPhaseCurrent += yBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                {
                                    bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    else if (targetItem.Name == "UPS")
                    {
                        string cfg = targetItem.Properties?.FirstOrDefault()?.GetValueOrDefault("Phase Configuration", "") ?? "";
                        bool threePhOut = cfg.Contains("3-Ph Out", StringComparison.OrdinalIgnoreCase);
                        float outV = threePhOut ? 415f : 230f;
                        string outPhase = threePhOut ? "ALL" : (string.IsNullOrEmpty(phase) || phase == "ALL" ? "R" : phase);
                        float scale = (currentVoltage > 0 && outV != currentVoltage) ? (outV / currentVoltage) : 1f;

                        foreach (var outConnector in outgoingConnectors)
                        {
                            TraceAndCalculateCurrent(outConnector, outV, threePhOut ? "3-phase" : "1-phase", outPhase, visited);

                            if (outConnector.CurrentValues.ContainsKey("Current") &&
                                float.TryParse(outConnector.CurrentValues["Current"].Split(' ')[0], out float branchCurrent))
                                totalCurrent += branchCurrent * scale;
                            if (outConnector.CurrentValues.ContainsKey("R_Current") &&
                                float.TryParse(outConnector.CurrentValues["R_Current"].Split(' ')[0], out float rBranchCurrent))
                                rPhaseCurrent += rBranchCurrent * scale;
                            if (outConnector.CurrentValues.ContainsKey("Y_Current") &&
                                float.TryParse(outConnector.CurrentValues["Y_Current"].Split(' ')[0], out float yBranchCurrent))
                                yPhaseCurrent += yBranchCurrent * scale;
                            if (outConnector.CurrentValues.ContainsKey("B_Current") &&
                                float.TryParse(outConnector.CurrentValues["B_Current"].Split(' ')[0], out float bBranchCurrent))
                                bPhaseCurrent += bBranchCurrent * scale;
                        }
                    }
                    else
                    {
                        // Handle any other type of component not specifically handled above
                        // Pass the inherited phase to all outgoing connections
                        foreach (var outConnector in outgoingConnectors)
                        {
                            // Pass the phase to this outgoing connection
                            TraceAndCalculateCurrent(outConnector, currentVoltage, phaseType, phase, visited);
                            
                            // Add current from this branch
                            if (outConnector.CurrentValues.ContainsKey("Current"))
                            {
                                string currentStr = outConnector.CurrentValues["Current"];
                                if (float.TryParse(currentStr.Split(' ')[0], out float branchCurrent))
                                {
                                    totalCurrent += branchCurrent;
                                }
                            }
                            
                            // Add phase-specific currents
                            if (outConnector.CurrentValues.ContainsKey("R_Current"))
                            {
                                string rCurrentStr = outConnector.CurrentValues["R_Current"];
                                if (float.TryParse(rCurrentStr.Split(' ')[0], out float rBranchCurrent))
                                {
                                    rPhaseCurrent += rBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("Y_Current"))
                            {
                                string yCurrentStr = outConnector.CurrentValues["Y_Current"];
                                if (float.TryParse(yCurrentStr.Split(' ')[0], out float yBranchCurrent))
                                {
                                    yPhaseCurrent += yBranchCurrent;
                                }
                            }
                            
                            if (outConnector.CurrentValues.ContainsKey("B_Current"))
                            {
                                string bCurrentStr = outConnector.CurrentValues["B_Current"];
                                if (float.TryParse(bCurrentStr.Split(' ')[0], out float bBranchCurrent))
                                {
                                    bPhaseCurrent += bBranchCurrent;
                                }
                            }
                        }
                    }
                    
                    // Set current for this connector
                    connector.CurrentValues["Current"] = $"{totalCurrent:F2} A";
                    
                    // Set phase-specific currents
                    connector.CurrentValues["R_Current"] = $"{rPhaseCurrent:F2} A";
                    connector.CurrentValues["Y_Current"] = $"{yPhaseCurrent:F2} A";
                    connector.CurrentValues["B_Current"] = $"{bPhaseCurrent:F2} A";

                    // Calculate Voltage Drop
                    CalculateVoltageDropForConnector(connector, totalCurrent, currentVoltage);
                }
            }
        }

        private void CalculateVoltageDropForConnector(Connector connector, float current, float systemVoltage)
        {
            if (IsEarthingConnector(connector) || connector.Properties == null || !connector.Properties.Any() || connector.Length <= 0)
                return;

            try
            {
                // Extract properties
                string conductor = connector.Properties.ContainsKey("Material") ? connector.Properties["Material"] : 
                                  (connector.Properties.ContainsKey("Conductor") ? connector.Properties["Conductor"] : "Copper");
                
                string sizeStr = connector.Properties.ContainsKey("Size") ? connector.Properties["Size"] : "0";
                // Remove "sq.mm" or other suffixes if present
                sizeStr = new string(sizeStr.Where(c => char.IsDigit(c) || c == '.').ToArray());
                double size = double.TryParse(sizeStr, out double s) ? s : 0;

                string coreCategory = connector.Properties.ContainsKey("Core") ? connector.Properties["Core"] : "Twin Core";
                
                bool isWire = connector.MaterialType == "Wiring";

                if (size > 0)
                {
                    double voltageDrop = 0;
                    if (isWire)
                    {
                        voltageDrop = VoltageDropCalculator.CalculateWireVoltageDrop(conductor, size, current, connector.Length);
                    }
                    else
                    {
                        voltageDrop = VoltageDropCalculator.CalculateCableVoltageDrop(conductor, coreCategory, size, current, connector.Length);
                    }

                    connector.CurrentValues["VoltageDrop"] = $"{voltageDrop:F3} V";
                    
                    bool isCompliant = VoltageDropCalculator.CheckVoltageDropCompliance(
                        conductor, size, current, connector.Length, -1, systemVoltage, isWire, coreCategory);
                    
                    connector.CurrentValues["VoltageDropCompliant"] = isCompliant.ToString();
                    connector.CurrentValues["VoltageDropPercent"] = $"{(voltageDrop / systemVoltage * 100):F2}%";
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error calculating voltage drop: {ex.Message}");
            }
        }

        private string GetConnectorKey(Connector c)
        {
            var sId = c.SourceItem?.UniqueID ?? "null";
            var tId = c.TargetItem?.UniqueID ?? "null";
            var sKey = c.SourcePointKey ?? "";
            var tKey = c.TargetPointKey ?? "";
            return $"{sId}:{sKey}->{tId}:{tKey}";
        }

        /// <summary>
        /// Applies IS 3961 / IS 732:2019 ambient temperature and grouping derating factors to base cable/wire ampacity.
        /// </summary>
        public static double ApplyDeratingFactor(
            double baseAmpacity,
            double ambientTempC = 40.0,
            int groupedCircuits = 1,
            bool laidInGround = false)
        {
            if (baseAmpacity <= 0) return 0;

            // Ambient temperature correction factors relative to 30 C air / 30 C ground
            double kTemp = laidInGround
                ? (ambientTempC <= 25 ? 1.04 : ambientTempC <= 30 ? 1.00 : ambientTempC <= 35 ? 0.96 : ambientTempC <= 40 ? 0.91 : 0.85)
                : (ambientTempC <= 30 ? 1.00 : ambientTempC <= 35 ? 0.94 : ambientTempC <= 40 ? 0.87 : ambientTempC <= 45 ? 0.79 : 0.71);

            // Grouping factor (IS 732 Table / BS 7671 bunched in conduit or tray)
            double kGroup = groupedCircuits <= 1 ? 1.00
                : groupedCircuits == 2 ? 0.80
                : groupedCircuits == 3 ? 0.70
                : groupedCircuits == 4 ? 0.65
                : groupedCircuits == 5 ? 0.60
                : 0.57;

            return Math.Round(baseAmpacity * kTemp * kGroup, 2);
        }

        /// <summary>
        /// Audits the analyzed network against CPWD DSR 2025 / IS 732:2019 / CEA Safety Regulations.
        /// </summary>
        public List<string> RunCpwdComplianceAudit()
        {
            var findings = new List<string>();

            // 1. Check Distribution Boards for 30 mA RCCB / ELCB incomer compliance
            foreach (var db in allItems.Where(i => i.Name == "SPN DB" || i.Name == "HTPN"))
            {
                string incomerText = "";
                if (db.Incomer != null)
                {
                    incomerText = string.Join(" ", db.Incomer.Values.Where(v => !string.IsNullOrWhiteSpace(v)));
                }
                if (!incomerText.Contains("RCCB", StringComparison.OrdinalIgnoreCase) &&
                    !incomerText.Contains("RCBO", StringComparison.OrdinalIgnoreCase) &&
                    !incomerText.Contains("ELCB", StringComparison.OrdinalIgnoreCase))
                {
                    findings.Add($"[IS 732 / CEA] {db.Name} ({db.UniqueID}) lacks 30 mA RCCB/RCBO earth leakage protection on incomer.");
                }
            }

            // 2. Check 3-phase balance (< 15% phase unbalance on VTPN / HTPN / Cubical Panel incoming feeders)
            foreach (var conn in allConnectors)
            {
                if (conn.CurrentValues == null) continue;
                string phase = conn.CurrentValues.GetValueOrDefault("Phase", "");
                if (!string.Equals(phase, "ALL", StringComparison.OrdinalIgnoreCase)) continue;

                static double ParseAmps(string raw)
                {
                    if (string.IsNullOrWhiteSpace(raw)) return 0;
                    var parts = raw.Split(' ');
                    return double.TryParse(parts[0], out var val) ? val : 0;
                }

                double r = ParseAmps(conn.CurrentValues.GetValueOrDefault("R_Current", "0"));
                double y = ParseAmps(conn.CurrentValues.GetValueOrDefault("Y_Current", "0"));
                double b = ParseAmps(conn.CurrentValues.GetValueOrDefault("B_Current", "0"));
                double maxP = Math.Max(r, Math.Max(y, b));
                double minP = Math.Min(r, Math.Min(y, b));
                if (maxP > 5.0 && ((maxP - minP) / maxP) > 0.15)
                {
                    double unbalancePct = (maxP - minP) / maxP * 100.0;
                    findings.Add($"[CPWD Balance] Feeder {conn.SourceItem?.Name} -> {conn.TargetItem?.Name} has {unbalancePct:F1}% R/Y/B phase unbalance (R={r:F1}A, Y={y:F1}A, B={b:F1}A).");
                }
            }

            // 3. Check connector voltage drop against IS 732:2019 target category (3% lighting vs 5% power)
            foreach (var conn in allConnectors)
            {
                if (conn.CurrentValues == null) continue;
                if (!conn.CurrentValues.TryGetValue("VoltageDropPercent", out var vdPctStr)) continue;
                string clean = new string(vdPctStr.Where(c => char.IsDigit(c) || c == '.').ToArray());
                if (double.TryParse(clean, out double vdPct))
                {
                    double limit = VoltageDropCalculator.GetAllowedVoltageDropPercentage(conn.TargetItem);
                    if (vdPct > limit)
                    {
                        findings.Add($"[IS 732 VD] Segment {conn.SourceItem?.Name} -> {conn.TargetItem?.Name} VD {vdPct:F2}% exceeds {limit:F1}% limit.");
                    }
                }
            }

            // 4. Flag legacy WB PWD "Avg. 5A Switch Board" items
            int legacySb = allItems.Count(i => i.Name == "Avg. 5A Switch Board");
            if (legacySb > 0)
            {
                findings.Add($"[Migration] Found {legacySb} legacy 'Avg. 5A Switch Board' item(s); replace with CPWD DSR Ch.1 Point Wiring + 6A/16A modular switch boxes.");
            }

            return findings;
        }
    }
}
