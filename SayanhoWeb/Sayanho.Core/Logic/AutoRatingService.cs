using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Sayanho.Core.Models;

namespace Sayanho.Core.Logic
{
    public class AutoRatingService
    {
        private List<CanvasItem> allItems;
        private List<Connector> allConnectors;
        private NetworkAnalyzer networkAnalyzer;
        private Dictionary<CanvasItem, double> maxCurrentPerItem;
        private Dictionary<string, Dictionary<string, SortedDictionary<double, int>>> cableCapacityTables;
        private Dictionary<double, int> wireCapacityTable;
        private List<string> _processLogs = new List<string>();

        private void LogProcess(string message)
        {
            _processLogs.Add(message);
            // Also log to console for debugging
            // Console.WriteLine(message); 
        }

        public (List<CanvasSheet> Sheets, string Log, bool Success) ExecuteAutoRating()
        {
            _processLogs.Clear();
            try
            {
                // Validate path existence first
                if (!HasValidSourceToLoadPath())
                {
                    LogProcess("Error: No valid path found from Source to Load.");
                    return (new List<CanvasSheet>(), string.Join("\n", _processLogs), false);
                }

                AutoSetRatings();
                
                // Re-construct the sheets list with the modified items
                // Note: The items are modified in-place within allItems/allConnectors, 
                // which are references to the objects inside the original sheets dict.
                // We need to return the modified sheets structure.
                
                // (Since we modified the objects in place, the 'sheets' passed in constructor are already updated.
                // However, we need to make sure we return *that* list.)
                // But wait, the constructor didn't store the list of sheets, it flattened them into valid lists.
                // We should store the sheets reference in the class or just rely on the fact that caller has them?
                // The caller (API controller) instantiates this service. We need to be able to return the modified sheets.
                // Ah, the controller doesn't get the modified sheets back easily unless we stored them.
                
                return (_sheets, string.Join("\n", _processLogs), true);
            }
            catch (Exception ex)
            {
                LogProcess($"CRITICAL ERROR: {ex.Message}");
                LogProcess(ex.StackTrace);
                return (new List<CanvasSheet>(), string.Join("\n", _processLogs), false);
            }
        }

        private List<CanvasSheet> _sheets;

        public AutoRatingService(List<CanvasSheet> sheets)
        {
            _sheets = sheets;
            allItems = new List<CanvasItem>();
            allConnectors = new List<Connector>();
            maxCurrentPerItem = new Dictionary<CanvasItem, double>();

            // Collect items and connectors from all sheets
            foreach (var sheet in sheets)
            {
                allItems.AddRange(sheet.CanvasItems);
                allConnectors.AddRange(sheet.StoredConnectors);
            }

            // Reconstruct SourceItem and TargetItem references in connectors
            // (they might be null due to ReferenceHandler.IgnoreCycles during JSON deserialization)
            ReconstructConnectorReferences();

            networkAnalyzer = new NetworkAnalyzer(sheets);
            
            // Load cable capacity tables for cable auto-rating
            cableCapacityTables = DatabaseLoader.LoadCableCapacityTables();
            
            // Load wire capacity table for wire auto-rating
            wireCapacityTable = DatabaseLoader.LoadWireCapacityTable();
        }

        /// <summary>
        /// Reconstructs SourceItem and TargetItem references in connectors after JSON deserialization
        /// </summary>
        private void ReconstructConnectorReferences()
        {
            // Create a lookup dictionary for items by UniqueID
            var itemLookup = new Dictionary<string, CanvasItem>();
            foreach (var item in allItems)
            {
                if (string.IsNullOrWhiteSpace(item.UniqueID))
                {
                    item.UniqueID = Guid.NewGuid().ToString();
                }
                itemLookup[item.UniqueID] = item;
            }

            // Reconstruct references for each connector using the item IDs
            int reconstructed = 0;
            foreach (var connector in allConnectors)
            {
                bool wasNull = connector.SourceItem == null || connector.TargetItem == null;
                
                // Reconstruct SourceItem if null and we have an ID
                if (connector.SourceItem == null && !string.IsNullOrEmpty(connector.SourceItemId))
                {
                    if (itemLookup.ContainsKey(connector.SourceItemId))
                    {
                        connector.SourceItem = itemLookup[connector.SourceItemId];
                    }
                }

                // Reconstruct TargetItem if null and we have an ID
                if (connector.TargetItem == null && !string.IsNullOrEmpty(connector.TargetItemId))
                {
                    if (itemLookup.ContainsKey(connector.TargetItemId))
                    {
                        connector.TargetItem = itemLookup[connector.TargetItemId];
                    }
                }
                
                if (wasNull && connector.SourceItem != null && connector.TargetItem != null)
                {
                    reconstructed++;
                }
            }
            
            // Count how many connectors have valid references
            int validReferences = allConnectors.Count(c => c.SourceItem != null && c.TargetItem != null);
            Console.WriteLine($"Debug: Reconstructed {reconstructed} connectors, {validReferences}/{allConnectors.Count} have valid references");
        }


        /// <summary>
        /// Main method to automatically set ratings for all electrical components
        /// </summary>
        /// <summary>
        /// Main method to automatically set ratings for all electrical components
        /// </summary>
        public void AutoSetRatings()
        {
            try
            {
                // Validate prerequisites
                if (!ValidatePrerequisites())
                {
                    throw new InvalidOperationException("Prerequisites not met for auto-rating");
                }

                LogProcess("Starting auto-rating process...");

                // Step 1: Analyze network to get current flows
                LogProcess("Step 1: Analyzing electrical network...");
                networkAnalyzer.AnalyzeNetwork();

                // Step 2: Calculate maximum current for each component
                LogProcess("Step 2: Calculating maximum currents...");
                CalculateMaxCurrentPerComponent();

                // Step 3: Apply downstream-to-upstream logic
                LogProcess("Step 3: Applying downstream-to-upstream rating logic...");
                ApplyDownstreamToUpstreamRating();

                // Step 4: Apply cable and wire auto-rating (PASS 1)
                LogProcess("Step 4: Applying cable and wire auto-rating (Pass 1)...");
                SetCableAndWireRatings();

                // Step 5: Cumulative Voltage Drop Analysis
                if (ApplicationSettings.Instance.VoltageDropEnabled)
                {
                    LogProcess("Step 5: Cumulative Voltage Drop Analysis...");
                    
                    // Discover all paths from Source to Loads
                    DiscoverVoltagePaths();
                    
                    // Print detailed report for debugging
                    PrintCumulativeVDReport();
                    
                    // Step 6: Iterative approach - if violations exist, try to upsize cables until compliant or max iterations reached
                    if (HasVoltageDropViolation())
                    {
                        LogProcess("Step 6: Re-sizing cables on non-compliant paths (Iterative)...");
                        
                        int maxIterations = 10;
                        int currentIteration = 0;
                        bool violationExists = true;

                        while (violationExists && currentIteration < maxIterations)
                        {
                            currentIteration++;
                            LogProcess($"--- Upsizing Iteration {currentIteration}/{maxIterations} ---");

                            // Get connectors on non-compliant paths
                            var nonCompliantConnectors = GetConnectorsOnNonCompliantPaths();
                            LogProcess($"Found {nonCompliantConnectors.Count} connector(s) on non-compliant paths");
                            
                            if (nonCompliantConnectors.Count == 0)
                            {
                                break; // Should not happen if violationExists is true, but safety check
                            }

                            // Try to upsize cables on non-compliant paths
                            int upsizedCount = 0;
                            foreach (var connector in nonCompliantConnectors)
                            {
                                if (TryUpsizeCableForCumulativeVD(connector))
                                {
                                    upsizedCount++;
                                }
                            }
                            
                            LogProcess($"Upsized {upsizedCount} connector(s) in this iteration");

                            if (upsizedCount == 0)
                            {
                                LogProcess("No further upsizing possible (max size reached or no suitable options).");
                                break;
                            }
                            
                            // Re-analyze paths after upsizing
                            DiscoverVoltagePaths();
                            violationExists = HasVoltageDropViolation();
                            
                            if (violationExists)
                            {
                                LogProcess($"Iteration {currentIteration} complete. Violations still exist.");
                            }
                            else
                            {
                                LogProcess($"Iteration {currentIteration} complete. All paths compliant!");
                            }
                        }
                        
                        LogProcess("Final Cumulative Voltage Drop Report:");
                        PrintCumulativeVDReport();
                        
                        if (HasVoltageDropViolation())
                        {
                            LogProcess("⚠ WARNING: Some paths still exceed voltage drop limits after maximum upsizing attempts!");
                        }
                        else
                        {
                            LogProcess("✓ All paths are now within voltage drop limits.");
                        }
                    }
                    else
                    {
                        LogProcess("✓ All paths are within voltage drop limits.");
                    }
                }
                else
                {
                    LogProcess("Step 5: Voltage Drop check is disabled in settings, skipping cumulative VD analysis.");
                }

                // Step 7: CPWD DSR 2025 / IS 732 Compliance Audit
                var auditFindings = networkAnalyzer.RunCpwdComplianceAudit();
                if (auditFindings.Any())
                {
                    LogProcess($"CPWD Compliance Audit ({auditFindings.Count} advisories):");
                    foreach (var finding in auditFindings)
                    {
                        LogProcess($"  ! {finding}");
                    }
                }
                else
                {
                    LogProcess("CPWD Compliance Audit: 0 issues detected.");
                }

                LogProcess("Auto-rating completed successfully.");
            }
            catch (Exception ex)
            {
                LogProcess($"Error in auto-rating: {ex.Message}");
                throw;
            }
        }

        /// <summary>
        /// Validate prerequisites for auto-rating
        /// </summary>
        private bool ValidatePrerequisites()
        {
            // Check if we have electrical components
            var electricalComponents = allItems.Where(IsElectricalComponent).ToList();
            if (!electricalComponents.Any())
            {
                Console.WriteLine("Warning: No electrical components found for auto-rating");
                return false;
            }

            // Check if we have connectors
            if (!allConnectors.Any())
            {
                Console.WriteLine("Warning: No connectors found for network analysis");
                return false;
            }

            // Check if database data is available
            try
            {
                var testData = DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB", 2);
                if (!testData.Properties.Any())
                {
                    Console.WriteLine("Warning: Database schedule data not available");
                    return false;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Warning: Cannot access database schedule data: {ex.Message}");
                return false;
            }

            LogProcess($"Prerequisites validated: {electricalComponents.Count} electrical components, {allConnectors.Count} connectors");
            return true;
        }

        private bool HasValidSourceToLoadPath()
        {
            LogProcess("Validating network paths...");
            // Use the CalculateNetwork logic to trace paths
            // We can reuse DiscoverVoltagePaths logic but just check if ANY path is found
            
            var sources = allItems.Where(i => i.Name == "Source").ToList();
            if (!sources.Any())
            {
                sources = allItems.Where(i =>
                    (i.Name == "VCB Panel" || i.Name == "Transformer" || i.Name == "DG Set") &&
                    !allConnectors.Any(c => c.TargetItem == i)
                ).ToList();
            }
            if (!sources.Any())
            {
                 LogProcess("Validation Failed: No 'Source' item found.");
                 return false;
            }

            // Simple check: do we have any connected loads?
            // A more robust check runs the full path discovery.
            
            // Let's run a quick path discovery based on VoltageDropCalculator logic
            // We can't easily reuse the private method DiscoverVoltagePaths inside the check without refactoring,
            // but we can call it if strict check is needed.
            // However, VoltageDropCalculator is separate or mixed here? 
            // It seems implemented INSIDE this class in the provided file (based on previous logs showing "Step 5").
            // Wait, checks file structure... yes, VoltageDropCalculator logic seems embedded or copied?
            // Actually, based on the file view, there is a separate VoltageDropCalculator.cs file in the directory list.
            // But the code I viewed has `DiscoverVoltagePaths` call inside `AutoSetRatings`.
            // Let's check if `DiscoverVoltagePaths` is defined in this file.
            
            // Assuming DiscoverVoltagePaths is defined in this file (as it's called in line 139), 
            // we can try to use standard BFS/DFS to check connectivity.
            
            // For now, let's assume if network analysis worked, we have connectivity? 
            // No, network analysis just calculates currents.
            
            // Let's implement a simple BFS from Source
            var visited = new HashSet<CanvasItem>();
            var queue = new Queue<CanvasItem>(sources);
            bool loadFound = false;
            
            while(queue.Count > 0)
            {
                var current = queue.Dequeue();
                if (visited.Contains(current)) continue;
                visited.Add(current);
                
                if (current.Name.Contains("Load") || (current.Properties?.Any(p => p.ContainsKey("Power")) == true && current.Name != "Source"))
                {
                    loadFound = true;
                    // We found at least one load reachable from source
                    // Keep searching to validate *all*? No, requirement is "valid path from source to load".
                    // If at least one exists, we are good to go? User said "if there is no total path".
                    break;
                }
                
                // Find outgoing
                var outgoing = allConnectors.Where(c => c.SourceItem == current).Select(c => c.TargetItem).Where(i => i != null);
                foreach(var next in outgoing)
                {
                    if (!visited.Contains(next)) queue.Enqueue(next);
                }
            }
            
            if (!loadFound)
            {
                LogProcess("Validation Failed: No valid path found from any Source to any Load.");
                return false;
            }
            
            LogProcess("Network path validation successful.");
            return true;
        }

        /// <summary>
        /// Calculate the maximum current flowing through each electrical component
        /// </summary>
        private void CalculateMaxCurrentPerComponent()
        {
            foreach (var item in allItems)
            {
                if (!IsElectricalComponent(item))
                    continue;

                double maxCurrent = 0;

                // For Busbar Chamber, calculate total outgoing current per phase and take worst-case line current
                if (item.Name.Contains("Busbar Chamber"))
                {
                    double rSum = 0, ySum = 0, bSum = 0, fallbackSum = 0;
                    var outgoingConnectors = allConnectors.Where(c => c.SourceItem == item && !IsEarthingConnector(c)).ToList();
                    foreach (var connector in outgoingConnectors)
                    {
                        if (connector.CurrentValues != null)
                        {
                            double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                            double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                            double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                            rSum += rCurrent;
                            ySum += yCurrent;
                            bSum += bCurrent;
                            if (rCurrent <= 0 && yCurrent <= 0 && bCurrent <= 0)
                                fallbackSum += ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                        }
                    }
                    double outMax = Math.Max(rSum, Math.Max(ySum, bSum));
                    if (outMax <= 0) outMax = fallbackSum;
                    double inMax = 0;
                    foreach (var connector in allConnectors.Where(c => c.TargetItem == item && !IsEarthingConnector(c)))
                    {
                        if (connector.CurrentValues != null)
                        {
                            double cMax = Math.Max(
                                ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A")),
                                Math.Max(ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A")),
                                         ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"))));
                            if (cMax <= 0) cMax = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                            inMax = Math.Max(inMax, cMax);
                        }
                    }
                    maxCurrent = Math.Max(outMax, inMax);
                }
                // For distribution boards (VTPN, HTPN, SPN DB), calculate total incoming current
                else if (item.Name.Contains("VTPN") || item.Name.Contains("HTPN") || item.Name.Contains("SPN DB"))
                {
                    // Get incoming connectors (where this item is the target)
                    var incomingConnectors = allConnectors.Where(c => c.TargetItem == item).ToList();
                    
                    foreach (var connector in incomingConnectors)
                    {
                        if (connector.CurrentValues != null)
                        {
                            // Get maximum current from all phases
                            double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                            double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                            double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));

                            double connectorMaxCurrent = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                            if (connectorMaxCurrent <= 0)
                                connectorMaxCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                            maxCurrent = Math.Max(maxCurrent, connectorMaxCurrent);
                        }
                    }
                }
                else
                {
                    // For other components (Main Switch, Change Over Switch, Transformer, VCB Panel), use all connected connectors
                    var connectedConnectors = allConnectors.Where(c => 
                        c.SourceItem == item || c.TargetItem == item).ToList();

                    foreach (var connector in connectedConnectors)
                    {
                        if (connector.CurrentValues != null)
                        {
                            // Get maximum current from all phases
                            double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                            double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                            double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));

                            double connectorMaxCurrent = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                            if (connectorMaxCurrent <= 0)
                                connectorMaxCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                            maxCurrent = Math.Max(maxCurrent, connectorMaxCurrent);
                        }
                    }
                }

                maxCurrentPerItem[item] = maxCurrent;
                Console.WriteLine($"Component {item.Name}: Max Current = {maxCurrent:F2} A");
            }
        }

        /// <summary>
        /// Apply downstream-to-upstream rating logic
        /// </summary>
        private void ApplyDownstreamToUpstreamRating()
        {
            // Process components in strict downstream-to-upstream order without double-matching Switch items
            var processOrder = new[]
            {
                new[] { "Load" },
                new[] { "MCB", "MCCB", "RCCB" },
                new[] { "SPN DB", "HTPN" },
                new[] { "Busbar Chamber" },
                new[] { "VTPN", "Cubical Panel", "LT Cubical Panel", "Rising Mains" },
                new[] { "Main Switch", "Change Over Switch", "Transformer", "VCB Panel" }
            };

            var processedItems = new HashSet<CanvasItem>();
            foreach (var componentGroup in processOrder)
            {
                var componentsToProcess = allItems.Where(item =>
                    !processedItems.Contains(item) &&
                    componentGroup.Any(type => item.Name != null && item.Name.Contains(type, StringComparison.OrdinalIgnoreCase))).ToList();

                foreach (var component in componentsToProcess)
                {
                    processedItems.Add(component);
                    SetOptimalRating(component);
                }
            }
        }

        /// <summary>
        /// Set optimal rating for a specific component
        /// </summary>
        private void SetOptimalRating(CanvasItem component)
        {
            // For Cubical Panel, we calculate current internally per section, so we don't strictly require maxCurrentPerItem
            if (!component.Name.Contains("Cubical Panel") && !maxCurrentPerItem.ContainsKey(component))
                return;

            double requiredCurrent = maxCurrentPerItem.ContainsKey(component) ? maxCurrentPerItem[component] : 0;
            
            // For distribution boards, use the actual incoming current
            // For main switches and change over switches, consider downstream requirements
            double totalRequiredCurrent = requiredCurrent;
            
            if (component.Name != null && (component.Name.Contains("Main Switch") || component.Name.Contains("Change Over Switch")))
            {
                // For main switches, also consider downstream load requirement
                double downstreamCurrent = CalculateDownstreamCurrent(component);
                totalRequiredCurrent = Math.Max(requiredCurrent, downstreamCurrent);
            }
            
            // Get safety margin from user settings (percentage value)
            double safetyMarginPercentage = ApplicationSettings.Instance.SafetyMarginPercentage;
            double safetyMargin = 1 + (safetyMarginPercentage / 100);
            double minimumRating = totalRequiredCurrent * safetyMargin;

            try
            {
                if (component.Name.Contains("VTPN"))
                {
                    SetVTPNRating(component, minimumRating);
                }
                else if (component.Name.Contains("Cubical Panel"))
                {
                    SetCubicalPanelRating(component, safetyMargin);
                }
                else if (component.Name.Contains("Busbar Chamber"))
                {
                    SetBusbarChamberRating(component, minimumRating);
                }
                else if (component.Name.Contains("HTPN"))
                {
                    SetHTPNRating(component, minimumRating);
                }
                else if (component.Name.Contains("SPN DB"))
                {
                    SetSPNDBRating(component, minimumRating);
                }
                else if (component.Name.Contains("Main Switch"))
                {
                    SetMainSwitchRating(component, minimumRating);
                }
                else if (component.Name.Contains("Change Over Switch"))
                {
                    SetChangeOverSwitchRating(component, minimumRating);
                }
                else if (component.Name.Contains("Transformer"))
                {
                    SetTransformerRating(component, minimumRating);
                }
                else if (component.Name.Contains("VCB Panel"))
                {
                    SetVcbPanelRating(component, minimumRating);
                }
                else if (component.Name.Contains("MCCB"))
                {
                    SetGenericSwitchgearRating(component, "MCCB", minimumRating);
                }
                else if (component.Name.Contains("RCCB"))
                {
                    SetGenericSwitchgearRating(component, "RCCB", minimumRating);
                }
                else if (component.Name.Contains("Rising Mains"))
                {
                    SetGenericSwitchgearRating(component, "Rising Mains", minimumRating);
                }

                if (component.Name.Contains("Main Switch") || component.Name.Contains("Change Over Switch"))
                {
                    double downstreamCurrent = CalculateDownstreamCurrent(component);
                    Console.WriteLine($"Set rating for {component.Name}: Required {minimumRating:F2} A (Current: {requiredCurrent:F2} A, Downstream: {downstreamCurrent:F2} A)");
                }
                else if (!component.Name.Contains("Cubical Panel"))
                {
                    Console.WriteLine($"Set rating for {component.Name}: Required {minimumRating:F2} A (Current: {requiredCurrent:F2} A)");
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error setting rating for {component.Name}: {ex.Message}");
            }
        }

        // ... existing CalculateDownstreamCurrent ...

        /// <summary>
        /// Set Cubical Panel rating (Per Incomer/Section)
        /// </summary>
        /// <summary>
        /// Set Cubical Panel rating (Per Incomer/Section)
        /// Handles Change Over Switch logic where two incomers share the load of two sections.
        /// </summary>
        private void SetCubicalPanelRating(CanvasItem panel, double safetyMargin)
        {
            if (panel.Properties == null || !panel.Properties.Any())
                return;

            var properties = panel.Properties.First();

            // 1. Determine number of Sections/Incomers
            int incomerCount = 1; 
            if (properties.ContainsKey("Incomer Count"))
            {
               int.TryParse(properties["Incomer Count"], out incomerCount);
            }
            else
            {
                while (properties.ContainsKey($"Incomer{incomerCount + 1}_Type")) incomerCount++;
            }

            Console.WriteLine($"Auto-Rating Cubical Panel: {incomerCount} Sections");

            // 2. Loop through sections
            for (int i = 1; i <= incomerCount; i++)
            {
                // Check for Change Over Switch coupling with next section
                bool isChangeOverNext = i < incomerCount && 
                                      (properties.GetValueOrDefault($"BusCoupler{i}_Type", "") == "Change Over Switch Open" ||
                                       properties.GetValueOrDefault($"BusCoupler{i}_Type", "") == "Change Over Switch");

                if (isChangeOverNext)
                {
                    // --- Change Over Switch Logic (Sec i and Sec i+1) ---
                    double load1 = CalculateCubicalSectionLoad(panel, i);
                    double load2 = CalculateCubicalSectionLoad(panel, i + 1);
                    double combinedLoad = load1 + load2;
                    double requiredRating = combinedLoad * safetyMargin;

                    Console.WriteLine($"  Change Over Detected (Sec {i} & {i+1}): Total Load {combinedLoad:F2} A -> Req {requiredRating:F2} A");

                    // Rate Incomer i
                    RateCubicalIncomer(properties, i, requiredRating);
                    
                    // Rate Incomer i+1
                    RateCubicalIncomer(properties, i + 1, requiredRating);

                    // Rate the Change Over Switch Coupler
                    RateChangeOverSwitch(properties, i, requiredRating);

                    // Skip next section as we handled it
                    i++;
                }
                else
                {
                    // --- Normal Logic (Section i) ---
                    double sectionLoad = CalculateCubicalSectionLoad(panel, i);
                    double requiredRating = sectionLoad * safetyMargin;
                    
                    Console.WriteLine($"  Section {i} Load: {sectionLoad:F2} A -> Req: {requiredRating:F2} A");

                    // Rate Incomer i
                    RateCubicalIncomer(properties, i, requiredRating);
                    
                    // Note: Standard Bus Couplers are typically rated for the bus bar capacity or manually set.
                    // If auto-rating is needed for standard couplers, it would go here.
                    // For now, we only auto-rate the specific requested Change Over Switch.
                }
            }

            // 3. Set Outgoing Ratings
            SetCubicalPanelOutgoingRatings(panel);
        }

        private double CalculateCubicalSectionLoad(CanvasItem panel, int sectionIndex)
        {
            double sectionLoad = 0;
            if (panel.Outgoing != null)
            {
                for (int outIdx = 0; outIdx < panel.Outgoing.Count; outIdx++)
                {
                    var outProp = panel.Outgoing[outIdx];
                    bool inSection = false;
                    if (outProp.ContainsKey("Section"))
                    {
                         if (int.TryParse(outProp["Section"], out int s) && s == sectionIndex) inSection = true;
                    }
                    else if (sectionIndex == 1) inSection = true; // Default to section 1

                    if (inSection)
                    {
                        string sourcePointKey = $"out{outIdx + 1}";
                        var connector = allConnectors.FirstOrDefault(c => c.SourceItem == panel && c.SourcePointKey == sourcePointKey);
                        
                        if (connector != null && connector.CurrentValues != null)
                        {
                            double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                            double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                            double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                            double maxC = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                            sectionLoad += maxC;
                        }
                    }
                }
            }
            return sectionLoad;
        }

        private void RateCubicalIncomer(Dictionary<string, string> properties, int index, double requiredRating)
        {
            string prefix = $"Incomer{index}_";
            string incomerType = properties.GetValueOrDefault($"{prefix}Type", "MCCB");
            string company = properties.GetValueOrDefault($"{prefix}Company", "");
            string pole = properties.GetValueOrDefault($"{prefix}Pole", "");

            if (string.IsNullOrEmpty(incomerType)) incomerType = "MCCB";

            // Load database options
            string dbType = incomerType;
            if (incomerType == "Change Over Switch Open") dbType = "Change Over Switch Open"; // Explicit check just in case

            var dbResult = DatabaseLoader.LoadDefaultPropertiesFromDatabase(dbType, 2);
            var options = FilterByCompanyBrandNeutral(dbResult.Properties, company);

            bool isSfu = incomerType.Contains("Main Switch") || incomerType.Contains("SFU");
            if (!isSfu && !string.IsNullOrEmpty(pole))
            {
                 options = options.Where(row => row.ContainsKey("Pole") && row["Pole"]?.ToString() == pole).ToList();
            }

            options = options.OrderBy(row => int.TryParse(row["Current Rating"]?.ToString(), out var rating) ? rating : int.MaxValue).ToList();

            var selected = SelectOptimalRating(options, requiredRating, incomerType);

            if (selected != null)
            {
                properties[$"{prefix}Rating"] = selected["Current Rating"];
                if (selected.ContainsKey("Rate")) properties[$"{prefix}Rate"] = selected["Rate"];
                if (selected.ContainsKey("Description")) properties[$"{prefix}Description"] = selected["Description"];
                if (selected.ContainsKey("GS")) properties[$"{prefix}GS"] = selected["GS"];
                
                Console.WriteLine($"  -> Incomer {index} Selected {incomerType}: {selected["Current Rating"]}");
            }
            else
            {
                Console.WriteLine($"  -> Warning: No suitable {incomerType} found for {requiredRating}A.");
            }
        }

        private void RateChangeOverSwitch(Dictionary<string, string> properties, int couplerIndex, double requiredRating)
        {
            string prefix = $"BusCoupler{couplerIndex}_";
            string type = "Change Over Switch Open"; // Force this type for search
            // Company might not be set for coupler specifically? Use Incomer 1 company or default?
            // Usually couplers pick up the panel make or have their own property.
            // Let's assume we search for ALL companies if not specified, or use Incomer1 company as fallback.
            string company = properties.GetValueOrDefault($"Incomer{couplerIndex}_Company", ""); 

            var dbResult = DatabaseLoader.LoadDefaultPropertiesFromDatabase(type, 2);
            var options = FilterByCompanyBrandNeutral(dbResult.Properties, company);

            options = options.OrderBy(row => int.TryParse(row["Current Rating"]?.ToString(), out var rating) ? rating : int.MaxValue).ToList();

            var selected = SelectOptimalRating(options, requiredRating, type);

            if (selected != null)
            {
                properties[$"{prefix}Rating"] = selected["Current Rating"];
                // Also set other props onto the coupler config if we want BOM to pick it up
                // The PanelRenderer uses `BusCoupler{sec}_Rating` so this is correct.
                Console.WriteLine($"  -> Coupler {couplerIndex} Selected {type}: {selected["Current Rating"]}");
            }
            else
            {
                Console.WriteLine($"  -> Warning: No suitable {type} found for {requiredRating}A.");
            }
        }

        private void SetCubicalPanelOutgoingRatings(CanvasItem panel)
        {
            if (panel.Outgoing == null) return;

            for (int i = 0; i < panel.Outgoing.Count; i++)
            {
                var outProp = panel.Outgoing[i];
                
                // Get configured Company from the item itself (since it's per-device now)
                string company = outProp.GetValueOrDefault("Company", "");

                // Check load for this circuit
                string sourcePointKey = $"out{i + 1}";
                var connector = allConnectors.FirstOrDefault(c => c.SourceItem == panel && c.SourcePointKey == sourcePointKey);
                
                double load = 0;
                if (connector != null && connector.CurrentValues != null)
                {
                    double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                    double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                    double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                    load = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                }

                // If load is 0, we might still want to set a default minimum if the user just added it?
                // But generally auto-rating responds to load.
                if (load > 0)
                {
                    double req = load * 1.25; // 25% margin for outgoing
                    string type = outProp.GetValueOrDefault("Type", "MCB"); 
                    if (string.IsNullOrEmpty(type)) type = "MCB";
                    
                    string pole = outProp.GetValueOrDefault("Pole", "");

                    // Load DB options
                    var dbResult = DatabaseLoader.LoadDefaultPropertiesFromDatabase(type, 2);
                    var options = FilterByCompanyBrandNeutral(dbResult.Properties, company);

                    // Filter by Pole if applicable
                    // Main Switch Open typically implies TPN, check logic
                    bool isSfu = type == "Main Switch Open";
                    if (!isSfu && !string.IsNullOrEmpty(pole))
                    {
                         options = options.Where(row => row.ContainsKey("Pole") && row["Pole"]?.ToString() == pole).ToList();
                    }
                    
                    options = options.OrderBy(row => int.TryParse(row["Current Rating"]?.ToString(), out var rating) ? rating : int.MaxValue).ToList();

                    var selected = SelectOptimalRating(options, req, type);
                    if (selected != null)
                    {
                        outProp["Current Rating"] = selected["Current Rating"];
                        if (selected.ContainsKey("Rate")) outProp["Rate"] = selected["Rate"];
                        if (selected.ContainsKey("Description")) outProp["Description"] = selected["Description"];
                        if (selected.ContainsKey("GS")) outProp["GS"] = selected["GS"];
                        
                        Console.WriteLine($"  -> Outgoing {i+1} ({type}): {selected["Current Rating"]}");
                    }
                }
            }
        }

        /// <summary>
        /// Calculate the total downstream current requirement for upstream components
        /// </summary>
        private double CalculateDownstreamCurrent(CanvasItem component)
        {
            double totalDownstreamCurrent = 0;

            // Get all outgoing connectors from this component
            var outgoingConnectors = allConnectors.Where(c => c.SourceItem == component).ToList();

            foreach (var connector in outgoingConnectors)
            {
                if (connector.TargetItem != null && connector.CurrentValues != null)
                {
                    // Always use the actual current flowing through the connector
                    double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                    double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                    double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                    double connectorCurrent = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                    totalDownstreamCurrent += connectorCurrent;
                }
            }

            return totalDownstreamCurrent;
        }

        /// <summary>
        /// Set VTPN rating (uses MCCB for incomer, MCB for outgoing)
        /// </summary>
        private void SetVTPNRating(CanvasItem vtpn, double minimumRating)
        {
            if (vtpn.Properties == null || !vtpn.Properties.Any())
                return;

            var properties = vtpn.Properties.First();
            string company = properties.GetValueOrDefault("Company", "");

            // --- Step 1: Auto-Rate the VTPN Board itself ---

            // Calculate required ways (Outgoing circuits)
            int maxOutIndex = 0;
            var outConnectors = allConnectors.Where(c => c.SourceItem == vtpn).ToList();
            foreach (var conn in outConnectors)
            {
                int idx = GetOutgoingIndexFromPointKey(conn.SourcePointKey, vtpn);
                if (idx + 1 > maxOutIndex) maxOutIndex = idx + 1;
            }
            int requiredWays = maxOutIndex; // e.g., if out12 is used, we need at least 12 ways? 
                                            // The DB says "4 way", "8 way". Usually this means TPN ways. 
                                            // Assuming "outX" maps to one way.

            // Load VTPN Board options (brand-neutral CPWD DSR support)
            var vtpnOptions = FilterByCompanyBrandNeutral(
                DatabaseLoader.LoadDefaultPropertiesFromDatabase("VTPN", 2).Properties,
                company);

            Dictionary<string, string> selectedBoard = null;

            if (vtpnOptions.Any())
            {
                // Filter options that meet both Current and Way requirements
                var validBoards = vtpnOptions.Where(row =>
                {
                    double rating = ParseRating(row["Current Rating"]?.ToString()); // Handles "Up to 100A" -> 100
                    int ways = ParseWays(row["Way"]?.ToString());

                    return rating >= minimumRating && ways >= requiredWays;
                })
                .OrderBy(row => ParseRating(row["Current Rating"]?.ToString())) // Prefer smallest sufficient rating
                .ThenBy(row => ParseWays(row["Way"]?.ToString()))               // Then smallest sufficient ways
                .ToList();

                selectedBoard = validBoards.FirstOrDefault();

                if (selectedBoard != null)
                {
                    // Update VTPN enclosure Properties & sync pricing metadata cleanly
                    properties["Current Rating"] = selectedBoard["Current Rating"]; // e.g., "Up to 100A"
                    properties["Way"] = selectedBoard["Way"];
                    foreach (var key in selectedBoard.Keys)
                    {
                        if (IsPricingMetadataKey(key) || properties.ContainsKey(key))
                        {
                            properties[key] = selectedBoard[key];
                        }
                    }

                    Console.WriteLine($"VTPN Board: Selected {selectedBoard["Current Rating"]} ({selectedBoard["Way"]}) for {minimumRating:F2}A load and {requiredWays} ways.");
                }
                else
                {
                     // Fallback: Pick highest available if nothing fits (or just warn)
                     Console.WriteLine($"Warning: No suitable VTPN board found for {minimumRating:F2}A and {requiredWays} ways.");
                }
            }

            // --- Step 2: Rate Incomer (MCCB) ---
            
            // Determine VTPN Board Rating (Upper Limit) from the newly set property
            double boardRating = ParseRating(properties.GetValueOrDefault("Current Rating", "0"));

            // Estimate upstream fault level (kA) from feeding transformer if present
            double estimatedFaultKa = EstimateUpstreamFaultLevelKA(vtpn);

            // Set incomer rating (MCCB, brand-neutral CPWD DSR support)
            var mccbOptions = FilterByCompanyBrandNeutral(
                    DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCCB", 2).Properties,
                    company)
                .OrderBy(row => int.TryParse(row.GetValueOrDefault("Current Rating", "")?.ToString(), out var rating) ? rating : (int)ParseRating(row.GetValueOrDefault("Current Rating", "")))
                .ToList();

            // Filter options based on user requirements:
            // 1. Rating >= 63 A
            // 2. Rating <= Board Rating (if known)
            // 3. Breaking capacity >= upstream fault level if Breaking Capacity exists
            var validOptions = mccbOptions.Where(option => 
            {
                double r = ParseRating(option["Current Rating"]?.ToString());
                bool lowerBound = r >= 63;
                bool upperBound = boardRating <= 0 || r <= boardRating;
                double brKa = ParseBreakingCapacityKA(option);
                bool faultOk = estimatedFaultKa <= 0 || brKa <= 0 || brKa >= estimatedFaultKa;
                return lowerBound && upperBound && faultOk;
            }).ToList();

            if (!validOptions.Any())
            {
                validOptions = mccbOptions.Where(option =>
                {
                    double r = ParseRating(option["Current Rating"]?.ToString());
                    return r >= 63 && (boardRating <= 0 || r <= boardRating);
                }).ToList();
            }

            // Use the filtered list for selection
            var selectedMCCB = SelectOptimalRating(validOptions, minimumRating, "MCCB");

            if (selectedMCCB != null)
            {
                properties["IncomerCurrentRating"] = selectedMCCB["Current Rating"];
                // Keep board Rate intact in properties["Rate"] and store incomer MCCB rate exclusively in vtpn.Incomer
                vtpn.Incomer = new Dictionary<string, string>(selectedMCCB);
                Console.WriteLine($"VTPN Incomer: Selected {selectedMCCB["Current Rating"]} (Required: {minimumRating:F2} A, Fault Level ~{estimatedFaultKa:F1} kA)");
            }
            else
            {
                Console.WriteLine($"Warning: No suitable MCCB rating found for VTPN (Required: {minimumRating:F2} A)");
            }

            // Set outgoing ratings (MCB - TP)
            SetOutgoingRatings(vtpn, "MCB", "TP", company);
        }

        /// <summary>
        /// Set HTPN rating
        /// </summary>
        private void SetHTPNRating(CanvasItem htpn, double minimumRating)
        {
            if (htpn.Properties == null || !htpn.Properties.Any())
                return;

            var properties = htpn.Properties.First();
            string company = properties.GetValueOrDefault("Company", "");
            string incomerDesc = htpn.Incomer != null ? string.Join(" ", htpn.Incomer.Values) : "";
            bool preferMcb = incomerDesc.Contains("Isolator", StringComparison.OrdinalIgnoreCase) &&
                             !incomerDesc.Contains("RCCB", StringComparison.OrdinalIgnoreCase);

            // CPWD IS 732:2019: default HTPN incomer is 4P 30mA RCCB, with FP MCB fallback
            Dictionary<string, string>? selectedIncomer = null;
            if (!preferMcb)
            {
                var rccbOptions = FilterByCompanyBrandNeutral(
                        DatabaseLoader.LoadDefaultPropertiesFromDatabase("RCCB", 2).Properties,
                        company)
                    .Where(row =>
                    {
                        string pole = row.GetValueOrDefault("Pole", "");
                        return pole.Contains("4P", StringComparison.OrdinalIgnoreCase) ||
                               pole.Contains("FP", StringComparison.OrdinalIgnoreCase);
                    })
                    .OrderBy(row => ParseRating(row.GetValueOrDefault("Current Rating", "")))
                    .Where(row =>
                    {
                        double r = ParseRating(row.GetValueOrDefault("Current Rating", ""));
                        return r >= 25 && r <= 63;
                    })
                    .ToList();
                selectedIncomer = SelectOptimalRating(rccbOptions, minimumRating, "RCCB (4P)");
            }

            if (selectedIncomer == null)
            {
                var mcbOptions = FilterByCompanyBrandNeutral(
                        DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB", 2).Properties,
                        company)
                    .Where(row => row.GetValueOrDefault("Pole", "") == "FP")
                    .OrderBy(row => ParseRating(row.GetValueOrDefault("Current Rating", "")))
                    .Where(row =>
                    {
                        double r = ParseRating(row.GetValueOrDefault("Current Rating", ""));
                        return r >= 32 && r <= 63;
                    })
                    .ToList();
                selectedIncomer = SelectOptimalRating(mcbOptions, minimumRating, "MCB (FP)");
            }

            if (selectedIncomer != null)
            {
                htpn.Incomer = new Dictionary<string, string>(selectedIncomer);
                Console.WriteLine($"HTPN Incomer: Selected {selectedIncomer.GetValueOrDefault("Current Rating", "")} (Required: {minimumRating:F2} A)");
            }

            // Set outgoing ratings (MCB - SP)
            SetOutgoingRatings(htpn, "MCB", "SP", company);
        }

        /// <summary>
        /// Set SPN DB rating
        /// </summary>
        private void SetSPNDBRating(CanvasItem spndb, double minimumRating)
        {
            if (spndb.Properties == null || !spndb.Properties.Any())
                return;

            var properties = spndb.Properties.First();
            string company = properties.GetValueOrDefault("Company", "");

            // CPWD IS 732:2019: SPN DB incomer uses 2P 30mA RCCB (Sheet 29), with MCB Isolator / MCB DP fallback
            var rccbOptions = FilterByCompanyBrandNeutral(
                    DatabaseLoader.LoadDefaultPropertiesFromDatabase("RCCB", 2).Properties,
                    company)
                .Where(row =>
                {
                    string pole = row.GetValueOrDefault("Pole", "");
                    return pole.Contains("2P", StringComparison.OrdinalIgnoreCase) ||
                           pole.Contains("DP", StringComparison.OrdinalIgnoreCase);
                })
                .OrderBy(row => ParseRating(row.GetValueOrDefault("Current Rating", "")))
                .Where(row =>
                {
                    double r = ParseRating(row.GetValueOrDefault("Current Rating", ""));
                    return r >= 25 && r <= 63;
                })
                .ToList();

            var selectedIncomer = SelectOptimalRating(rccbOptions, minimumRating, "RCCB (2P)");

            if (selectedIncomer == null)
            {
                var isolatorOptions = FilterByCompanyBrandNeutral(
                        DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB Isolator", 2).Properties,
                        company)
                    .Where(row => row.GetValueOrDefault("Pole", "") == "DP" || row.GetValueOrDefault("Pole", "") == "2P")
                    .OrderBy(row => ParseRating(row.GetValueOrDefault("Current Rating", "")))
                    .Where(row =>
                    {
                        double r = ParseRating(row.GetValueOrDefault("Current Rating", ""));
                        return r >= 25 && r <= 63;
                    })
                    .ToList();
                selectedIncomer = SelectOptimalRating(isolatorOptions, minimumRating, "MCB Isolator (DP)");
            }

            if (selectedIncomer != null)
            {
                spndb.Incomer = new Dictionary<string, string>(selectedIncomer);
                Console.WriteLine($"SPN DB Incomer: Selected {selectedIncomer.GetValueOrDefault("Current Rating", "")} (Required: {minimumRating:F2} A)");
            }

            // Set outgoing ratings (MCB - SP)
            SetOutgoingRatings(spndb, "MCB", "SP", company);
        }

        /// <summary>
        /// Set Main Switch rating
        /// </summary>
        private void SetMainSwitchRating(CanvasItem mainSwitch, double minimumRating)
        {
            if (mainSwitch.Properties == null || !mainSwitch.Properties.Any())
                return;

            var properties = mainSwitch.Properties.First();

            string deviceType = "Main Switch";

            var switchOptions = FilterRowsByMatchingSpecColumns(
                    DatabaseLoader.LoadDefaultPropertiesFromDatabase(deviceType, 2).Properties,
                    properties,
                    "Current Rating")
                .OrderBy(row => int.TryParse(row.GetValueOrDefault("Current Rating", "")?.ToString(), out var rating) ? rating : (int)ParseRating(row.GetValueOrDefault("Current Rating", "")))
                .ToList();

            var selectedSwitch = SelectOptimalRating(switchOptions, minimumRating, deviceType);

            if (selectedSwitch != null)
                {
                    // Update all matching keys from selectedSwitch to properties
                    foreach (var key in selectedSwitch.Keys)
                    {
                        if (properties.ContainsKey(key) || IsPricingMetadataKey(key))
                        {
                            properties[key] = selectedSwitch[key];
                        }
                    }
                    
                    Console.WriteLine($"Main Switch: Selected {selectedSwitch.GetValueOrDefault("Current Rating", "")} (Required: {minimumRating:F2} A)");
                }
        }

        /// <summary>
        /// Set Change Over Switch rating
        /// </summary>
        private void SetChangeOverSwitchRating(CanvasItem changeOverSwitch, double minimumRating)
        {
            if (changeOverSwitch.Properties == null || !changeOverSwitch.Properties.Any())
                return;

            var properties = changeOverSwitch.Properties.First();

            string deviceType = "Change Over Switch";

            var switchOptions = FilterRowsByMatchingSpecColumns(
                    DatabaseLoader.LoadDefaultPropertiesFromDatabase(deviceType, 2).Properties,
                    properties,
                    "Current Rating")
                .OrderBy(row => int.TryParse(row.GetValueOrDefault("Current Rating", "")?.ToString(), out var rating) ? rating : (int)ParseRating(row.GetValueOrDefault("Current Rating", "")))
                .ToList();

            var selectedSwitch = SelectOptimalRating(switchOptions, minimumRating, deviceType);

            if (selectedSwitch != null)
            {
                // Update all matching spec and pricing metadata keys from selectedSwitch to properties
                foreach (var key in selectedSwitch.Keys)
                {
                    if (properties.ContainsKey(key) || IsPricingMetadataKey(key))
                    {
                        properties[key] = selectedSwitch[key];
                    }
                }
                Console.WriteLine($"Change Over Switch: Selected {selectedSwitch["Current Rating"]} (Required: {minimumRating:F2} A)");
            }
        }

        private void SetGenericSwitchgearRating(CanvasItem component, string scheduleItemName, double minimumRating)
        {
            if (component.Properties == null || !component.Properties.Any())
                return;

            var properties = component.Properties.First();
            var dbRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase(scheduleItemName, 2).Properties;
            if (!dbRows.Any()) return;

            var candidates = FilterRowsByMatchingSpecColumns(dbRows, properties, "Current Rating")
                .Where(r => r.ContainsKey("Current Rating"))
                .OrderBy(r => ParseRating(r.GetValueOrDefault("Current Rating", "0")))
                .ToList();

            double faultKa = EstimateUpstreamFaultLevelKA(component);
            var faultFiltered = candidates.Where(r =>
            {
                double br = ParseBreakingCapacityKA(r);
                return faultKa <= 0 || br <= 0 || br >= faultKa;
            }).ToList();

            var selected = SelectOptimalRating(faultFiltered.Any() ? faultFiltered : candidates, minimumRating, scheduleItemName);
            if (selected != null)
            {
                foreach (var key in selected.Keys)
                {
                    if (key == "Current Rating" || IsPricingMetadataKey(key) || properties.ContainsKey(key))
                    {
                        properties[key] = selected[key];
                    }
                }
                Console.WriteLine($"{scheduleItemName}: Selected {selected.GetValueOrDefault("Current Rating", "")} (Required: {minimumRating:F2} A)");
            }
        }

        private double EstimateUpstreamFaultLevelKA(CanvasItem item)
        {
            var visited = new HashSet<CanvasItem>();
            var queue = new Queue<CanvasItem>();
            queue.Enqueue(item);
            visited.Add(item);

            while (queue.Count > 0)
            {
                var curr = queue.Dequeue();
                if (curr.Name != null && curr.Name.Contains("Transformer", StringComparison.OrdinalIgnoreCase))
                {
                    var p = curr.Properties?.FirstOrDefault();
                    double kva = ParseRating(p?.GetValueOrDefault("Capacity", "250") ?? "250");
                    if (kva <= 0) kva = 250;
                    double impedancePct = ParseRating(p?.GetValueOrDefault("Impedance", "4.5") ?? "4.5");
                    if (impedancePct <= 0) impedancePct = 4.5;
                    // Fault level I_sc (kA) at 415V secondary = kVA / (sqrt(3) * 0.415 * Z_pu * 1000)
                    return kva / (1.7320508 * 0.415 * (impedancePct / 100.0) * 1000.0);
                }

                foreach (var conn in allConnectors.Where(c => c.TargetItem == curr && c.SourceItem != null && !IsEarthingConnector(c)))
                {
                    if (visited.Add(conn.SourceItem!))
                        queue.Enqueue(conn.SourceItem!);
                }
            }

            return 0;
        }

        private static double ParseBreakingCapacityKA(Dictionary<string, string> row)
        {
            foreach (var key in new[] { "Breaking Capacity", "Breaking capacity", "Capacity", "Voltage & Rating", "Description" })
            {
                if (!row.TryGetValue(key, out var raw) || string.IsNullOrWhiteSpace(raw))
                    continue;
                var m = Regex.Match(raw, @"(\d+(?:\.\d+)?)\s*kA", RegexOptions.IgnoreCase);
                if (m.Success && double.TryParse(m.Groups[1].Value, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double ka))
                    return ka;
            }
            return 0;
        }

        /// <summary>
        /// Set outgoing ratings for distribution boards
        /// </summary>
        private void SetOutgoingRatings(CanvasItem component, string deviceType, string poleType, string company)
        {
            if (component.Outgoing == null)
                component.Outgoing = new List<Dictionary<string, string>>();

            // Get available MCB options (brand-neutral CPWD DSR fallback)
            var mcbOptions = FilterByCompanyBrandNeutral(
                    DatabaseLoader.LoadDefaultPropertiesFromDatabase(deviceType, 2).Properties,
                    company)
                .Where(row => row.GetValueOrDefault("Pole", "") == poleType)
                .OrderBy(row => int.TryParse(row.GetValueOrDefault("Current Rating", "")?.ToString(), out var rating) ? rating : (int)ParseRating(row.GetValueOrDefault("Current Rating", "")))
                .ToList();

            // Get outgoing connectors to determine required ratings
            var outgoingConnectors = allConnectors.Where(c => c.SourceItem == component).ToList();
            
            Console.WriteLine($"Debug: {component.Name} has {outgoingConnectors.Count} outgoing connectors");

            // Process each connector and map it to the correct outgoing position
            foreach (var connector in outgoingConnectors)
            {
                // Determine the outgoing position index based on the SourcePointKey
                int outgoingIndex = GetOutgoingIndexFromPointKey(connector.SourcePointKey, component);
                
                Console.WriteLine($"Debug: Connector {connector.SourcePointKey} -> Index {outgoingIndex}");
                
                if (outgoingIndex < 0)
                {
                    Console.WriteLine($"Warning: Could not determine outgoing index for {connector.SourcePointKey} in {component.Name}");
                    continue;
                }

                double requiredCurrent = 0;

                if (connector.CurrentValues != null)
                {
                    double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                    double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                    double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                    requiredCurrent = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                    if (requiredCurrent <= 0)
                        requiredCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                }

                // Only set rating if there is actual current flow (connected load)
                if (requiredCurrent > 0)
                {
                    // Add safety margin
                    double minimumRating = requiredCurrent * 1.25;

                    var selectedMCB = SelectOptimalRating(mcbOptions, minimumRating, deviceType);

                    if (selectedMCB != null)
                    {
                        // Ensure we have enough outgoing entries
                        while (component.Outgoing.Count <= outgoingIndex)
                        {
                            component.Outgoing.Add(new Dictionary<string, string>());
                        }

                        component.Outgoing[outgoingIndex] = new Dictionary<string, string>(selectedMCB);
                        Console.WriteLine($"{component.Name} {GetOutgoingDisplayName(connector.SourcePointKey)}: Selected {selectedMCB["Current Rating"]} (Required: {minimumRating:F2} A) at index {outgoingIndex}");
                        
                        // Verify it was set
                        if (component.Outgoing[outgoingIndex].ContainsKey("Current Rating"))
                        {
                             Console.WriteLine($"Debug: Verification - Outgoing[{outgoingIndex}][\"Current Rating\"] = {component.Outgoing[outgoingIndex]["Current Rating"]}");
                        }
                    }
                }
                else
                {
                    Console.WriteLine($"{component.Name} {GetOutgoingDisplayName(connector.SourcePointKey)}: No load connected, skipping rating update");
                }
            }
        }

        /// <summary>
        /// Check if an item is an electrical component that needs rating
        /// </summary>
        private bool IsElectricalComponent(CanvasItem item)
        {
            if (string.IsNullOrEmpty(item?.Name)) return false;
            var electricalComponents = new[]
            {
                "VTPN", "HTPN", "SPN DB", "Busbar Chamber", "Main Switch", "Change Over Switch",
                "Cubical Panel", "LT Cubical Panel", "Rising Mains", "Transformer", "VCB Panel",
                "MCCB", "RCCB"
            };
            return electricalComponents.Any(type => item.Name.Contains(type, StringComparison.OrdinalIgnoreCase));
        }

        private static bool IsPricingMetadataKey(string key) =>
            key == "Rate" || key == "Rate_Excl_Tax" || key == "Rate_Incl_Tax" ||
            key == "Unit" || key == "Description" || key == "GS" ||
            key == "Source" || key == "Tax Basis" ||
            key == "Blanking Plate" || key == "End Box";

        private static void ApplySelectedConnectorRow(Connector connector, Dictionary<string, string> row, bool isWire)
        {
            foreach (var key in row.Keys)
            {
                bool isSpecKey = isWire
                    ? (key == "Conductor Size" || key == "Conduit" || key == "Conduit size")
                    : (key == "Size" || key == "Core" || key == "Conductor" || key == "Armoured" || key == "Voltage Grade");

                if (connector.Properties.ContainsKey(key) || IsPricingMetadataKey(key) || isSpecKey)
                {
                    connector.Properties[key] = row[key];
                }
            }
        }

        private static List<Dictionary<string, string>> FilterByCompanyBrandNeutral(
            IEnumerable<Dictionary<string, string>> rows,
            string? company)
        {
            var list = rows?.ToList() ?? new List<Dictionary<string, string>>();
            if (!list.Any()) return list;

            if (!string.IsNullOrWhiteSpace(company))
            {
                var matched = list
                    .Where(r => r.TryGetValue("Company", out var c) &&
                                string.Equals(c?.Trim(), company.Trim(), StringComparison.OrdinalIgnoreCase))
                    .ToList();
                if (matched.Any()) return matched;
            }

            // CPWD DSR 2025 brand-neutral rates: return all specification rows
            return list;
        }

        private static List<Dictionary<string, string>> FilterRowsByMatchingSpecColumns(
            IEnumerable<Dictionary<string, string>> rows,
            Dictionary<string, string>? itemProps,
            string excludeKey)
        {
            var list = rows?.ToList() ?? new List<Dictionary<string, string>>();
            if (!list.Any() || itemProps == null || !itemProps.Any()) return list;

            var excluded = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                excludeKey, "Company", "AlternativeCompany1", "AlternativeCompany2",
                "Rate", "Rate_Excl_Tax", "Rate_Incl_Tax", "Unit", "Description",
                "GS", "Source", "Tax Basis", "Blanking Plate", "End Box",
                "Length", "Room", "Quantity", "_layoutComponentId", "Name"
            };

            var sample = list.First();
            var candidateKeys = sample.Keys
                .Where(k => !excluded.Contains(k) &&
                            itemProps.TryGetValue(k, out var val) &&
                            !string.IsNullOrWhiteSpace(val))
                .ToList();

            if (!candidateKeys.Any()) return list;

            var exactMatches = list
                .Where(row => candidateKeys.All(k =>
                    row.TryGetValue(k, out var rv) &&
                    string.Equals((rv ?? "").Trim(), itemProps[k].Trim(), StringComparison.OrdinalIgnoreCase)))
                .ToList();

            if (exactMatches.Any()) return exactMatches;

            // Relaxed fallback: prioritize core conductor/material/pole specs if auxiliary spec keys differed
            var primaryKeys = candidateKeys
                .Where(k => k.Equals("Conductor", StringComparison.OrdinalIgnoreCase) ||
                            k.Equals("Core", StringComparison.OrdinalIgnoreCase) ||
                            k.Equals("Pole", StringComparison.OrdinalIgnoreCase))
                .ToList();

            if (primaryKeys.Any())
            {
                var primaryMatches = list
                    .Where(row => primaryKeys.All(k =>
                        row.TryGetValue(k, out var rv) &&
                        string.Equals((rv ?? "").Trim(), itemProps[k].Trim(), StringComparison.OrdinalIgnoreCase)))
                    .ToList();
                if (primaryMatches.Any()) return primaryMatches;
            }

            return list;
        }

        private void SetTransformerRating(CanvasItem transformer, double minimumRating)
        {
            if (transformer.Properties == null || !transformer.Properties.Any()) return;
            var properties = transformer.Properties.First();
            double requiredKva = minimumRating > 0 ? (minimumRating * 415.0 * 1.73205) / 1000.0 : 250.0;

            var dbRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Transformer", 2).Properties;
            var candidates = FilterRowsByMatchingSpecColumns(dbRows, properties, "Capacity")
                .OrderBy(r => ParseRating(r.GetValueOrDefault("Capacity", "0")))
                .ToList();

            var selected = candidates.FirstOrDefault(r => ParseRating(r.GetValueOrDefault("Capacity", "0")) >= requiredKva)
                ?? candidates.LastOrDefault();

            if (selected != null)
            {
                foreach (var key in selected.Keys)
                {
                    if (key == "Capacity" || IsPricingMetadataKey(key) || properties.ContainsKey(key))
                    {
                        properties[key] = selected[key];
                    }
                }
                Console.WriteLine($"Transformer: Selected {selected.GetValueOrDefault("Capacity", "")} (Required: {requiredKva:F1} kVA)");
            }
        }

        private void SetVcbPanelRating(CanvasItem vcbPanel, double minimumRating)
        {
            if (vcbPanel.Properties == null || !vcbPanel.Properties.Any()) return;
            var properties = vcbPanel.Properties.First();

            var dbRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("VCB Panel", 2).Properties;
            var candidates = FilterRowsByMatchingSpecColumns(dbRows, properties, "Voltage & Rating").ToList();

            var selected = candidates.FirstOrDefault(r =>
            {
                var m = Regex.Match(r.GetValueOrDefault("Voltage & Rating", ""), @"(\d+)\s*A", RegexOptions.IgnoreCase);
                return m.Success && double.TryParse(m.Groups[1].Value, out var amps) && amps >= minimumRating;
            }) ?? candidates.FirstOrDefault();

            if (selected != null)
            {
                foreach (var key in selected.Keys)
                {
                    if (key == "Voltage & Rating" || IsPricingMetadataKey(key) || properties.ContainsKey(key))
                    {
                        properties[key] = selected[key];
                    }
                }
                Console.WriteLine($"VCB Panel: Selected {selected.GetValueOrDefault("Voltage & Rating", "")} ({selected.GetValueOrDefault("Configuration", "")})");
            }
        }

        /// <summary>
        /// Set Busbar Chamber rating based on total outgoing load current (with safety margin)
        /// and choose next available rating from database while keeping other configuration keys fixed.
        /// </summary>
        private void SetBusbarChamberRating(CanvasItem busbar, double minimumRating)
        {
            if (busbar.Properties == null || !busbar.Properties.Any())
                return;

            var properties = busbar.Properties.First();

            // Load available schedule rows
            var dbRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Busbar Chamber", 2).Properties;
            if (dbRows == null || dbRows.Count == 0)
            {
                Console.WriteLine("Warning: No Busbar Chamber schedule rows found in database.");
                return;
            }

            // Determine which keys define the configuration (exclude rating and computed fields)
            var firstRow = dbRows.First();
            var configKeys = firstRow.Keys
                .Where(k => !string.Equals(k, "Current Rating", StringComparison.OrdinalIgnoreCase)
                         && !string.Equals(k, "Rate", StringComparison.OrdinalIgnoreCase)
                         && !string.Equals(k, "Description", StringComparison.OrdinalIgnoreCase)
                         && !string.Equals(k, "GS", StringComparison.OrdinalIgnoreCase))
                .ToList();

            // Filter rows by existing non-empty configuration fields on the item
            var candidates = dbRows.Where(row =>
            {
                foreach (var key in configKeys)
                {
                    if (properties.TryGetValue(key, out var val) && !string.IsNullOrWhiteSpace(val))
                    {
                        if (!row.TryGetValue(key, out var rowVal)) return false;
                        if (!string.Equals(rowVal?.ToString() ?? string.Empty, val, StringComparison.Ordinal)) return false;
                    }
                }
                return true;
            }).ToList();

            if (candidates.Count == 0)
            {
                // Fallback to all rows if config-based filtering yields nothing
                Console.WriteLine("Warning: No Busbar Chamber rows matched current configuration; falling back to all options.");
                candidates = dbRows;
            }

            candidates = candidates
                .OrderBy(r => ParseRating(r.GetValueOrDefault("Current Rating", "0")?.ToString()))
                .ToList();

            var selected = SelectOptimalRating(candidates, minimumRating, "Busbar Chamber");
            if (selected == null)
            {
                Console.WriteLine($"Warning: No suitable Busbar Chamber rating found for {minimumRating:F2} A");
                return;
            }

            // Update rating and pricing metadata fields, keeping other configuration keys intact
            if (selected.ContainsKey("Current Rating")) properties["Current Rating"] = selected["Current Rating"];
            foreach (var key in selected.Keys)
            {
                if (IsPricingMetadataKey(key))
                    properties[key] = selected[key];
            }

            Console.WriteLine($"Busbar Chamber: Selected {properties.GetValueOrDefault("Current Rating", "") } for required {minimumRating:F2} A");
        }

        /// <summary>
        /// Parse current value from string (e.g., "10.5 A" -> 10.5)
        /// </summary>
        private double ParseCurrent(string currentStr)
        {
            if (string.IsNullOrEmpty(currentStr))
                return 0;

            var match = Regex.Match(currentStr, @"(\d+\.?\d*)");
            if (match.Success && double.TryParse(match.Value, out double current))
            {
                return current;
            }
            return 0;
        }

        /// <summary>
        /// Parse rating value from string (e.g., "63 A" -> 63)
        /// </summary>
        private double ParseRating(string ratingStr)
        {
            if (string.IsNullOrEmpty(ratingStr))
                return 0;

            var match = Regex.Match(ratingStr, @"(\d+\.?\d*)");
            if (match.Success && double.TryParse(match.Value, out double rating))
            {
                return rating;
            }
            return 0;
        }

        /// <summary>
        /// Parse ways from string (e.g., "4 way" -> 4)
        /// </summary>
        private int ParseWays(string waysStr)
        {
            if (string.IsNullOrEmpty(waysStr))
                return 0;

            var match = Regex.Match(waysStr, @"(\d+)");
            if (match.Success && int.TryParse(match.Value, out int ways))
            {
                return ways;
            }
            return 0;
        }

        /// <summary>
        /// Select optimal rating from available options ensuring it's greater than minimum required
        /// </summary>
        private Dictionary<string, string> SelectOptimalRating(List<Dictionary<string, string>> options, double minimumRating, string deviceType)
        {
            if (options == null || !options.Any())
            {
                Console.WriteLine($"Warning: No {deviceType} options available");
                return null;
            }

            // Filter options that meet the minimum rating requirement
            var suitableOptions = options.Where(option => 
                ParseRating(option["Current Rating"]?.ToString()) >= minimumRating).ToList();

            if (!suitableOptions.Any())
            {
                Console.WriteLine($"Warning: No {deviceType} ratings meet minimum requirement of {minimumRating:F2} A");
                // Return the highest available rating as fallback
                var highestOption = options.OrderByDescending(option => 
                    ParseRating(option["Current Rating"]?.ToString())).FirstOrDefault();
                if (highestOption != null)
                {
                    Console.WriteLine($"Fallback: Using highest available {deviceType} rating: {highestOption["Current Rating"]}");
                }
                return highestOption;
            }

            // Select the lowest rating that meets the requirement (most economical choice)
            var selectedOption = suitableOptions.OrderBy(option => 
                ParseRating(option["Current Rating"]?.ToString())).FirstOrDefault();

            return selectedOption;
        }

        /// <summary>
        /// Get the outgoing index from the connection point key
        /// </summary>
        private int GetOutgoingIndexFromPointKey(string pointKey, CanvasItem? component)
        {
            if (string.IsNullOrEmpty(pointKey) || component == null)
                return -1;

            string componentName = component.Name ?? "";
            if (componentName.Contains("HTPN", StringComparison.OrdinalIgnoreCase))
            {
                // HTPN format: "out{i}_{phase}" where phase is "Red Phase", "Yellow Phase", "Blue Phase"
                var match = Regex.Match(pointKey, @"out(\d+)_(.+)\s+Phase", RegexOptions.IgnoreCase);
                if (match.Success)
                {
                    int number = int.Parse(match.Groups[1].Value);
                    string phase = match.Groups[2].Value.Trim();

                    // Calculate phase offset dynamically from board Way rating (e.g. "4 way", "6 way", "8 way", "12 way")
                    int phaseOffset = 0;
                    if (phase.StartsWith("Yellow", StringComparison.OrdinalIgnoreCase)) phaseOffset = 1;
                    else if (phase.StartsWith("Blue", StringComparison.OrdinalIgnoreCase)) phaseOffset = 2;

                    int outgoingsPerPhase = ParseWays(component.Properties?.FirstOrDefault()?.GetValueOrDefault("Way", "") ?? "");
                    if (outgoingsPerPhase <= 0 && component.Outgoing != null && component.Outgoing.Count >= 3)
                        outgoingsPerPhase = Math.Max(1, component.Outgoing.Count / 3);
                    if (outgoingsPerPhase <= 0)
                        outgoingsPerPhase = 4;

                    return (phaseOffset * outgoingsPerPhase) + (number - 1);
                }
            }
            else if (componentName.Contains("VTPN", StringComparison.OrdinalIgnoreCase) ||
                     componentName.Contains("SPN DB", StringComparison.OrdinalIgnoreCase))
            {
                // VTPN/SPN DB format: "out{i}"
                var match = Regex.Match(pointKey, @"out(\d+)", RegexOptions.IgnoreCase);
                if (match.Success)
                {
                    return int.Parse(match.Groups[1].Value) - 1; // Convert to 0-based index
                }
            }

            return -1;
        }

        /// <summary>
        /// Get a display name for the outgoing connection point
        /// </summary>
        private string GetOutgoingDisplayName(string pointKey)
        {
            if (string.IsNullOrEmpty(pointKey))
                return "Unknown";

            // For HTPN: "out1_Red Phase" -> "R1"
            var htpnMatch = Regex.Match(pointKey, @"out(\d+)_(.+)\s+Phase", RegexOptions.IgnoreCase);
            if (htpnMatch.Success)
            {
                int number = int.Parse(htpnMatch.Groups[1].Value);
                string phase = htpnMatch.Groups[2].Value.Trim();
                string phaseShort = phase.Substring(0, 1).ToUpperInvariant(); // R, Y, B
                return $"{phaseShort}{number}";
            }

            // For VTPN/SPN DB: "out1" -> "Outgoing 1"
            var vtpnMatch = Regex.Match(pointKey, @"out(\d+)", RegexOptions.IgnoreCase);
            if (vtpnMatch.Success)
            {
                return $"Outgoing {vtpnMatch.Groups[1].Value}";
            }

            return pointKey;
        }

        /// <summary>
        /// Set cable and wire ratings intelligently
        /// </summary>
        private void SetCableAndWireRatings()
        {
            if (cableCapacityTables == null || cableCapacityTables.Count == 0)
            {
                LogProcess("Warning: Cable capacity tables not loaded.");
            }
            
            if (wireCapacityTable == null || wireCapacityTable.Count == 0)
            {
                LogProcess("Warning: Wire capacity table not loaded.");
            }

            int cablesRated = 0;
            int wiresRated = 0;
            int connectionsSkipped = 0;

            foreach (var connector in allConnectors)
            {
                if (connector.Properties == null)
                    connector.Properties = new Dictionary<string, string>();

                if (IsEarthingConnector(connector))
                {
                    connectionsSkipped++;
                    continue;
                }

                // Skip only if neither properties nor MaterialType can identify this connector
                if (!connector.Properties.Any() && string.IsNullOrWhiteSpace(connector.MaterialType))
                {
                    connectionsSkipped++;
                    continue;
                }

                // Skip cables connected to fixed-spec switch boards (Point SB, Avg 5A SB)
                if ((connector.TargetItem != null && (connector.TargetItem.Name == "Point Switch Board" || connector.TargetItem.Name == "Avg. 5A Switch Board")) ||
                    (connector.SourceItem != null && (connector.SourceItem.Name == "Point Switch Board" || connector.SourceItem.Name == "Avg. 5A Switch Board")))
                {
                    LogProcess($"Connector {GetConnectorName(connector)}: Connected to fixed-spec board, skipping auto-rating");
                    connectionsSkipped++;
                    continue;
                }

                // Skip if no current values
                if (connector.CurrentValues == null || !connector.CurrentValues.Any())
                {
                    connectionsSkipped++;
                    continue;
                }

                // Calculate maximum current across all phases (fallback to total Current if phase-split empty)
                double rCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("R_Current", "0 A"));
                double yCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Y_Current", "0 A"));
                double bCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("B_Current", "0 A"));
                double maxCurrent = Math.Max(rCurrent, Math.Max(yCurrent, bCurrent));
                if (maxCurrent <= 0)
                {
                    maxCurrent = ParseCurrent(connector.CurrentValues.GetValueOrDefault("Current", "0 A"));
                }

                if (maxCurrent <= 0)
                {
                    LogProcess($"Connector {GetConnectorName(connector)}: No current flow, skipping rating");
                    connectionsSkipped++;
                    continue;
                }

                // Determine connection type based on MaterialType & properties (handles unsized SyncEngine connectors)
                bool isWireConnection = string.Equals(connector.MaterialType, "Wiring", StringComparison.OrdinalIgnoreCase) ||
                                        connector.Properties.ContainsKey("Conductor Size");
                bool isCableConnection = string.Equals(connector.MaterialType, "Cable", StringComparison.OrdinalIgnoreCase) ||
                                         (connector.Properties.ContainsKey("Conductor") &&
                                          connector.Properties.ContainsKey("Core"));

                // Calculate required current based on downstream rating or load + safety margin
                double safetyMarginPercentage = ApplicationSettings.Instance.SafetyMarginPercentage;
                double safetyMargin = 1 + (safetyMarginPercentage / 100);
                double requiredRating = maxCurrent * safetyMargin;

                double? downstreamRating = GetDownstreamRatedCurrent(connector);
                if (downstreamRating.HasValue && downstreamRating.Value > 0)
                {
                    requiredRating = Math.Max(requiredRating, downstreamRating.Value);
                    // LogProcess($"Connector {GetConnectorName(connector)}: Using Max(Load, Downstream) = {requiredRating:F2} A");
                }

                bool rated = false;
                string type = "Unknown";

                if (isWireConnection && !isCableConnection)
                {
                    type = "Wire";
                    rated = SetSingleWireRating(connector, maxCurrent, requiredRating);
                    if (rated) wiresRated++;
                }
                else if (isCableConnection && !isWireConnection)
                {
                    type = "Cable";
                    rated = SetSingleCableRating(connector, maxCurrent, requiredRating);
                    if (rated) cablesRated++;
                }
                else if (isWireConnection && isCableConnection)
                {
                    // Both properties exist - this shouldn't happen, but prioritize based on MaterialType
                    LogProcess($"Connector {GetConnectorName(connector)}: Has both wire and cable properties, using MaterialType: {connector.MaterialType}");
                    
                    if (connector.MaterialType == "Wiring")
                    {
                        type = "Wire";
                        rated = SetSingleWireRating(connector, maxCurrent, requiredRating);
                        if (rated) wiresRated++;
                    }
                    else // Default to cable
                    {
                        type = "Cable";
                        rated = SetSingleCableRating(connector, maxCurrent, requiredRating);
                        if (rated) cablesRated++;
                    }
                }
                else
                {
                    LogProcess($"Connector {GetConnectorName(connector)}: Cannot determine connection type, skipping");
                    connectionsSkipped++;
                    continue;
                }

                if (rated)
                {
                    string size = type == "Wire"
                        ? connector.Properties.GetValueOrDefault("Conductor Size", "")
                        : connector.Properties.GetValueOrDefault("Size", "");
                    string downstreamInfo = downstreamRating.HasValue ? $" (Device Rated: {downstreamRating.Value:F1} A)" : "";
                    LogProcess($"{type} {GetConnectorName(connector)}: Rated for {requiredRating:F2} A{downstreamInfo} -> Selected {size}");
                }
                else
                {
                    LogProcess($"{type} {GetConnectorName(connector)}: Failed to rate for {requiredRating:F2} A");
                    connectionsSkipped++;
                }
            }

            LogProcess($"Auto-rating complete: {cablesRated} cables rated, {wiresRated} wires rated, {connectionsSkipped} skipped");
        }

        /// <summary>
        /// Get the rated current of the downstream device or its incomer
        /// </summary>
        private double? GetDownstreamRatedCurrent(Connector connector)
        {
            var target = connector.TargetItem;
            if (target == null) return null;

            // 1. VTPN, HTPN, SPN DB -> Incomer["Current Rating"]
            if (target.Name.Contains("VTPN") || target.Name.Contains("HTPN") || target.Name.Contains("SPN DB"))
            {
                if (target.Incomer != null && target.Incomer.TryGetValue("Current Rating", out string ratingStr))
                {
                    return ParseRating(ratingStr);
                }
            }

            // 2. Main Switch, Change Over Switch, Bus Coupler -> Properties["Current Rating"]
            if (target.Name.Contains("Main Switch") || target.Name.Contains("Change Over Switch") || target.Name.Contains("Bus Coupler"))
            {
                if (target.Properties != null && target.Properties.Any())
                {
                    var props = target.Properties.First();
                    if (props.TryGetValue("Current Rating", out string ratingStr))
                    {
                        return ParseRating(ratingStr);
                    }
                }
            }

            // 3. Cubical Panel -> Specific Incomer Rating based on connection point
            if (target.Name.Contains("Cubical Panel"))
            {
                var props = target.Properties?.FirstOrDefault();
                if (props != null && !string.IsNullOrEmpty(connector.TargetPointKey))
                {
                    // Extract number from "inX" (e.g. in1, in2, case-insensitive)
                    var match = Regex.Match(connector.TargetPointKey, @"in(\d+)", RegexOptions.IgnoreCase);
                    if (match.Success)
                    {
                        string index = match.Groups[1].Value;
                        string key = $"Incomer{index}_Rating";
                        if (props.TryGetValue(key, out string ratingStr))
                        {
                            return ParseRating(ratingStr);
                        }
                    }
                }
            }

            return null;
        }

        /// <summary>
        /// Set rating for a single cable connection
        /// </summary>
        private bool SetSingleCableRating(Connector connector, double maxCurrent, double requiredCurrent)
        {
            if (cableCapacityTables == null || cableCapacityTables.Count == 0)
            {
                Console.WriteLine($"Cable {GetConnectorName(connector)}: Cable capacity tables not available");
                return false;
            }

            // Get conductor type (default Copper if omitted on new connectors)
            string conductor = connector.Properties.GetValueOrDefault("Conductor", "");
            if (string.IsNullOrWhiteSpace(conductor))
            {
                conductor = connector.Properties.GetValueOrDefault("Material", "Copper");
                if (string.IsNullOrWhiteSpace(conductor)) conductor = "Copper";
                connector.Properties["Conductor"] = conductor;
            }

            // Get core type (infer from voltage/phase if omitted)
            string coreRaw = connector.Properties.GetValueOrDefault("Core", "");
            if (string.IsNullOrWhiteSpace(coreRaw))
            {
                bool isThreePhase = string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase);
                coreRaw = isThreePhase ? "4 Core" : "2 Core";
                connector.Properties["Core"] = coreRaw;
            }
            string coreCategory = MapCoreType(coreRaw);

            // Find minimum cable size considering both current capacity and voltage drop
            var result = FindMinimumCableSizeWithVoltageDrop(conductor, coreCategory, requiredCurrent, connector, maxCurrent);
            if (result.size <= 0)
            {
                Console.WriteLine($"Cable {GetConnectorName(connector)}: No suitable cable size found for {conductor} {coreCategory} (Required: {requiredCurrent:F1} A)");
                return false;
            }

            // Try to update from database (using brand-neutral & missing-key-safe matching)
            try
            {
                var dbCables = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Cable", 2).Properties;
                var cableOptions = FilterRowsByMatchingSpecColumns(dbCables, connector.Properties, "Size")
                    .OrderBy(row =>
                    {
                        var m = Regex.Match(row.GetValueOrDefault("Size", "") ?? "", @"[\d]+(\.[\d]+)?");
                        return m.Success && double.TryParse(m.Value, out var sz) ? sz : double.MaxValue;
                    })
                    .ToList();

                if (cableOptions.Any())
                {
                    var suitableCables = cableOptions.Where(option =>
                    {
                        var sizeMatch = Regex.Match(option.GetValueOrDefault("Size", "") ?? "", @"[\d]+(\.[\d]+)?");
                        return sizeMatch.Success && double.TryParse(sizeMatch.Value, out var size) && size >= result.size;
                    }).ToList();

                    var selectedCable = suitableCables.Any()
                        ? suitableCables.First()
                        : cableOptions.Last();

                    ApplySelectedConnectorRow(connector, selectedCable, isWire: false);
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Warning: Could not update cable rate from database: {ex.Message}");
            }

            string warningMsg = result.isOverflow ? " [WARNING: Using maximum available size]" : "";
            double connPf = ApplicationSettings.GetPowerFactor(connector.TargetItem?.Name);
            bool connIsThreePhase = coreCategory.Contains("3") || coreCategory.Contains("4") || coreCategory.Contains("Multi");
            string voltageDropMsg = ApplicationSettings.Instance.VoltageDropEnabled && connector.Length > 0 
                ? $" [VDrop: {VoltageDropCalculator.CalculateCableVoltageDrop(conductor, result.size, maxCurrent, connector.Length, connIsThreePhase, connPf):F3}V]" 
                : "";
            Console.WriteLine($"Cable {GetConnectorName(connector)}: Selected {result.size} sq.mm (Required: {requiredCurrent:F1} A, Rated: {result.ratedCurrent} A){voltageDropMsg}{warningMsg}");
            return true;
        }

        /// <summary>
        /// Set rating for a single wire connection
        /// </summary>
        private bool SetSingleWireRating(Connector connector, double maxCurrent, double requiredCurrent)
        {
            if (wireCapacityTable == null || wireCapacityTable.Count == 0)
            {
                Console.WriteLine($"Wire {GetConnectorName(connector)}: Wire capacity table not available");
                return false;
            }

            // Get current conductor size (with legacy Size / CPWD default fallback) to determine wire system type
            string currentConductorSize = connector.Properties.GetValueOrDefault("Conductor Size", "");
            if (string.IsNullOrWhiteSpace(currentConductorSize))
            {
                string legacySize = connector.Properties.GetValueOrDefault("Size", "");
                bool isThreePhaseConn = string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase);
                if (!string.IsNullOrWhiteSpace(legacySize))
                {
                    var m = Regex.Match(legacySize, @"[\d]+(\.[\d]+)?");
                    string sNum = m.Success ? m.Value : "1.5";
                    currentConductorSize = isThreePhaseConn ? $"4 x {sNum} + 2 x {sNum} ECC" : $"2 x {sNum} + 1 x {sNum} ECC";
                }
                else
                {
                    currentConductorSize = isThreePhaseConn ? "4 x 2.5 + 2 x 2.5 ECC" : "2 x 1.5 + 1 x 1.5 ECC";
                }
                connector.Properties["Conductor Size"] = currentConductorSize;
            }
            var wireSystemInfo = ParseWireSystem(currentConductorSize);

            if (wireSystemInfo.wireCount == 0)
            {
                Console.WriteLine($"Wire {GetConnectorName(connector)}: Could not parse wire system '{currentConductorSize}'");
                return false;
            }

            // Find minimum wire size for the main conductors considering voltage drop
            var result = FindMinimumWireSizeWithVoltageDrop(requiredCurrent, connector, maxCurrent, wireSystemInfo);
            if (result.size <= 0)
            {
                Console.WriteLine($"Wire {GetConnectorName(connector)}: No suitable wire size found (Required: {requiredCurrent:F1} A)");
                return false;
            }

            // Find suitable wiring option from database that meets current requirement
            string oldConductorSize = currentConductorSize;
            string newConductorSize = oldConductorSize;
            
            try
            {
                var dbWiring = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Wiring", 2).Properties;
                var wiringOptions = FilterRowsByMatchingSpecColumns(dbWiring, connector.Properties, "Conductor Size")
                    .OrderBy(row => GetWireSystemPriority(row.GetValueOrDefault("Conductor Size", "")?.ToString(), wireSystemInfo))
                    .ToList();

                if (wiringOptions.Any())
                {
                    // Find the optimal wiring option that meets the current requirement
                    var selectedWiring = SelectOptimalWiring(wiringOptions, requiredCurrent, wireSystemInfo, connector, maxCurrent);
                    
                    if (selectedWiring != null)
                    {
                        newConductorSize = selectedWiring.GetValueOrDefault("Conductor Size", oldConductorSize);
                        
                        ApplySelectedConnectorRow(connector, selectedWiring, isWire: true);
                        
                        Console.WriteLine($"Wire {GetConnectorName(connector)}: Selected from database options");
                    }
                    else
                    {
                        Console.WriteLine($"Wire {GetConnectorName(connector)}: No suitable wiring option found in database");
                        return false;
                    }
                }
                else
                {
                    Console.WriteLine($"Wire {GetConnectorName(connector)}: No matching wiring options in database");
                    return false;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Warning: Could not select wiring from database: {ex.Message}");
                return false;
            }


            
            // Get the actual rated current from the selected wire size
            var selectedSystem = ParseWireSystem(newConductorSize);
            int actualRatedCurrent = 0;
            if (wireCapacityTable.ContainsKey(selectedSystem.mainSize))
            {
                actualRatedCurrent = wireCapacityTable[selectedSystem.mainSize];
            }
            
            // Add voltage drop information to log message
            string voltageDropMsg = "";
            if (ApplicationSettings.Instance.VoltageDropEnabled && connector.Length > 0)
            {
                string conductor = "Copper"; // Default
                if (connector.Properties.ContainsKey("MaterialType"))
                {
                    var materialType = connector.Properties["MaterialType"];
                    if (materialType.Contains("Al", StringComparison.OrdinalIgnoreCase) || 
                        materialType.Contains("Aluminium", StringComparison.OrdinalIgnoreCase))
                    {
                        conductor = "Aluminium";
                    }
                }
                double voltageDrop = VoltageDropCalculator.CalculateWireVoltageDrop(conductor, selectedSystem.mainSize, maxCurrent, connector.Length);
                voltageDropMsg = $" [VDrop: {voltageDrop:F3}V]";
            }
            
            Console.WriteLine($"Wire {GetConnectorName(connector)}: {oldConductorSize} -> {newConductorSize} (Required: {requiredCurrent:F1} A, Rated: {actualRatedCurrent} A){voltageDropMsg}");
            return true;
        }

        /// <summary>
        /// Map raw core type string to standardized category
        /// </summary>
        private string MapCoreType(string rawCore)
        {
            if (string.IsNullOrWhiteSpace(rawCore))
                return "Twin Core"; // Default

            string core = rawCore.Trim();

            // Single core
            if (core.Contains("1 Core", StringComparison.OrdinalIgnoreCase) ||
                core.Contains("Single", StringComparison.OrdinalIgnoreCase))
                return "Single Core";

            // Twin core (2 core)
            if (core.Contains("2 Core", StringComparison.OrdinalIgnoreCase) ||
                core.Contains("Twin", StringComparison.OrdinalIgnoreCase))
                return "Twin Core";

            // 3 or 4 core
            if (core.Contains("3 Core", StringComparison.OrdinalIgnoreCase) ||
                core.Contains("4 Core", StringComparison.OrdinalIgnoreCase) ||
                core.Contains("3.5 Core", StringComparison.OrdinalIgnoreCase))
                return "3-4 Core";

            // Default to Twin Core
            return "Twin Core";
        }

        private readonly Dictionary<string, Dictionary<string, Dictionary<string, SortedDictionary<double, int>>>> _cableTablesByMethod =
            new Dictionary<string, Dictionary<string, Dictionary<string, SortedDictionary<double, int>>>>(StringComparer.OrdinalIgnoreCase);

        private Dictionary<string, Dictionary<string, SortedDictionary<double, int>>> GetCableTableForLayingMethod(string? layingRaw)
        {
            string method = "In Air";
            if (!string.IsNullOrWhiteSpace(layingRaw))
            {
                if (layingRaw.Contains("Ground", StringComparison.OrdinalIgnoreCase) ||
                    layingRaw.Contains("Buried", StringComparison.OrdinalIgnoreCase) ||
                    layingRaw.Contains("Trench", StringComparison.OrdinalIgnoreCase))
                    method = "Ground";
                else if (layingRaw.Contains("Duct", StringComparison.OrdinalIgnoreCase) ||
                         layingRaw.Contains("Pipe", StringComparison.OrdinalIgnoreCase))
                    method = "Duct";
            }

            if (string.Equals(method, "In Air", StringComparison.OrdinalIgnoreCase))
                return cableCapacityTables;

            if (!_cableTablesByMethod.TryGetValue(method, out var table))
            {
                table = DatabaseLoader.LoadCableCapacityTables(method);
                if (table.Count == 0) table = cableCapacityTables;
                _cableTablesByMethod[method] = table;
            }
            return table;
        }

        /// <summary>
        /// Find minimum cable size that meets the required current considering laying method and IS 3961 derating factor.
        /// </summary>
        private (double size, int ratedCurrent, bool isOverflow) FindMinimumCableSize(
            string conductor, 
            string coreCategory, 
            double requiredCurrent,
            string? layingMethod = null,
            int groupedCircuits = 1)
        {
            var tables = GetCableTableForLayingMethod(layingMethod);
            if (!tables.ContainsKey(conductor))
                tables = cableCapacityTables;

            // Check if conductor exists in tables
            if (!tables.ContainsKey(conductor))
            {
                Console.WriteLine($"Warning: Conductor type '{conductor}' not found in capacity tables");
                return (0, 0, false);
            }

            var conductorTable = tables[conductor];

            // Check if core category exists
            if (!conductorTable.ContainsKey(coreCategory))
            {
                Console.WriteLine($"Warning: Core category '{coreCategory}' not found for {conductor}");
                return (0, 0, false);
            }

            var sizeTable = conductorTable[coreCategory];

            if (!sizeTable.Any())
            {
                Console.WriteLine($"Warning: No sizes found for {conductor} {coreCategory}");
                return (0, 0, false);
            }

            bool laidInGround = !string.IsNullOrWhiteSpace(layingMethod) &&
                (layingMethod.Contains("Ground", StringComparison.OrdinalIgnoreCase) ||
                 layingMethod.Contains("Buried", StringComparison.OrdinalIgnoreCase));

            // Find the smallest size whose derated ampacity meets or exceeds the required current
            foreach (var entry in sizeTable)
            {
                double derated = NetworkAnalyzer.ApplyDeratingFactor(entry.Value, 40.0, groupedCircuits, laidInGround);
                if (derated >= requiredCurrent)
                {
                    return (entry.Key, (int)Math.Round(derated), false);
                }
            }

            // If no size is sufficient, return the largest available (overflow condition)
            var largest = sizeTable.Last();
            double largestDerated = NetworkAnalyzer.ApplyDeratingFactor(largest.Value, 40.0, groupedCircuits, laidInGround);
            return (largest.Key, (int)Math.Round(largestDerated), true);
        }

        /// <summary>
        /// Find minimum cable size considering voltage drop
        /// </summary>
        private (double size, int ratedCurrent, bool isOverflow) FindMinimumCableSizeWithVoltageDrop(
            string conductor, 
            string coreCategory, 
            double requiredCurrent,
            Connector connector,
            double actualCurrent)
        {
            string laying = string.Join(" ",
                connector.Laying != null && connector.Laying.Count > 0 ? string.Join(" ", connector.Laying.Values) : "",
                connector.Properties?.GetValueOrDefault("Laying", "") ?? "").Trim();

            // First find minimum size based on derated current capacity
            var result = FindMinimumCableSize(conductor, coreCategory, requiredCurrent, laying);
            
            if (result.size <= 0) return result;

            // If voltage drop is disabled or length is 0, return the current capacity result
            double length = GetConnectorLength(connector);
            if (!ApplicationSettings.Instance.VoltageDropEnabled || length <= 0)
            {
                return result;
            }

            double allowedPercent = VoltageDropCalculator.GetAllowedVoltageDropPercentage(connector.TargetItem);
            bool isThreePhase = coreCategory.Contains("3-4") || coreCategory.Contains("Multi") ||
                string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase);
            double supplyV = isThreePhase ? 415.0 : 230.0;
            double pf = ApplicationSettings.GetPowerFactor(connector.TargetItem?.Name);

            // Check voltage drop compliance (3% lighting vs 5% power, with load power factor)
            if (VoltageDropCalculator.CheckVoltageDropCompliance(conductor, result.size, actualCurrent, length, isThreePhase, allowedPercent, supplyV, false, pf))
            {
                return result;
            }

            // If not compliant, try larger sizes
            if (!cableCapacityTables.ContainsKey(conductor) || !cableCapacityTables[conductor].ContainsKey(coreCategory))
            {
                return result;
            }

            var tables = GetCableTableForLayingMethod(laying);
            var sizeTable = (tables.ContainsKey(conductor) && tables[conductor].ContainsKey(coreCategory))
                ? tables[conductor][coreCategory]
                : cableCapacityTables[conductor][coreCategory];
            bool laidInGround = laying.Contains("Ground", StringComparison.OrdinalIgnoreCase) || laying.Contains("Buried", StringComparison.OrdinalIgnoreCase);
            
            // Start checking from the next size up
            foreach (var entry in sizeTable)
            {
                if (entry.Key > result.size)
                {
                    if (VoltageDropCalculator.CheckVoltageDropCompliance(conductor, entry.Key, actualCurrent, length, isThreePhase, allowedPercent, supplyV, false, pf))
                    {
                        double derated = NetworkAnalyzer.ApplyDeratingFactor(entry.Value, 40.0, 1, laidInGround);
                        Console.WriteLine($"Cable {GetConnectorName(connector)}: Upsized from {result.size} to {entry.Key} sq.mm for voltage drop compliance");
                        return (entry.Key, (int)Math.Round(derated), false);
                    }
                }
            }

            // If we reach here, even the largest cable doesn't meet voltage drop requirements
            var largest = sizeTable.Last();
            double largestDerated = NetworkAnalyzer.ApplyDeratingFactor(largest.Value, 40.0, 1, laidInGround);
            Console.WriteLine($"Cable {GetConnectorName(connector)}: Largest size {largest.Key} sq.mm still fails voltage drop check");
            return (largest.Key, (int)Math.Round(largestDerated), true);
        }

        /// <summary>
        /// Parse wire system information from conductor size string
        /// </summary>
        private (int wireCount, double mainSize, double earthSize, string systemType) ParseWireSystem(string conductorSize)
        {
            if (string.IsNullOrWhiteSpace(conductorSize))
                return (0, 0, 0, "Unknown");

            // Normalize spacing
            conductorSize = conductorSize.Trim();

            // Handle mixed systems like "2 x 2.5 + 1 x 1.5 sq.mm"
            if (conductorSize.Contains("+"))
            {
                var parts = conductorSize.Split('+');
                if (parts.Length == 2)
                {
                    var mainPart = parts[0].Trim();
                    var earthPart = parts[1].Trim();

                    var (mainCount, mainSize) = ExtractWireInfo(mainPart);
                    var (earthCount, earthSize) = ExtractWireInfo(earthPart);

                    if (mainCount > 0 && mainSize > 0 && earthCount > 0 && earthSize > 0)
                    {
                        int totalWires = mainCount + earthCount;
                        string systemType = DetermineSystemType(totalWires, true);
                        return (totalWires, mainSize, earthSize, systemType);
                    }
                }
            }
            else
            {
                // Handle simple systems like "3 x 2.5 sq.mm"
                var (count, size) = ExtractWireInfo(conductorSize);
                if (count > 0 && size > 0)
                {
                    string systemType = DetermineSystemType(count, false);
                    return (count, size, 0, systemType);
                }
            }

            return (0, 0, 0, "Unknown");
        }

        /// <summary>
        /// Extract wire count and size from a single part like "2 x 2.5 sq.mm"
        /// </summary>
        private (int count, double size) ExtractWireInfo(string part)
        {
            if (string.IsNullOrWhiteSpace(part))
                return (0, 0);

            // Split on 'x' or 'X'
            var segments = part.Split(new[] { 'x', 'X' }, StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length >= 2)
            {
                // Extract count (first part)
                var countMatch = Regex.Match(segments[0], @"\d+");
                // Extract size (second part)
                var sizeMatch = Regex.Match(segments[1], @"\d+\.?\d*");

                if (countMatch.Success && sizeMatch.Success)
                {
                    int count = int.Parse(countMatch.Value);
                    double size = double.Parse(sizeMatch.Value);
                    return (count, size);
                }
            }

            return (0, 0);
        }

        /// <summary>
        /// Determine system type based on wire count
        /// </summary>
        private string DetermineSystemType(int wireCount, bool hasSeparateEarth)
        {
            if (hasSeparateEarth)
            {
                return wireCount switch
                {
                    3 => "2-wire + earth", // 2 main + 1 earth
                    4 => "2-wire + earth", // 2 main + 2 earth
                    5 => "3-wire + earth", // 3 main + 2 earth
                    6 => "4-wire + earth", // 4 main + 2 earth
                    7 => "5-wire + earth", // 5 main + 2 earth
                    _ => $"{wireCount}-wire mixed"
                };
            }
            else
            {
                return wireCount switch
                {
                    2 => "2-wire",
                    3 => "3-wire",
                    4 => "4-wire",
                    _ => $"{wireCount}-wire"
                };
            }
        }

        /// <summary>
        /// Get priority score for sorting wire systems (closer match to target system is better)
        /// </summary>
        private int GetWireSystemPriority(string conductorSize, (int wireCount, double mainSize, double earthSize, string systemType) targetSystem)
        {
            var currentSystem = ParseWireSystem(conductorSize);
            
            // Mismatch in wire count is bad
            if (currentSystem.wireCount != targetSystem.wireCount)
                return 1000 + Math.Abs(currentSystem.wireCount - targetSystem.wireCount);
            
            // Mismatch in system type is bad
            if (currentSystem.systemType != targetSystem.systemType)
                return 500;

            // Match is good, sort by main size (smallest first)
            return (int)(currentSystem.mainSize * 10);
        }

        /// <summary>
        /// Find minimum wire size considering voltage drop
        /// </summary>
        private (double size, int ratedCurrent, bool isOverflow) FindMinimumWireSizeWithVoltageDrop(
            double requiredCurrent,
            Connector connector,
            double actualCurrent,
            (int wireCount, double mainSize, double earthSize, string systemType) systemInfo)
        {
            // Find minimum size based on current capacity
            var result = FindMinimumWireSize(requiredCurrent);
            
            if (result.size <= 0) return result;

            // If voltage drop is disabled or length is 0, return the current capacity result
            if (!ApplicationSettings.Instance.VoltageDropEnabled || connector.Length <= 0)
            {
                return result;
            }

            // Determine conductor material
            string conductor = "Copper"; // Default
            if (connector.Properties.ContainsKey("MaterialType"))
            {
                var materialType = connector.Properties["MaterialType"];
                if (materialType.Contains("Al", StringComparison.OrdinalIgnoreCase) || 
                    materialType.Contains("Aluminium", StringComparison.OrdinalIgnoreCase))
                {
                    conductor = "Aluminium";
                }
            }

            bool isThreePhaseWire = systemInfo.wireCount >= 5 ||
                string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase);
            double allowedPercent = VoltageDropCalculator.GetAllowedVoltageDropPercentage(connector.TargetItem);
            double pf = ApplicationSettings.GetPowerFactor(connector.TargetItem?.Name);
            double wireLength = GetConnectorLength(connector);

            // Check voltage drop compliance with IS 732 lighting (3%) / power (5%) & 3-phase support
            if (wireLength <= 0 || VoltageDropCalculator.CheckVoltageDropCompliance(conductor, result.size, actualCurrent, wireLength, isThreePhase: isThreePhaseWire, maxAllowedVoltageDropPercent: allowedPercent, isWire: true, powerFactor: pf))
            {
                return result;
            }

            // If not compliant, try larger sizes
            if (wireCapacityTable == null) return result;

            // Get all available wire sizes sorted
            var availableSizes = wireCapacityTable.Keys.OrderBy(k => k).ToList();
            
            // Start checking from the next size up
            foreach (var size in availableSizes)
            {
                if (size > result.size)
                {
                    if (VoltageDropCalculator.CheckVoltageDropCompliance(conductor, size, actualCurrent, wireLength, isThreePhase: isThreePhaseWire, maxAllowedVoltageDropPercent: allowedPercent, isWire: true, powerFactor: pf))
                    {
                        double derated = NetworkAnalyzer.ApplyDeratingFactor(wireCapacityTable[size], 40.0, 1, false);
                        Console.WriteLine($"Wire {GetConnectorName(connector)}: Upsized from {result.size} to {size} sq.mm for voltage drop compliance");
                        return (size, (int)Math.Round(derated), false);
                    }
                }
            }

            // If we reach here, even the largest wire doesn't meet voltage drop requirements
            var largestSize = availableSizes.Last();
            double largestDeratedWire = NetworkAnalyzer.ApplyDeratingFactor(wireCapacityTable[largestSize], 40.0, 1, false);
            Console.WriteLine($"Wire {GetConnectorName(connector)}: Largest size {largestSize} sq.mm still fails voltage drop check");
            return (largestSize, (int)Math.Round(largestDeratedWire), true);
        }

        /// <summary>
        /// Find minimum wire size that meets the required current (with IS 3961 conduit derating applied).
        /// </summary>
        private (double size, int ratedCurrent, bool isOverflow) FindMinimumWireSize(double requiredCurrent)
        {
            if (wireCapacityTable == null || !wireCapacityTable.Any())
            {
                Console.WriteLine("Warning: Wire capacity table is empty");
                return (0, 0, false);
            }

            // Find the smallest size whose derated ampacity meets or exceeds the required current
            foreach (var entry in wireCapacityTable.OrderBy(k => k.Key))
            {
                double derated = NetworkAnalyzer.ApplyDeratingFactor(entry.Value, 40.0, 1, false);
                if (derated >= requiredCurrent)
                {
                    return (entry.Key, (int)Math.Round(derated), false);
                }
            }

            // If no size is sufficient, return the largest available (overflow condition)
            var largest = wireCapacityTable.OrderBy(k => k.Key).Last();
            double largestDerated = NetworkAnalyzer.ApplyDeratingFactor(largest.Value, 40.0, 1, false);
            return (largest.Key, (int)Math.Round(largestDerated), true);
        }

        /// <summary>
        /// Select optimal wiring option from database
        /// </summary>
        private Dictionary<string, string> SelectOptimalWiring(
            List<Dictionary<string, string>> options, 
            double requiredCurrent,
            (int wireCount, double mainSize, double earthSize, string systemType) targetSystem,
            Connector connector,
            double actualCurrent)
        {
            // Filter options that meet the minimum size requirement
            // We need to parse each option's conductor size to get the main size
            var suitableOptions = new List<Dictionary<string, string>>();
            
            // Determine minimum main size needed
            var minSizeResult = FindMinimumWireSizeWithVoltageDrop(requiredCurrent, connector, actualCurrent, targetSystem);
            double minMainSize = minSizeResult.size;

            foreach (var option in options)
            {
                var optionSizeStr = option["Conductor Size"]?.ToString();
                var optionSystem = ParseWireSystem(optionSizeStr);
                
                // Must match wire count and system type
                if (optionSystem.wireCount == targetSystem.wireCount && 
                    optionSystem.systemType == targetSystem.systemType &&
                    optionSystem.mainSize >= minMainSize)
                {
                    suitableOptions.Add(option);
                }
            }

            if (!suitableOptions.Any())
            {
                // Fallback: try to find any option with sufficient main size, even if system type is slightly different (but wire count should match)
                suitableOptions = options.Where(option => 
                {
                    var optionSizeStr = option["Conductor Size"]?.ToString();
                    var optionSystem = ParseWireSystem(optionSizeStr);
                    return optionSystem.wireCount == targetSystem.wireCount && optionSystem.mainSize >= minMainSize;
                }).ToList();
            }

            if (!suitableOptions.Any())
            {
                // Last resort: just find largest available
                return options.OrderByDescending(option => 
                {
                    var optionSizeStr = option["Conductor Size"]?.ToString();
                    var optionSystem = ParseWireSystem(optionSizeStr);
                    return optionSystem.mainSize;
                }).FirstOrDefault();
            }

            // Select the one with the smallest main size that meets requirements (most economical)
            return suitableOptions.OrderBy(option => 
            {
                var optionSizeStr = option["Conductor Size"]?.ToString();
                var optionSystem = ParseWireSystem(optionSizeStr);
                return optionSystem.mainSize;
            }).FirstOrDefault();
        }



        /// <summary>
        /// Get a readable name for the connector
        /// </summary>
        private string GetConnectorName(Connector connector)
        {
            string source = connector.SourceItem?.Name ?? "Unknown";
            string target = connector.TargetItem?.Name ?? "Unknown";
            return $"{source}->{target}";
        }

        #region Cumulative Voltage Drop

        /// <summary>
        /// Class to store a complete path from Source to Load with voltage drop information
        /// </summary>
        public class VoltageDropPath
        {
            public CanvasItem SourceItem { get; set; }
            public CanvasItem LoadItem { get; set; }
            public List<Connector> Connectors { get; set; } = new List<Connector>();
            public double TotalLengthMeters { get; set; }
            public double CumulativeVoltageDrop { get; set; }
            public double CumulativeVoltageDropPercent { get; set; }
            public double SupplyVoltage { get; set; }
            public bool IsCompliant { get; set; }
            
            public override string ToString()
            {
                var connectorNames = Connectors.Select(c => $"{c.SourceItem?.Name ?? "?"}->{c.TargetItem?.Name ?? "?"}");
                return $"[{string.Join(" -> ", connectorNames)}] VD={CumulativeVoltageDrop:F3}V ({CumulativeVoltageDropPercent:F2}%)";
            }
        }

        // Storage for paths and cumulative VD info per connector
        private Dictionary<CanvasItem, List<VoltageDropPath>> loadPaths = new Dictionary<CanvasItem, List<VoltageDropPath>>();
        private Dictionary<Connector, double> connectorUpstreamVD = new Dictionary<Connector, double>();
        private Dictionary<Connector, double> connectorUpstreamVDPercent = new Dictionary<Connector, double>();

        /// <summary>
        /// Discover all paths from Source/DG/Substation roots to Load items across sheets (including Portals and mixed voltage tiers)
        /// </summary>
        private void DiscoverVoltagePaths()
        {
            Console.WriteLine("\n========== CUMULATIVE VOLTAGE DROP: PATH DISCOVERY ==========");
            loadPaths.Clear();
            connectorUpstreamVD.Clear();
            connectorUpstreamVDPercent.Clear();

            // Find all Source items plus standalone DG Set / substation roots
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
                sources.AddRange(allItems.Where(item =>
                    item.Name == "DG Set" &&
                    !allConnectors.Any(c => c.TargetItem == item)));
            }
            Console.WriteLine($"Found {sources.Count} Source item(s)");

            // Find all Load items using shared load detection (Power, Power / Sweep, Wattage / Spec, Capacity, kW, TR)
            var loads = allItems.Where(item =>
                NetworkAnalyzer.IsLoadEquipment(item) && NetworkAnalyzer.TryParseLoadWatts(item, out _)).ToList();
            Console.WriteLine($"Found {loads.Count} Load item(s)");

            // For each source, trace all paths to loads
            foreach (var source in sources)
            {
                Console.WriteLine($"\n--- Tracing paths from Source: {source.Name} (ID: {source.UniqueID}) ---");

                double supplyVoltage = GetItemOutputNominalVoltage(source, 230.0);
                Console.WriteLine($"Supply Voltage: {supplyVoltage}V");

                var sourceConnectors = allConnectors.Where(c => c.SourceItem == source && !IsEarthingConnector(c)).ToList();
                Console.WriteLine($"Found {sourceConnectors.Count} outgoing connector(s) from Source");

                foreach (var startConnector in sourceConnectors)
                {
                    TracePath(startConnector, source, supplyVoltage, supplyVoltage, new List<Connector>(), new HashSet<string>());
                }
            }

            int totalPaths = loadPaths.Values.Sum(p => p.Count);
            int compliantPaths = loadPaths.Values.SelectMany(p => p).Count(p => p.IsCompliant);
            Console.WriteLine($"\n========== PATH DISCOVERY COMPLETE ==========");
            Console.WriteLine($"Total paths found: {totalPaths}");
            Console.WriteLine($"Compliant paths: {compliantPaths}");
            Console.WriteLine($"Non-compliant paths: {totalPaths - compliantPaths}");
            Console.WriteLine("===============================================\n");
        }

        private static double GetItemOutputNominalVoltage(CanvasItem? item, double fallbackVoltage)
        {
            if (item == null) return fallbackVoltage;
            var props = item.Properties?.FirstOrDefault();

            if (item.Name == "Source" && props != null)
            {
                string type = props.GetValueOrDefault("Type", "");
                string volt = props.GetValueOrDefault("Voltage", "");
                if (volt.Contains("11000") || volt.Contains("11 kV", StringComparison.OrdinalIgnoreCase)) return 11000.0;
                if (volt.Contains("33000") || volt.Contains("33 kV", StringComparison.OrdinalIgnoreCase)) return 33000.0;
                if (volt.Contains("440")) return 440.0;
                if (volt.Contains("415") || type.Contains("3-phase", StringComparison.OrdinalIgnoreCase)) return 415.0;
                return 230.0;
            }

            if (item.Name == "VCB Panel") return 11000.0;
            if (item.Name == "Transformer" || item.Name == "DG Set" ||
                (item.Name != null && (item.Name.Contains("VTPN") || item.Name.Contains("Cubical Panel") || item.Name.Contains("Rising Mains"))))
                return 415.0;

            if (item.Name == "HTPN" || (item.Name != null && item.Name.Contains("HTPN")))
                return 230.0;

            if (item.Name == "SPN DB")
                return 230.0;

            if (item.Name == "Main Switch" || item.Name == "Change Over Switch")
            {
                string volt = props?.GetValueOrDefault("Voltage", "") ?? "";
                string pole = props?.GetValueOrDefault("Pole", "") ?? "";
                if (volt.Contains("DP", StringComparison.OrdinalIgnoreCase) || pole.Contains("DP", StringComparison.OrdinalIgnoreCase) || volt.Contains("230"))
                    return 230.0;
                if (volt.Contains("415") || volt.Contains("TP", StringComparison.OrdinalIgnoreCase) || pole.Contains("TP", StringComparison.OrdinalIgnoreCase))
                    return 415.0;
            }

            return fallbackVoltage;
        }

        private static double ResolveConnectorNominalVoltage(Connector connector, double currentBranchVoltage)
        {
            var src = connector.SourceItem;
            string phase = connector.CurrentValues?.GetValueOrDefault("Phase", "") ?? "";
            if (string.Equals(phase, "R", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(phase, "Y", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(phase, "B", StringComparison.OrdinalIgnoreCase))
            {
                return 230.0;
            }

            if (src != null)
            {
                if (src.Name == "VCB Panel") return 11000.0;
                if (src.Name == "Transformer") return 415.0;
                if (src.Name == "SPN DB" || (src.Name != null && src.Name.Contains("HTPN"))) return 230.0;
                if (src.Name == "Source" || src.Name == "DG Set") return GetItemOutputNominalVoltage(src, currentBranchVoltage);
                if (src.Name == "UPS")
                {
                    string cfg = src.Properties?.FirstOrDefault()?.GetValueOrDefault("Phase Configuration", "") ?? "";
                    return cfg.Contains("3-Ph Out", StringComparison.OrdinalIgnoreCase) ? 415.0 : 230.0;
                }
                if (src.Name == "Busbar Chamber")
                {
                    string bars = src.Properties?.FirstOrDefault()?.GetValueOrDefault("Bars", "4") ?? "4";
                    if (bars == "2") return 230.0;
                }
            }

            if (string.Equals(phase, "ALL", StringComparison.OrdinalIgnoreCase))
                return currentBranchVoltage >= 3300.0 ? currentBranchVoltage : 415.0;

            return currentBranchVoltage;
        }

        /// <summary>
        /// Recursively trace paths from a connector to all reachable loads (handles Portals and voltage tier changes).
        /// </summary>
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

        private void TracePath(Connector connector, CanvasItem source, double rootVoltage, double currentBranchVoltage,
            List<Connector> currentPath, HashSet<string> visited)
        {
            if (IsEarthingConnector(connector)) return;

            // Include SourcePointKey and TargetPointKey so multi-section Cubical Panels or multi-way links don't collide
            string connectorKey = $"{connector.SourceItem?.UniqueID}:{connector.SourcePointKey}->{connector.TargetItem?.UniqueID}:{connector.TargetPointKey}";
            if (visited.Contains(connectorKey))
            {
                return;
            }
            visited.Add(connectorKey);

            var newPath = new List<Connector>(currentPath) { connector };
            var targetItem = connector.TargetItem;
            if (targetItem == null)
            {
                return;
            }

            double nextBranchVoltage = targetItem.Name switch
            {
                "Transformer" => 415.0,
                "HTPN" or "SPN DB" => 230.0,
                "DG Set" => 415.0,
                _ => ResolveConnectorNominalVoltage(connector, currentBranchVoltage)
            };

            if (NetworkAnalyzer.IsLoadEquipment(targetItem) && NetworkAnalyzer.TryParseLoadWatts(targetItem, out _))
            {
                var vdPath = CreateVoltageDropPath(source, targetItem, newPath, rootVoltage);
                if (!loadPaths.ContainsKey(targetItem))
                {
                    loadPaths[targetItem] = new List<VoltageDropPath>();
                }
                loadPaths[targetItem].Add(vdPath);

                Console.WriteLine($"  PATH FOUND: {source.Name} -> {targetItem.Name}");
                Console.WriteLine($"    Connectors: {newPath.Count}, Length: {vdPath.TotalLengthMeters:F2}m, Cumulative VD%: {vdPath.CumulativeVoltageDropPercent:F2}% ({vdPath.CumulativeVoltageDrop:F3}V), Compliant: {vdPath.IsCompliant}");
            }

            // Bridge across paired Portal nodes seamlessly for multi-sheet paths
            if (targetItem.Name == "Portal")
            {
                string netId = targetItem.Properties?.FirstOrDefault()?.GetValueOrDefault("NetId", "")?.Trim() ?? "";
                if (!string.IsNullOrEmpty(netId))
                {
                    var sameNet = allItems.Where(i =>
                        i.Name == "Portal" &&
                        i.UniqueID != targetItem.UniqueID &&
                        string.Equals(i.Properties?.FirstOrDefault()?.GetValueOrDefault("NetId", "")?.Trim(), netId, StringComparison.OrdinalIgnoreCase))
                        .ToList();

                    if (sameNet.Count == 1)
                    {
                        var counterpart = sameNet[0];
                        var portalOutgoing = allConnectors.Where(c => c.SourceItem == counterpart && !IsEarthingConnector(c)).ToList();
                        foreach (var outC in portalOutgoing)
                        {
                            TracePath(outC, source, rootVoltage, nextBranchVoltage, newPath, new HashSet<string>(visited));
                        }
                        return;
                    }
                }
            }

            var outgoingConnectors = allConnectors.Where(c => c.SourceItem == targetItem && !IsEarthingConnector(c)).ToList();
            foreach (var outConnector in outgoingConnectors)
            {
                TracePath(outConnector, source, rootVoltage, nextBranchVoltage, newPath, new HashSet<string>(visited));
            }
        }

        /// <summary>
        /// Create a VoltageDropPath object with per-segment mixed-voltage percentage accumulation (11kV / 415V / 230V)
        /// </summary>
        private VoltageDropPath CreateVoltageDropPath(CanvasItem source, CanvasItem load,
            List<Connector> connectors, double supplyVoltage)
        {
            var path = new VoltageDropPath
            {
                SourceItem = source,
                LoadItem = load,
                Connectors = connectors,
                SupplyVoltage = supplyVoltage
            };

            double cumulativeVDVolts = 0;
            double cumulativeVDPercent = 0;
            double totalLength = 0;
            double branchVoltage = supplyVoltage;

            foreach (var connector in connectors)
            {
                double connectorLength = GetConnectorLength(connector);
                totalLength += connectorLength;

                double segmentNominalVoltage = ResolveConnectorNominalVoltage(connector, branchVoltage);
                if (segmentNominalVoltage <= 0) segmentNominalVoltage = supplyVoltage > 0 ? supplyVoltage : 230.0;

                double segmentVD = CalculateConnectorVoltageDrop(connector);
                double segmentPercent = (segmentVD / segmentNominalVoltage) * 100.0;

                if (!connectorUpstreamVD.ContainsKey(connector))
                {
                    connectorUpstreamVD[connector] = cumulativeVDVolts;
                    connectorUpstreamVDPercent[connector] = cumulativeVDPercent;
                }

                cumulativeVDVolts += segmentVD;
                cumulativeVDPercent += segmentPercent;

                if (connector.TargetItem?.Name == "Transformer")
                    branchVoltage = 415.0;
                else if (connector.TargetItem?.Name is "SPN DB" or "HTPN")
                    branchVoltage = 230.0;
                else
                    branchVoltage = segmentNominalVoltage;
            }

            path.TotalLengthMeters = totalLength;
            path.CumulativeVoltageDrop = cumulativeVDVolts;
            path.CumulativeVoltageDropPercent = cumulativeVDPercent;
            double allowedPercent = VoltageDropCalculator.GetAllowedVoltageDropPercentage(load);
            path.IsCompliant = path.CumulativeVoltageDropPercent <= allowedPercent;

            return path;
        }

        /// <summary>
        /// Calculate voltage drop for a single connector segment
        /// </summary>
        /// <summary>
        /// Get the length of a connector, checking both the Length property and Properties dictionary
        /// </summary>
        private double GetConnectorLength(Connector connector)
        {
            // First check the direct Length property
            if (connector.Length > 0)
            {
                return connector.Length;
            }

            // Then check Properties["Length"] (from frontend Properties Panel)
            if (connector.Properties != null && connector.Properties.ContainsKey("Length"))
            {
                string lengthStr = connector.Properties["Length"];
                // Handle cases like "10", "10.5", "10 m", "10 m."
                var lenMatch = System.Text.RegularExpressions.Regex.Match(lengthStr ?? "", @"(\d+(?:\.\d+)?)");
                if (lenMatch.Success && double.TryParse(lenMatch.Groups[1].Value, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double length) && length > 0)
                {
                    return length;
                }
            }

            return 0;
        }

        private double CalculateConnectorVoltageDrop(Connector connector)
        {
            double length = GetConnectorLength(connector);

            if (connector.Properties == null || !connector.Properties.Any())
            {
                return 0;
            }
            
            if (length <= 0)
            {
                return 0;
            }

            try
            {
                // Get current from connector CurrentValues
                double current = 0;
                if (connector.CurrentValues != null && connector.CurrentValues.ContainsKey("Current"))
                {
                    string currentStr = connector.CurrentValues["Current"];
                    double.TryParse(currentStr.Split(' ')[0], out current);
                }

                if (current <= 0)
                {
                    return 0;
                }

                // Get conductor properties
                string conductor = connector.Properties.ContainsKey("Material") ? connector.Properties["Material"] :
                                  (connector.Properties.ContainsKey("Conductor") ? connector.Properties["Conductor"] : "Copper");

                bool isWire = connector.MaterialType == "Wiring" || connector.Properties.ContainsKey("Conductor Size");

                // Get size
                double size = 0;
                if (isWire && connector.Properties.ContainsKey("Conductor Size"))
                {
                    var system = ParseWireSystem(connector.Properties["Conductor Size"]);
                    size = system.mainSize;
                }
                else if (connector.Properties.ContainsKey("Size"))
                {
                    string sizeStr = connector.Properties["Size"];
                    var match = Regex.Match(sizeStr, @"[\d]+(\.[\d]+)?");
                    if (match.Success)
                    {
                        double.TryParse(match.Value, out size);
                    }
                }

                if (size <= 0)
                {
                    return 0;
                }

                // Calculate voltage drop using the corrected length, phase, and load power factor
                double pf = ApplicationSettings.GetPowerFactor(connector.TargetItem?.Name);
                double voltageDrop = 0;
                if (isWire)
                {
                    bool isThreePhaseWire = false;
                    if (connector.Properties.TryGetValue("Conductor Size", out var cs))
                        isThreePhaseWire = ParseWireSystem(cs).wireCount >= 5;
                    if (string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase))
                        isThreePhaseWire = true;
                    voltageDrop = VoltageDropCalculator.CalculateWireVoltageDrop(conductor, size, current, length, isThreePhaseWire, pf);
                }
                else
                {
                    string coreCategory = connector.Properties.ContainsKey("Core") ? connector.Properties["Core"] : "Twin Core";
                    bool isThreePhaseCable = string.Equals(connector.CurrentValues?.GetValueOrDefault("Phase", ""), "ALL", StringComparison.OrdinalIgnoreCase) ||
                        (!string.IsNullOrWhiteSpace(coreCategory) && (coreCategory.Contains("3") || coreCategory.Contains("4") || coreCategory.Contains("Multi")));
                    voltageDrop = VoltageDropCalculator.CalculateCableVoltageDrop(conductor, size, current, length, isThreePhaseCable, pf);
                }

                return voltageDrop;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error calculating VD for connector: {ex.Message}");
                return 0;
            }
        }

        /// <summary>
        /// Get the upstream cumulative voltage drop for a connector
        /// </summary>
        public double GetUpstreamVoltageDrop(Connector connector)
        {
            if (connectorUpstreamVD.ContainsKey(connector))
            {
                return connectorUpstreamVD[connector];
            }
            return 0;
        }

        /// <summary>
        /// Get the maximum allowed voltage drop for a connector considering upstream VD
        /// </summary>
        public double GetRemainingVDBudget(Connector connector, double supplyVoltage)
        {
            double maxAllowedPercent = VoltageDropCalculator.GetAllowedVoltageDropPercentage(connector?.TargetItem);
            double upstreamPercent = (connector != null && connectorUpstreamVDPercent.TryGetValue(connector, out double pct))
                ? pct
                : (supplyVoltage > 0 ? (GetUpstreamVoltageDrop(connector) / supplyVoltage) * 100.0 : 0.0);
            double remainingPercent = Math.Max(0, maxAllowedPercent - upstreamPercent);
            double segmentV = connector != null ? ResolveConnectorNominalVoltage(connector, supplyVoltage) : supplyVoltage;
            return segmentV * (remainingPercent / 100.0);
        }

        /// <summary>
        /// Print detailed cumulative voltage drop report for debugging
        /// </summary>
        public void PrintCumulativeVDReport()
        {
            Console.WriteLine("\n========== CUMULATIVE VOLTAGE DROP REPORT ==========");
            
            double maxAllowedPercent = ApplicationSettings.Instance.MaxPowerVoltageDropPercentage > 0
                ? ApplicationSettings.Instance.MaxPowerVoltageDropPercentage
                : ApplicationSettings.Instance.MaxVoltageDropPercentage;
            double maxLightPercent = ApplicationSettings.Instance.MaxLightingVoltageDropPercentage > 0
                ? ApplicationSettings.Instance.MaxLightingVoltageDropPercentage
                : 3.0;
            Console.WriteLine($"Max Allowed Voltage Drop (IS 732): {maxLightPercent:F1}% Lighting / {maxAllowedPercent:F1}% Power\n");

            if (loadPaths.Count == 0)
            {
                Console.WriteLine("No paths discovered. Run DiscoverVoltagePaths() first.");
                return;
            }

            foreach (var kvp in loadPaths)
            {
                var load = kvp.Key;
                var paths = kvp.Value;

                Console.WriteLine($"LOAD: {load.Name}");
                Console.WriteLine($"  Power: {load.Properties?.FirstOrDefault()?.GetValueOrDefault("Power", "?")}");
                Console.WriteLine($"  Paths to this load: {paths.Count}");

                foreach (var path in paths)
                {
                    Console.WriteLine($"\n  Path from {path.SourceItem?.Name}:");
                    Console.WriteLine($"  ┌─────────────────────────────────────────────────────────────");

                    double cumulativeVD = 0;
                    double cumulativeVDPercent = 0;
                    double branchV = path.SupplyVoltage;
                    for (int i = 0; i < path.Connectors.Count; i++)
                    {
                        var conn = path.Connectors[i];
                        double segV = ResolveConnectorNominalVoltage(conn, branchV);
                        double segmentVD = CalculateConnectorVoltageDrop(conn);
                        cumulativeVD += segmentVD;
                        cumulativeVDPercent += segV > 0 ? (segmentVD / segV * 100.0) : 0.0;
                        if (conn.TargetItem?.Name == "Transformer") branchV = 415.0;
                        else if (conn.TargetItem?.Name is "SPN DB" or "HTPN") branchV = 230.0;
                        else branchV = segV;

                        string connName = GetConnectorName(conn);
                        string size = "";
                        if (conn.Properties != null)
                        {
                            if (conn.Properties.ContainsKey("Size"))
                                size = conn.Properties["Size"];
                            else if (conn.Properties.ContainsKey("Conductor Size"))
                                size = conn.Properties["Conductor Size"];
                        }
                        
                        double current = 0;
                        if (conn.CurrentValues != null && conn.CurrentValues.ContainsKey("Current"))
                        {
                            double.TryParse(conn.CurrentValues["Current"].Split(' ')[0], out current);
                        }

                        Console.WriteLine($"  │ {i + 1}. {connName}");
                        Console.WriteLine($"  │    Size: {size}, Length: {GetConnectorLength(conn):F2}m, Current: {current:F2}A, V_nom: {segV:F0}V");
                        Console.WriteLine($"  │    Segment VD: {segmentVD:F3}V, Cumulative VD: {cumulativeVD:F3}V ({cumulativeVDPercent:F2}%)");
                    }

                    Console.WriteLine($"  └─────────────────────────────────────────────────────────────");
                    Console.WriteLine($"  TOTAL: VD = {path.CumulativeVoltageDrop:F3}V ({path.CumulativeVoltageDropPercent:F2}%) - {(path.IsCompliant ? "✓ COMPLIANT" : "✗ EXCEEDS LIMIT")}");
                }
                Console.WriteLine();
            }

            // Summary
            var allPaths = loadPaths.Values.SelectMany(p => p).ToList();
            var nonCompliantPaths = allPaths.Where(p => !p.IsCompliant).ToList();

            Console.WriteLine("========== SUMMARY ==========");
            Console.WriteLine($"Total paths: {allPaths.Count}");
            Console.WriteLine($"Compliant paths: {allPaths.Count - nonCompliantPaths.Count}");
            Console.WriteLine($"Non-compliant paths: {nonCompliantPaths.Count}");

            if (nonCompliantPaths.Any())
            {
                Console.WriteLine("\n⚠ NON-COMPLIANT PATHS:");
                foreach (var path in nonCompliantPaths)
                {
                    Console.WriteLine($"  - {path.SourceItem?.Name} -> {path.LoadItem?.Name}: {path.CumulativeVoltageDropPercent:F2}% (max: {maxAllowedPercent}%)");
                }
            }

            Console.WriteLine("====================================\n");
        }

        /// <summary>
        /// Analyze voltage drop without modifying the network (for reporting)
        /// </summary>
        public void AnalyzeVoltageDrop()
        {
            DiscoverVoltagePaths();
        }

        /// <summary>
        /// Get structured data for the cumulative voltage drop report
        /// </summary>
        public CumulativeReportData GetCumulativeReportData()
        {
            var data = new CumulativeReportData
            {
                MaxAllowedPercent = ApplicationSettings.Instance.MaxPowerVoltageDropPercentage > 0
                    ? ApplicationSettings.Instance.MaxPowerVoltageDropPercentage
                    : ApplicationSettings.Instance.MaxVoltageDropPercentage,
                ProcessLogs = new List<string>(_processLogs)
            };

            if (loadPaths.Count == 0) return data;

            foreach (var kvp in loadPaths)
            {
                var load = kvp.Key;
                var paths = kvp.Value;
                var loadData = new LoadReportData
                {
                    LoadName = load.Name,
                    Power = load.Properties?.FirstOrDefault()?.GetValueOrDefault("Power", "?")
                };

                foreach (var path in paths)
                {
                    var pathData = new PathReportData
                    {
                        SourceName = path.SourceItem?.Name,
                        SupplyVoltage = path.SupplyVoltage,
                        TotalVD = path.CumulativeVoltageDrop,
                        TotalVDPercent = path.CumulativeVoltageDropPercent,
                        IsCompliant = path.IsCompliant
                    };

                    double cumulativeVD = 0;
                    double cumulativeVDPercent = 0;
                    double reportBranchV = path.SupplyVoltage;
                    for (int i = 0; i < path.Connectors.Count; i++)
                    {
                        var conn = path.Connectors[i];
                        double segV = ResolveConnectorNominalVoltage(conn, reportBranchV);
                        double segmentVD = CalculateConnectorVoltageDrop(conn);
                        cumulativeVD += segmentVD;
                        cumulativeVDPercent += segV > 0 ? (segmentVD / segV * 100.0) : 0.0;
                        if (conn.TargetItem?.Name == "Transformer") reportBranchV = 415.0;
                        else if (conn.TargetItem?.Name is "SPN DB" or "HTPN") reportBranchV = 230.0;
                        else reportBranchV = segV;

                        string size = "";
                        if (conn.Properties != null)
                        {
                            if (conn.Properties.ContainsKey("Size"))
                                size = conn.Properties["Size"];
                            else if (conn.Properties.ContainsKey("Conductor Size"))
                                size = conn.Properties["Conductor Size"];
                        }
                        
                        double current = 0;
                        if (conn.CurrentValues != null && conn.CurrentValues.ContainsKey("Current"))
                        {
                            double.TryParse(conn.CurrentValues["Current"].Split(' ')[0], out current);
                        }

                        pathData.Segments.Add(new SegmentReportData
                        {
                            Name = GetConnectorName(conn),
                            Size = size,
                            Length = GetConnectorLength(conn),
                            Current = current,
                            SegmentVD = segmentVD,
                            CumulativeVD = cumulativeVD,
                            CumulativeVDPercent = cumulativeVDPercent
                        });
                    }
                    loadData.Paths.Add(pathData);
                }
                data.Loads.Add(loadData);
            }

            var allPaths = loadPaths.Values.SelectMany(p => p).ToList();
            data.TotalPaths = allPaths.Count;
            data.NonCompliantPaths = allPaths.Count(p => !p.IsCompliant);
            data.CompliantPaths = data.TotalPaths - data.NonCompliantPaths;

            return data;
        }

        /// <summary>
        /// Check if any path to a load exceeds the voltage drop limit
        /// </summary>
        public bool HasVoltageDropViolation()
        {
            return loadPaths.Values.SelectMany(p => p).Any(p => !p.IsCompliant);
        }

        /// <summary>
        /// Get all connectors that are on non-compliant paths
        /// </summary>
        public List<Connector> GetConnectorsOnNonCompliantPaths()
        {
            var result = new HashSet<Connector>();
            foreach (var path in loadPaths.Values.SelectMany(p => p).Where(p => !p.IsCompliant))
            {
                foreach (var connector in path.Connectors)
                {
                    result.Add(connector);
                }
            }
            return result.ToList();
        }

        /// <summary>
        /// Try to upsize a cable/wire to reduce voltage drop for cumulative VD compliance
        /// </summary>
        /// <summary>
        /// Try to upsize a cable/wire to reduce voltage drop for cumulative VD compliance
        /// </summary>
        private bool TryUpsizeCableForCumulativeVD(Connector connector)
        {
            if (connector.Properties == null || !connector.Properties.Any())
            {
                LogProcess($"  {GetConnectorName(connector)}: No properties, cannot upsize");
                return false;
            }

            try
            {
                // Determine if this is a wire or cable
                bool isWire = connector.MaterialType == "Wiring" || connector.Properties.ContainsKey("Conductor Size");
                bool isCable = connector.Properties.ContainsKey("Conductor") && 
                              connector.Properties.ContainsKey("Core") && 
                              connector.Properties.ContainsKey("Size");

                // Get current size
                double currentSize = 0;
                if (isWire && connector.Properties.ContainsKey("Conductor Size"))
                {
                    var system = ParseWireSystem(connector.Properties["Conductor Size"]);
                    currentSize = system.mainSize;
                }
                else if (isCable && connector.Properties.ContainsKey("Size"))
                {
                    string sizeStr = connector.Properties["Size"];
                    var match = Regex.Match(sizeStr, @"[\d]+(\.[\d]+)?");
                    if (match.Success)
                    {
                        double.TryParse(match.Value, out currentSize);
                    }
                }

                if (currentSize <= 0)
                {
                    LogProcess($"  {GetConnectorName(connector)}: Cannot determine current size");
                    return false;
                }

                // Get available sizes and find one size up
                double newSize = 0;

                if (isWire && wireCapacityTable != null)
                {
                    // Find next larger wire size
                    var largerSizes = wireCapacityTable.Keys.Where(s => s > currentSize).OrderBy(s => s).ToList();
                    if (largerSizes.Any())
                    {
                        newSize = largerSizes.First();
                        
                        // Use database lookup to find proper wire format (like SetSingleWireRating)
                        if (connector.Properties.ContainsKey("Conductor Size"))
                        {
                            string oldValue = connector.Properties["Conductor Size"];
                            var wireSystemInfo = ParseWireSystem(oldValue);
                            
                            try
                            {
                                // Load wiring options from database - less strict matching
                                var allWiringOptions = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Wiring", 2).Properties;
                                
                                // Find a wiring option that has the target main size or larger
                                var suitableWiring = allWiringOptions
                                    .Select(row => new { Row = row, System = ParseWireSystem(row.GetValueOrDefault("Conductor Size", "") ?? "") })
                                    .Where(x => x.System.mainSize >= newSize && x.System.wireCount == wireSystemInfo.wireCount)
                                    .OrderBy(x => x.System.mainSize)
                                    .FirstOrDefault();
                                
                                if (suitableWiring != null)
                                {
                                    ApplySelectedConnectorRow(connector, suitableWiring.Row, isWire: true);
                                    LogProcess($"  Wire {GetConnectorName(connector)}: Upsized from {currentSize} to {newSize} sq.mm");
                                    return true;
                                }
                                else
                                {
                                    // Fallback: just look for any wire with the larger size
                                    var anyLargerWire = allWiringOptions
                                        .Select(row => new { Row = row, System = ParseWireSystem(row.GetValueOrDefault("Conductor Size", "") ?? "") })
                                        .Where(x => x.System.mainSize >= newSize)
                                        .OrderBy(x => x.System.mainSize)
                                        .ThenByDescending(x => x.System.wireCount == wireSystemInfo.wireCount ? 1 : 0)
                                        .FirstOrDefault();
                                    
                                    if (anyLargerWire != null)
                                    {
                                        ApplySelectedConnectorRow(connector, anyLargerWire.Row, isWire: true);
                                        LogProcess($"  Wire {GetConnectorName(connector)}: Upsized from {currentSize} to {newSize} sq.mm (Fallback)");
                                        return true;
                                    }
                                }
                            }
                            catch (Exception ex)
                            {
                                LogProcess($"    Error loading wiring options: {ex.Message}");
                            }
                        }
                        
                        // If we reach here, it means we found a size in capacity table but no matching wire in DB
                        LogProcess($"  Wire {GetConnectorName(connector)}: Cannot upsize to {newSize} sq.mm (No matching wire option found). Keeping at {currentSize} sq.mm.");
                        return false;
                    }
                    else
                    {
                        LogProcess($"  Wire {GetConnectorName(connector)}: Already at max size ({currentSize} sq.mm)");
                        return false;
                    }
                }
                else if (isCable && cableCapacityTables != null)
                {
                    // Find next larger cable size
                    string conductor = connector.Properties.ContainsKey("Conductor") ? connector.Properties["Conductor"] : "Copper";
                    string coreCategory = connector.Properties.ContainsKey("Core") ? connector.Properties["Core"] : "Twin Core";
                    string mappedCore = MapCoreType(coreCategory);

                    if (cableCapacityTables.ContainsKey(conductor) && 
                        cableCapacityTables[conductor].ContainsKey(mappedCore))
                    {
                        var sizeTable = cableCapacityTables[conductor][mappedCore];
                        var largerSizes = sizeTable.Keys.Where(s => s > currentSize).OrderBy(s => s).ToList();
                        
                        if (largerSizes.Any())
                        {
                            newSize = largerSizes.First();
                            
                            // Try to find full properties from database using brand-neutral spec matching
                            try 
                            {
                                var cableOptions = FilterRowsByMatchingSpecColumns(
                                        DatabaseLoader.LoadDefaultPropertiesFromDatabase("Cable", 2).Properties,
                                        connector.Properties,
                                        "Size")
                                    .ToList();

                                if (cableOptions.Any())
                                {
                                    // Find option with exact size match first, or closest larger
                                    var selectedCable = cableOptions
                                        .Select(row => {
                                            string sStr = row.GetValueOrDefault("Size", "")?.ToString() ?? "";
                                            var m = Regex.Match(sStr, @"[\d]+(\.[\d]+)?");
                                            double sVal = m.Success && double.TryParse(m.Value, out double v) ? v : 0;
                                            return new { Row = row, Size = sVal };
                                        })
                                        .Where(x => x.Size >= newSize)
                                        .OrderBy(x => x.Size)
                                        .FirstOrDefault();

                                    if (selectedCable != null)
                                    {
                                        ApplySelectedConnectorRow(connector, selectedCable.Row, isWire: false);
                                        LogProcess($"  Cable {GetConnectorName(connector)}: Upsized from {currentSize} to {newSize} sq.mm");
                                        return true;
                                    }
                                }
                            }
                            catch (Exception)
                            {
                                // Ignore DB errors and fall back to simple update
                            }

                            // Fallback: just update the size
                            connector.Properties["Size"] = $"{newSize} sq.mm";
                            LogProcess($"  Cable {GetConnectorName(connector)}: Upsized from {currentSize} to {newSize} sq.mm (Fallback)");
                            return true;
                        }
                        else
                        {
                            LogProcess($"  Cable {GetConnectorName(connector)}: Already at max size ({currentSize} sq.mm)");
                            return false;
                        }
                    }
                }

                LogProcess($"  {GetConnectorName(connector)}: Cannot find size table for upsizing");
                return false;
            }
            catch (Exception ex)
            {
                LogProcess($"  Error upsizing {GetConnectorName(connector)}: {ex.Message}");
                return false;
            }
        }

        #endregion
    }
}
