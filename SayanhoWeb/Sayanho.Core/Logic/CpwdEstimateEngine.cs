using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;
using OfficeOpenXml;
using OfficeOpenXml.Style;
using Sayanho.Core.Models;

namespace Sayanho.Core.Logic
{
    /// <summary>
    /// Unified CPWD DSR (E&M) 2025 &amp; Departmental Supplementary SoR 2026 Estimate Engine.
    /// Generates a 5-sheet workbook (Abstract, Estimate, Measurement Sheet, Allocation &amp; Load Calc,
    /// Approved Make List) with live Excel formulas, dual-tax parity, DSR cost indexation, and NO Rate Analysis sheet.
    /// </summary>
    public class CpwdEstimateEngine
    {
        private sealed class SubHeadDefinition
        {
            public string Code { get; init; } = "";
            public string Title { get; init; } = "";
            public int Order { get; init; }
        }

        private sealed class BoqSubrow
        {
            public string SlNo { get; set; } = "";
            public string ItemName { get; set; } = "";
            public string VariantLabel { get; set; } = "";
            public string GsRef { get; set; } = "";
            public string Source { get; set; } = "";
            public string MakeSpec { get; set; } = "";
            public double Quantity { get; set; }
            public string Unit { get; set; } = "Each";
            public double BasicRate { get; set; }
            public bool IsDsr2025 { get; set; }
        }

        private sealed class BoqGroupItem
        {
            public string SubHeadCode { get; set; } = "";
            public int SortOrder { get; set; }
            public string SlNo { get; set; } = "";
            public string Description { get; set; } = "";
            public List<BoqSubrow> Subrows { get; set; } = new();
        }

        private sealed class MeasurementEntry
        {
            public string SheetName { get; set; } = "";
            public string LocationOrPath { get; set; } = "";
            public string ItemType { get; set; } = "";
            public string Spec { get; set; } = "";
            public double Quantity { get; set; }
            public string Unit { get; set; } = "";
            public double LengthMeters { get; set; }
            public string Phase { get; set; } = "";
            public string GsRef { get; set; } = "";
        }

        private static readonly Dictionary<string, SubHeadDefinition> SubHeads = new(StringComparer.OrdinalIgnoreCase)
        {
            ["SH-I"]   = new() { Code = "SH-I",   Title = "SUB-HEAD I : INTERNAL POINT WIRING, SWITCH BOARDS, SOCKETS & SUB-MAINS", Order = 1 },
            ["SH-II"]  = new() { Code = "SH-II",  Title = "SUB-HEAD II : SWITCHGEAR, DISTRIBUTION BOARDS, BUSBAR & RISING MAINS",   Order = 2 },
            ["SH-III"] = new() { Code = "SH-III", Title = "SUB-HEAD III : LED LUMINAIRES, BLDC / AC FANS & LIGHTING CONTROLS",        Order = 3 },
            ["SH-IV"]  = new() { Code = "SH-IV",  Title = "SUB-HEAD IV : HT SUBSTATION, TRANSFORMER & UNITARY HVAC SYSTEMS",        Order = 4 },
            ["SH-V"]   = new() { Code = "SH-V",   Title = "SUB-HEAD V : POWER CABLES, LAYING & CABLE END TERMINATIONS",              Order = 5 },
            ["SH-VI"]  = new() { Code = "SH-VI",  Title = "SUB-HEAD VI : EARTHING & LIGHTNING PROTECTION SYSTEM",                   Order = 6 },
            ["SH-VII"] = new() { Code = "SH-VII", Title = "SUB-HEAD VII : ADDRESSABLE FIRE DETECTION & ALARM (FDA) SYSTEM",         Order = 7 },
        };

        private static readonly Dictionary<string, (string SubHead, int Order, int Cols)> ItemCatalogMeta =
            new(StringComparer.OrdinalIgnoreCase)
            {
                // SH-I: Internal Wiring & Switch Boards
                ["Point Switch Board"]          = ("SH-I", 10, 3),
                ["On Board"]                    = ("SH-I", 11, 3),
                ["Avg. 5A Switch Board"]        = ("SH-I", 12, 2),
                ["Power & Industrial Socket"]   = ("SH-I", 13, 3),
                ["Wiring"]                      = ("SH-I", 14, 3),
                ["Conduit"]                     = ("SH-I", 15, 3),
                ["Low Voltage Cable"]           = ("SH-I", 16, 3),
                ["Call Bell"]                   = ("SH-I", 17, 3),
                ["Fixture & Fan Installation"]  = ("SH-I", 18, 2),

                // SH-II: Switchgear, DBs & Rising Mains
                ["Main Switch"]                 = ("SH-II", 20, 4),
                ["End box for TPN SFU"]         = ("SH-II", 21, 2),
                ["Change Over Switch"]          = ("SH-II", 22, 4),
                ["LT Cubical Panel"]            = ("SH-II", 23, 4),
                ["Rising Mains"]                = ("SH-II", 24, 3),
                ["Busbar Chamber"]              = ("SH-II", 25, 3),
                ["VTPN"]                        = ("SH-II", 26, 3),
                ["End box for Vertical TPN DB"] = ("SH-II", 27, 2),
                ["MCCB"]                        = ("SH-II", 28, 3),
                ["HTPN"]                        = ("SH-II", 29, 3),
                ["End box for Horizontal TPN DB"] = ("SH-II", 30, 2),
                ["SPN DB"]                      = ("SH-II", 31, 3),
                ["End box for SPN DB"]          = ("SH-II", 32, 2),
                ["RCCB"]                        = ("SH-II", 33, 4),
                ["MCB Isolator"]                = ("SH-II", 34, 3),
                ["MCB"]                         = ("SH-II", 35, 3),
                ["Blanking Plate"]              = ("SH-II", 36, 2),
                ["ACB"]                         = ("SH-II", 37, 4),
                ["APFC Panel"]                  = ("SH-II", 38, 3),
                ["Safety & Danger Plates"]      = ("SH-II", 39, 3),

                // SH-III: LED Luminaires, Fans, Controls & Poles
                ["LED Light"]                       = ("SH-III", 40, 3),
                ["Lighting Controls"]               = ("SH-III", 41, 3),
                ["BLDC Fan"]                        = ("SH-III", 42, 3),
                ["Ceiling Fan"]                     = ("SH-III", 43, 3),
                ["Exhaust Fan"]                     = ("SH-III", 44, 3),
                ["Wall Fan"]                        = ("SH-III", 45, 3),
                ["Pedestal Fan"]                    = ("SH-III", 46, 3),
                ["Fans (AC, Exhaust, Circulator)"]  = ("SH-III", 47, 3),
                ["Pole Erection"]                   = ("SH-III", 48, 3),

                // SH-IV: HT Substation, Transformer, DG, UPS, Lifts & HVAC
                ["VCB Panel"]                   = ("SH-IV", 50, 3),
                ["Transformer"]                 = ("SH-IV", 51, 3),
                ["DG Set"]                      = ("SH-IV", 52, 3),
                ["UPS"]                         = ("SH-IV", 53, 3),
                ["Lifts"]                       = ("SH-IV", 54, 3),
                ["Air Conditioning"]            = ("SH-IV", 55, 3),
                ["AC Piping & Drain"]           = ("SH-IV", 56, 3),

                // SH-V: Cables, Laying, Trays & Terminations
                ["Cable"]                       = ("SH-V", 60, 4),
                ["Laying"]                      = ("SH-V", 61, 3),
                ["HV Cable Laying"]             = ("SH-V", 62, 3),
                ["Cable End Termination"]       = ("SH-V", 63, 3),
                ["HV Cable Termination"]        = ("SH-V", 64, 3),
                ["Cable Tray"]                  = ("SH-V", 65, 3),
                ["Compression Glands"]          = ("SH-V", 66, 3),
                ["Finishing Cable Ends"]        = ("SH-V", 67, 3),

                // SH-VI: Earthing & Lightning Protection
                ["Earthing"]                    = ("SH-VI", 70, 3),
                ["Lightning Conductor"]         = ("SH-VI", 71, 3),
                ["Earth Busbar"]                = ("SH-VI", 72, 3),

                // SH-VII: Fire Alarm System
                ["Fire Alarm System"]           = ("SH-VII", 80, 3),
            };

        private static readonly HashSet<string> NonBillableInfrastructure = new(StringComparer.OrdinalIgnoreCase)
        {
            "Source", "Portal", "Text Box", "Note", "Connector"
        };

        private static readonly HashSet<string> LoadPointNames = new(StringComparer.OrdinalIgnoreCase)
        {
            "LED Light", "Bulb", "Tube Light", "BLDC Fan", "Fans (AC, Exhaust, Circulator)",
            "Ceiling Fan", "Exhaust Fan", "Wall Fan", "Pedestal Fan", "Air Conditioning", "Split AC", "AC Point",
            "Geyser", "Geyser Point", "Power & Industrial Socket", "Call Bell",
            "Point Switch Board", "Avg. 5A Switch Board", "Lighting Controls", "Lifts"
        };

        private sealed class PreparedEstimateData
        {
            public CpwdEstimateOptions Options { get; init; } = new();
            public List<BoqGroupItem> OrderedGroups { get; init; } = new();
            public List<MeasurementEntry> Measurements { get; init; } = new();
            public List<CanvasItem> AllItems { get; init; } = new();
            public List<CpwdRoomAllocationInput>? Rooms { get; init; }
            public List<string> Warnings { get; init; } = new();
        }

        public byte[] GenerateEstimate(CpwdEstimateRequest request)
        {
            var prepared = PrepareEstimateData(request);
            return BuildWorkbookBytes(
                prepared.Options,
                prepared.OrderedGroups,
                prepared.Measurements,
                prepared.AllItems,
                prepared.Rooms,
                prepared.Warnings);
        }

        public CpwdEstimateSummary GenerateEstimateSummary(CpwdEstimateRequest request)
        {
            var prepared = PrepareEstimateData(request);
            var options = prepared.Options;
            var subHeadSummaries = new List<CpwdEstimateSubHeadSummary>();
            var allLines = new List<CpwdEstimateLineSummary>();
            double subTotal = 0;
            double dsrSubtotal = 0;
            double deptSubtotal = 0;

            foreach (var shGroup in prepared.OrderedGroups.GroupBy(g => g.SubHeadCode))
            {
                var shDef = SubHeads.TryGetValue(shGroup.Key, out var d)
                    ? d
                    : new SubHeadDefinition { Code = shGroup.Key, Title = shGroup.Key, Order = 99 };

                double shAmount = 0;
                int shLines = 0;

                foreach (var group in shGroup)
                {
                    foreach (var sub in group.Subrows)
                    {
                        double qty = Math.Round(sub.Quantity, 2);
                        double basicRate = Math.Round(sub.BasicRate, 2);
                        double indexedRaw = sub.IsDsr2025 ? basicRate * options.CostIndexFactor : basicRate;
                        double finalRate = Math.Round(indexedRaw, 0, MidpointRounding.AwayFromZero);
                        double amount = Math.Round(qty * finalRate, 2);

                        shAmount += amount;
                        shLines++;
                        if (sub.IsDsr2025) dsrSubtotal += amount;
                        else deptSubtotal += amount;

                        allLines.Add(new CpwdEstimateLineSummary
                        {
                            SubHeadCode = shDef.Code,
                            ItemName = sub.ItemName,
                            Description = string.IsNullOrWhiteSpace(sub.VariantLabel)
                                ? group.Description
                                : $"{group.Description} — {sub.VariantLabel}",
                            Quantity = qty,
                            Unit = sub.Unit,
                            BasicRate = basicRate,
                            FinalRate = finalRate,
                            Amount = amount,
                            Source = sub.IsDsr2025 ? "CPWD DSR 2025" : "Dept SoR 2026"
                        });
                    }
                }

                subTotal += shAmount;
                subHeadSummaries.Add(new CpwdEstimateSubHeadSummary
                {
                    Code = shDef.Code,
                    Title = shDef.Title,
                    LineCount = shLines,
                    Subtotal = Math.Round(shAmount, 2)
                });
            }

            bool isExclusive = string.Equals(options.TaxParityMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase);
            double taxAmount = isExclusive ? Math.Round(subTotal * 0.18, 2) : 0;
            double lwcAmount = isExclusive ? Math.Round((subTotal + taxAmount) * 0.01, 2) : 0;
            double preContTotal = subTotal + taxAmount + lwcAmount;

            double contPct = Math.Max(0, options.ContingencyPercentage);
            double contAmount = Math.Round(preContTotal * (contPct / 100.0), 2);
            double grandTotal = Math.Round(preContTotal + contAmount, 2);
            double sayTotal = Math.Round(grandTotal, 0, MidpointRounding.AwayFromZero);

            var loadRows = BuildLoadAggregation(prepared.AllItems, prepared.Rooms);
            double connectedWatts = loadRows.Sum(r => r.Qty * r.WattsPerUnit);
            double diversifiedWatts = loadRows.Sum(r => r.Qty * r.WattsPerUnit * r.DemandFactor);

            return new CpwdEstimateSummary
            {
                NameOfWork = options.NameOfWork,
                TaxParityMode = options.TaxParityMode,
                CostIndexFactor = options.CostIndexFactor,
                ContingencyPercentage = contPct,
                SubTotal = Math.Round(subTotal, 2),
                TaxAmount = taxAmount,
                LwcAmount = lwcAmount,
                ContingencyAmount = contAmount,
                GrandTotal = grandTotal,
                SayTotal = sayTotal,
                Dsr2025Subtotal = Math.Round(dsrSubtotal, 2),
                DeptSor2026Subtotal = Math.Round(deptSubtotal, 2),
                BoqLineCount = allLines.Count,
                TotalConnectedKw = Math.Round(connectedWatts / 1000.0, 2),
                TotalDiversifiedKw = Math.Round(diversifiedWatts / 1000.0, 2),
                SubHeads = subHeadSummaries,
                TopItems = allLines.OrderByDescending(l => l.Amount).Take(15).ToList(),
                Warnings = prepared.Warnings
            };
        }

        private static PreparedEstimateData PrepareEstimateData(CpwdEstimateRequest request)
        {
            if (request == null || request.Sheets == null || request.Sheets.Count == 0)
            {
                throw new InvalidOperationException("No SLD sheets provided for estimate generation.");
            }

            var options = ResolveEffectiveOptions(request.Options);
            var sheets = request.Sheets;

            var allItems = new List<CanvasItem>();
            var allConnectors = new List<Connector>();
            var itemToSheet = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            foreach (var sheet in sheets)
            {
                var sheetLabel = string.IsNullOrWhiteSpace(sheet.Name) ? "SLD Sheet" : sheet.Name.Trim();
                if (sheet.CanvasItems != null)
                {
                    foreach (var item in sheet.CanvasItems)
                    {
                        allItems.Add(item);
                        if (!string.IsNullOrWhiteSpace(item.UniqueID))
                            itemToSheet[item.UniqueID] = sheetLabel;
                    }
                }
                if (sheet.StoredConnectors != null)
                {
                    allConnectors.AddRange(sheet.StoredConnectors);
                }
            }

            ReconstructConnectorReferences(allItems, allConnectors);

            if (allItems.Count == 0 && allConnectors.Count == 0)
            {
                throw new InvalidOperationException("No items or connectors to process.");
            }

            var boqGroups = new List<BoqGroupItem>();
            var measurements = new List<MeasurementEntry>();
            var warningSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var warnings = new List<string>();

            void Warn(string msg)
            {
                if (!string.IsNullOrWhiteSpace(msg) && warningSet.Add(msg))
                    warnings.Add(msg);
            }

            void AddBoqLine(
                string itemName,
                Dictionary<string, string>? dataItem,
                string sheetName,
                string locationOrPath,
                double qty = 1.0,
                string? unitOverride = null,
                double lengthMeters = 0,
                string phase = "",
                string alt1 = "",
                string alt2 = "")
            {
                if (dataItem == null || dataItem.Count == 0 || qty <= 0) return;

                double rate = ResolveRateValue(dataItem, options.TaxParityMode);
                if (rate <= 0)
                {
                    rate = 0;
                    Warn($"Market quote / DSR rate missing for '{itemName}' ({locationOrPath}); listed at ₹0.00.");
                }

                (string SubHead, int Order, int Cols) meta = ItemCatalogMeta.TryGetValue(itemName, out var found)
                    ? found
                    : ("SH-II", 99, 3);

                string description = dataItem.GetValueOrDefault("Description", "");
                if (string.IsNullOrWhiteSpace(description))
                {
                    description = $"SITC / Supply & fixing of {itemName}";
                }

                string gsRef = dataItem.GetValueOrDefault("GS", "").Trim();
                string source = dataItem.GetValueOrDefault("Source", "").Trim();
                if (rate <= 0 && string.IsNullOrWhiteSpace(gsRef))
                    gsRef = "NS (Quote Req.)";
                if (source.Contains("P3", StringComparison.OrdinalIgnoreCase) ||
                    source.Contains("Market", StringComparison.OrdinalIgnoreCase))
                {
                    Warn($"Non-DSR P3 / Market Rate item used for '{itemName}' ({gsRef}): verify competitive quote.");
                }
                bool isDsr2025 = IsDsr2025Item(gsRef, source, dataItem);

                string unit = !string.IsNullOrWhiteSpace(unitOverride)
                    ? unitOverride
                    : dataItem.GetValueOrDefault("Unit", "");
                if (string.IsNullOrWhiteSpace(unit))
                {
                    unit = lengthMeters > 0 ? "Mtr" : "Each";
                }

                string makeSpec = BuildMakeString(dataItem, alt1, alt2);
                string variantLabel = BuildVariantLabel(itemName, dataItem, meta.Cols, makeSpec, gsRef);

                // Merge into existing BOQ description group inside the same Sub-Head
                var group = boqGroups.FirstOrDefault(g =>
                    g.SubHeadCode == meta.SubHead &&
                    string.Equals(g.Description.Trim(), description.Trim(), StringComparison.OrdinalIgnoreCase));

                if (group == null)
                {
                    group = new BoqGroupItem
                    {
                        SubHeadCode = meta.SubHead,
                        SortOrder = meta.Order,
                        Description = description.Trim()
                    };
                    boqGroups.Add(group);
                }

                var existingSub = group.Subrows.FirstOrDefault(s =>
                    string.Equals(s.VariantLabel, variantLabel, StringComparison.OrdinalIgnoreCase) &&
                    Math.Abs(s.BasicRate - rate) < 0.01 &&
                    string.Equals(s.Unit, unit, StringComparison.OrdinalIgnoreCase) &&
                    s.IsDsr2025 == isDsr2025);

                if (existingSub != null)
                {
                    existingSub.Quantity += qty;
                }
                else
                {
                    group.Subrows.Add(new BoqSubrow
                    {
                        ItemName = itemName,
                        VariantLabel = variantLabel,
                        GsRef = gsRef,
                        Source = source,
                        MakeSpec = makeSpec,
                        Quantity = qty,
                        Unit = unit,
                        BasicRate = rate,
                        IsDsr2025 = isDsr2025
                    });
                }

                measurements.Add(new MeasurementEntry
                {
                    SheetName = sheetName,
                    LocationOrPath = locationOrPath,
                    ItemType = itemName,
                    Spec = ExtractSpecSummary(dataItem, makeSpec),
                    Quantity = qty,
                    Unit = unit,
                    LengthMeters = lengthMeters,
                    Phase = phase,
                    GsRef = gsRef
                });
            }

            // 1. Collect Items (sorted cleanly by Sub-Head & item order)
            var sortedItems = allItems
                .Where(i => i != null && !NonBillableInfrastructure.Contains(i.Name ?? ""))
                .OrderBy(i => ItemCatalogMeta.TryGetValue(i.Name ?? "", out var m) ? m.Order : 200)
                .ToList();

            foreach (var item in sortedItems)
            {
                if (item.Properties == null || item.Properties.Count == 0) continue;
                var props = item.Properties[0];
                string sheetName = !string.IsNullOrWhiteSpace(item.UniqueID) && itemToSheet.ContainsKey(item.UniqueID)
                    ? itemToSheet[item.UniqueID]
                    : "SLD";
                string roomLabel = props.GetValueOrDefault("Room", "");
                if (string.IsNullOrWhiteSpace(roomLabel)) roomLabel = item.Name;

                if (item.Name == "Point Switch Board")
                {
                    int points = allConnectors.Count(c =>
                        c.SourceItem != null &&
                        c.SourceItem.UniqueID == item.UniqueID &&
                        !c.IsVirtual &&
                        !IsEarthingConnectorConn(c) &&
                        !string.Equals(c.TargetItem?.Name, "Avg. 5A Switch Board", StringComparison.OrdinalIgnoreCase));
                    int qtyPoints = points > 0 ? points : 1;
                    AddBoqLine(item.Name, props, sheetName, roomLabel, qtyPoints,
                        unitOverride: "Point",
                        alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);

                    ProcessOnBoardAccessories(item, props, sheetName, roomLabel, AddBoqLine);
                }
                else if (item.Name == "LT Cubical Panel")
                {
                    ProcessLtCubicalPanel(item, props, sheetName, roomLabel, AddBoqLine);
                }
                else if (item.Name == "Busbar Chamber")
                {
                    double len = ParseFirstDouble(props.GetValueOrDefault("Length", "1"), 1.0);
                    AddBoqLine(item.Name, props, sheetName, roomLabel, len,
                        unitOverride: "Meter", lengthMeters: len,
                        alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                }
                else if (item.Name == "Rising Mains")
                {
                    double len = ParseFirstDouble(props.GetValueOrDefault("Length", "12"), 12.0);
                    if (item.Accessories?.FirstOrDefault()?.TryGetValue("Length_m", out var accLen) == true)
                    {
                        len = ParseFirstDouble(accLen, len);
                    }
                    AddBoqLine(item.Name, props, sheetName, roomLabel, len,
                        unitOverride: "Meter", lengthMeters: len,
                        alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                }
                else
                {
                    // Standard items (including LED Light, BLDC Fan, Fans, Air Conditioning, VCB Panel,
                    // Transformer, VTPN, HTPN, SPN DB, Main Switch, Change Over, Earthing, Fire Alarm System)
                    bool isFixtureLoad = item.Name is "LED Light" or "BLDC Fan" or "Ceiling Fan" or "Exhaust Fan"
                        or "Wall Fan" or "Pedestal Fan" or "Fans (AC, Exhaust, Circulator)"
                        or "Air Conditioning" or "Lighting Controls";
                    if (!options.IncludeEquipmentSITC && isFixtureLoad)
                    {
                        continue;
                    }

                    string unit = props.GetValueOrDefault("Unit", "");
                    bool isMeterUnit = string.Equals(unit.Trim(), "Meter", StringComparison.OrdinalIgnoreCase);
                    double rawLen = ParseFirstDouble(props.GetValueOrDefault("Length", ""), 0);
                    if (isMeterUnit && rawLen > 0)
                    {
                        AddBoqLine(item.Name, props, sheetName, roomLabel, rawLen,
                            unitOverride: "Meter", lengthMeters: rawLen,
                            alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                    }
                    else
                    {
                        double qty = ParseFirstDouble(props.GetValueOrDefault("Quantity", "1"), 1.0);
                        if (qty <= 0) qty = 1.0;

                        AddBoqLine(item.Name, props, sheetName, roomLabel, qty,
                            lengthMeters: isMeterUnit ? qty : 0,
                            alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                    }

                    if (item.Name is "Main Switch" or "VTPN" or "HTPN" or "SPN DB")
                    {
                        ProcessDbEndBoxesAndSwitchgear(item, props, sheetName, roomLabel, options.TaxParityMode, Warn, AddBoqLine);
                    }
                    else if (item.Name == "Air Conditioning" && options.IncludeEquipmentSITC)
                    {
                        ProcessAcAccessories(item, sheetName, roomLabel, Math.Max(1.0, ParseFirstDouble(props.GetValueOrDefault("Quantity", "1"), 1.0)), options.TaxParityMode, AddBoqLine);
                    }
                    else if (item.Name is "Transformer" or "VCB Panel" or "DG Set")
                    {
                        bool hasItemEarthingConn = allConnectors.Any(c =>
                            IsEarthingConnectorConn(c) &&
                            (c.SourceItem?.UniqueID == item.UniqueID || c.TargetItem?.UniqueID == item.UniqueID));
                        if (!hasItemEarthingConn)
                        {
                            ProcessSubstationEarthing(item, sheetName, roomLabel, options.TaxParityMode, AddBoqLine);
                        }
                    }
                }
            }

            // 2. Collect Connectors (Cable, Wiring, Laying, Cable End Termination DSR Ch. 11)
            foreach (var connector in allConnectors)
            {
                if (IsVirtualOrInPortalConnector(connector)) continue;

                double length = connector.Length;
                if (length <= 0 && connector.Properties != null && connector.Properties.TryGetValue("Length", out var lStr))
                {
                    length = ParseFirstDouble(lStr, 0);
                }
                if (length <= 0) continue;

                string srcName = connector.SourceItem?.Name ?? "Upstream";
                string dstName = connector.TargetItem?.Name ?? "Downstream";
                string sheetName = connector.SourceItem != null && itemToSheet.ContainsKey(connector.SourceItem.UniqueID)
                    ? itemToSheet[connector.SourceItem.UniqueID]
                    : "SLD";
                string pathLabel = $"{srcName} -> {dstName}";
                string phase = connector.CurrentValues?.GetValueOrDefault("Phase", "") ?? "";

                bool isEarthingConn =
                    string.Equals(connector.MaterialType, "Earthing", StringComparison.OrdinalIgnoreCase) ||
                    (connector.SourcePointKey?.StartsWith("earth", StringComparison.OrdinalIgnoreCase) ?? false) ||
                    (connector.TargetPointKey?.StartsWith("earth", StringComparison.OrdinalIgnoreCase) ?? false) ||
                    string.Equals(dstName, "Earthing", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(dstName, "Earth Busbar", StringComparison.OrdinalIgnoreCase);

                if (connector.Properties != null && connector.Properties.Count > 0)
                {
                    string matType = isEarthingConn
                        ? "Earthing"
                        : (string.Equals(connector.MaterialType, "Wiring", StringComparison.OrdinalIgnoreCase)
                            ? "Wiring"
                            : "Cable");

                    // Hydrate Rate/Description if unsized or missing from SyncEngine before estimate
                    var connProps = new Dictionary<string, string>(connector.Properties, StringComparer.OrdinalIgnoreCase);
                    bool isHv = matType == "Cable" && IsHvCable(connector, connProps);
                    if (!connProps.ContainsKey("Rate") || ParseFirstDouble(connProps["Rate"], 0) <= 0)
                    {
                        HydrateConnectorFromDatabase(matType, connProps, options.TaxParityMode, isHv, Warn);
                    }

                    AddBoqLine(matType, connProps, sheetName, pathLabel, length,
                        unitOverride: "Meter", lengthMeters: length, phase: isEarthingConn ? "" : phase,
                        alt1: connector.AlternativeCompany1, alt2: connector.AlternativeCompany2);

                    if (matType == "Cable")
                    {
                        ProcessCableTerminations(connector, connProps, sheetName, pathLabel, options.TaxParityMode, isHv, Warn, AddBoqLine);
                    }
                }

                if (connector.Laying != null && connector.Laying.Count > 0 &&
                    !isEarthingConn &&
                    !string.Equals(connector.MaterialType, "Wiring", StringComparison.OrdinalIgnoreCase))
                {
                    var layingProps = new Dictionary<string, string>(connector.Laying, StringComparer.OrdinalIgnoreCase);
                    bool isHv = IsHvCable(connector, connector.Properties);
                    string layingKey = isHv ? "HV Cable Laying" : "Laying";
                    if (!layingProps.ContainsKey("Rate") || ParseFirstDouble(layingProps["Rate"], 0) <= 0)
                    {
                        HydrateLayingFromDatabase(layingProps, connector.Properties, options.TaxParityMode, ref layingKey, Warn);
                    }

                    AddBoqLine(layingKey, layingProps, sheetName, pathLabel, length,
                        unitOverride: "Meter", lengthMeters: length, phase: phase);
                }
            }

            // Order BOQ groups cleanly by Sub-Head then Item Order
            var orderedGroups = boqGroups
                .OrderBy(g => SubHeads.TryGetValue(g.SubHeadCode, out var sh) ? sh.Order : 99)
                .ThenBy(g => g.SortOrder)
                .ToList();

            return new PreparedEstimateData
            {
                Options = options,
                OrderedGroups = orderedGroups,
                Measurements = measurements,
                AllItems = allItems,
                Rooms = request.Rooms,
                Warnings = warnings
            };
        }

        // ---------------------------------------------------------------------
        // Excel Workbook Generation (5 Tabs — Explicitly NO Rate Analysis Tab)
        // ---------------------------------------------------------------------

        private static byte[] BuildWorkbookBytes(
            CpwdEstimateOptions options,
            List<BoqGroupItem> orderedGroups,
            List<MeasurementEntry> measurements,
            List<CanvasItem> allItems,
            List<CpwdRoomAllocationInput>? rooms,
            List<string> warnings)
        {
            ExcelPackage.LicenseContext = LicenseContext.NonCommercial;
            using var package = new ExcelPackage();

            // Create sheets in logical CPWD order (Estimate holds exact rows so Abstract formulas can reference it)
            var wsAbstract = package.Workbook.Worksheets.Add("Abstract");
            var wsEstimate = package.Workbook.Worksheets.Add("Estimate");
            var wsMeas     = package.Workbook.Worksheets.Add("Measurement Sheet");
            var wsLoad     = package.Workbook.Worksheets.Add("Allocation & Load Calc");
            var wsMakes    = package.Workbook.Worksheets.Add("Approved Make List");

            var subHeadRanges = PopulateDetailedEstimateSheet(wsEstimate, options, orderedGroups);
            PopulateAbstractSheet(wsAbstract, options, subHeadRanges, wsEstimate.Name, warnings);
            PopulateMeasurementSheet(wsMeas, options, measurements);
            PopulateAllocationAndLoadSheet(wsLoad, allItems, rooms);
            PopulateApprovedMakeSheet(wsMakes, options, orderedGroups);

            return package.GetAsByteArray();
        }

        private sealed class SubHeadRowRange
        {
            public string Code { get; init; } = "";
            public string Title { get; init; } = "";
            public int StartRow { get; set; }
            public int EndRow { get; set; }
            public int SubTotalRow { get; set; }
        }

        private static List<SubHeadRowRange> PopulateDetailedEstimateSheet(
            ExcelWorksheet ws,
            CpwdEstimateOptions options,
            List<BoqGroupItem> orderedGroups)
        {
            ws.Cells.Style.Font.Name = "Times New Roman";
            ws.Cells.Style.Font.Size = 10;

            bool isExclusive = string.Equals(options.TaxParityMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase);
            string rateHeader = isExclusive ? "Basic Rate (Excl. Tax)" : "Basic Rate incl GST,Cess";
            string costIndexLabel = Math.Abs(options.CostIndexFactor - 1.0) > 0.0001
                ? $"Indexation factor (CI={options.CostIndexFactor:0.##})"
                : "Indexation factor";

            // Title & Work Metadata matching sample format (Quarters at Ramchandranagar PHC)
            ws.Cells["A2:H2"].Merge = true;
            ws.Cells["A2"].Value = "Estimate";
            ws.Cells["A2"].Style.Font.Size = 14;
            ws.Cells["A2"].Style.Font.Bold = true;
            ws.Cells["A2"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Cells["A2"].Style.VerticalAlignment = ExcelVerticalAlignment.Center;
            ws.Row(2).Height = 22;

            ws.Cells["A3:H3"].Merge = true;
            ws.Cells["A3"].Value = $"Name of Work: {options.NameOfWork}";
            ws.Cells["A3"].Style.Font.Size = 11;
            ws.Cells["A3"].Style.Font.Bold = true;
            ws.Cells["A3"].Style.WrapText = true;
            ws.Row(3).Height = 28;

            ws.Cells["A4:H4"].Merge = true;
            ws.Cells["A4"].Value = options.ReferenceMemo;
            ws.Cells["A4"].Style.Font.Size = 10;
            ws.Cells["A4"].Style.WrapText = true;
            ws.Row(4).Height = 20;

            ws.Cells["A5:H5"].Merge = true;
            ws.Cells["A5"].Value = $"Report: - {options.ReportText}";
            ws.Cells["A5"].Style.Font.Size = 10;
            ws.Cells["A5"].Style.WrapText = true;
            ws.Cells["A5"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Justify;
            ws.Cells["A5"].Style.VerticalAlignment = ExcelVerticalAlignment.Top;
            ws.Row(5).Height = 64;

            ApplyGridBorder(ws.Cells["A2:H5"]);

            // Header row (Row 6)
            var headers = new[]
            {
                "SL.",
                "Description of item",
                "Qty",
                "Units",
                rateHeader,
                costIndexLabel,
                "Final Rate (Rounded off)",
                "Amount"
            };
            for (int c = 1; c <= 8; c++)
            {
                var cell = ws.Cells[6, c];
                cell.Value = headers[c - 1];
                cell.Style.Font.Bold = true;
                cell.Style.Font.Size = c <= 2 ? 10 : 9;
                cell.Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                cell.Style.VerticalAlignment = ExcelVerticalAlignment.Center;
                cell.Style.WrapText = true;
                cell.Style.Fill.PatternType = ExcelFillStyle.Solid;
                cell.Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            }
            ws.Row(6).Height = 36;
            ApplyGridBorder(ws.Cells["A6:H6"]);

            int r = 7;
            int itemSl = 1;
            var subHeadRanges = new List<SubHeadRowRange>();
            var subTotalRows = new List<int>();
            string currencyFmt = "\"₹\"\\ #,##0.00";

            foreach (var shGroup in orderedGroups.GroupBy(g => g.SubHeadCode))
            {
                var shDef = SubHeads.TryGetValue(shGroup.Key, out var d)
                    ? d
                    : new SubHeadDefinition { Code = shGroup.Key, Title = shGroup.Key, Order = 99 };

                // Sub-Head Banner
                ws.Cells[r, 1, r, 8].Merge = true;
                ws.Cells[r, 1].Value = shDef.Title;
                ws.Cells[r, 1].Style.Font.Bold = true;
                ws.Cells[r, 1].Style.Font.Size = 10;
                ws.Cells[r, 1].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[r, 1].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(242, 242, 242));
                ws.Row(r).Height = 20;
                ApplyGridBorder(ws.Cells[r, 1, r, 8]);
                r++;

                int shStart = r;

                foreach (var group in shGroup)
                {
                    if (group.Subrows.Count == 1)
                    {
                        var sub = group.Subrows[0];
                        string fullDesc = string.IsNullOrWhiteSpace(sub.VariantLabel)
                            ? group.Description
                            : $"{group.Description}\n{sub.VariantLabel}";

                        ws.Cells[r, 1].Value = itemSl;
                        ws.Cells[r, 1].Style.Numberformat.Format = "0";
                        ws.Cells[r, 1].Style.Font.Bold = true;
                        ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

                        ws.Cells[r, 2].Value = fullDesc;
                        ws.Cells[r, 2].Style.Font.Size = 9;
                        ws.Cells[r, 2].Style.WrapText = true;

                        WriteQuantityRateRow(ws, r, sub, options.CostIndexFactor, currencyFmt);
                        ws.Row(r).Height = EstimateTextHeight(fullDesc, 72);
                        ApplyGridBorder(ws.Cells[r, 1, r, 8]);
                        r++;
                        itemSl++;
                    }
                    else
                    {
                        // Parent description row + indented subrows 3.1, 3.2 ...
                        ws.Cells[r, 1].Value = itemSl;
                        ws.Cells[r, 1].Style.Numberformat.Format = "0";
                        ws.Cells[r, 1].Style.Font.Bold = true;
                        ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

                        ws.Cells[r, 2].Value = group.Description;
                        ws.Cells[r, 2].Style.Font.Size = 9;
                        ws.Cells[r, 2].Style.Font.Bold = true;
                        ws.Cells[r, 2].Style.WrapText = true;
                        ws.Row(r).Height = EstimateTextHeight(group.Description, 72);
                        ApplyGridBorder(ws.Cells[r, 1, r, 8]);
                        r++;

                        for (int idx = 0; idx < group.Subrows.Count; idx++)
                        {
                            var sub = group.Subrows[idx];
                            ws.Cells[r, 1].Value = $"{itemSl}.{idx + 1}";
                            ws.Cells[r, 1].Style.Font.Bold = true;
                            ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

                            string subDesc = string.IsNullOrWhiteSpace(sub.VariantLabel) ? sub.ItemName : sub.VariantLabel;
                            ws.Cells[r, 2].Value = subDesc;
                            ws.Cells[r, 2].Style.Font.Size = 9;
                            ws.Cells[r, 2].Style.WrapText = true;

                            WriteQuantityRateRow(ws, r, sub, options.CostIndexFactor, currencyFmt);
                            ws.Row(r).Height = EstimateTextHeight(subDesc, 72);
                            ApplyGridBorder(ws.Cells[r, 1, r, 8]);
                            r++;
                        }

                        itemSl++;
                    }
                }

                int shEnd = r - 1;

                // Sub-Head Subtotal row (for clean Abstract linking)
                ws.Cells[r, 2, r, 7].Merge = true;
                ws.Cells[r, 2].Value = $"Sub-Total ({shDef.Code})";
                ws.Cells[r, 2].Style.Font.Bold = true;
                ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[r, 8].Formula = shStart <= shEnd ? $"SUM(H{shStart}:H{shEnd})" : "0";
                ws.Cells[r, 8].Style.Font.Bold = true;
                ws.Cells[r, 8].Style.Numberformat.Format = currencyFmt;
                ApplyGridBorder(ws.Cells[r, 1, r, 8]);

                subHeadRanges.Add(new SubHeadRowRange
                {
                    Code = shDef.Code,
                    Title = shDef.Title,
                    StartRow = shStart,
                    EndRow = shEnd,
                    SubTotalRow = r
                });
                subTotalRows.Add(r);
                r++;
            }

            // Footer: Sub-Total -> (optional +18% GST & +1% LWC in Dept_TaxExclusive) -> Contingency -> Grand Total -> Say Rs.
            int totalRow = r;
            ws.Cells[totalRow, 2, totalRow, 7].Merge = true;
            ws.Cells[totalRow, 2].Value = isExclusive ? "Total (Excl. Tax) " : "Total ";
            ws.Cells[totalRow, 2].Style.Font.Bold = true;
            ws.Cells[totalRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[totalRow, 8].Formula = subTotalRows.Count > 0
                ? string.Join("+", subTotalRows.Select(sr => $"H{sr}"))
                : "0";
            ws.Cells[totalRow, 8].Style.Font.Bold = true;
            ws.Cells[totalRow, 8].Style.Numberformat.Format = currencyFmt;
            ApplyGridBorder(ws.Cells[totalRow, 1, totalRow, 8]);
            r++;

            int taxBaseEndRow = totalRow;
            if (isExclusive)
            {
                int gstRow = r++;
                ws.Cells[gstRow, 2, gstRow, 7].Merge = true;
                ws.Cells[gstRow, 2].Value = "Add GST @ 18% ";
                ws.Cells[gstRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[gstRow, 8].Formula = $"H{totalRow}*0.18";
                ws.Cells[gstRow, 8].Style.Numberformat.Format = currencyFmt;
                ApplyGridBorder(ws.Cells[gstRow, 1, gstRow, 8]);

                int lwcRow = r++;
                ws.Cells[lwcRow, 2, lwcRow, 7].Merge = true;
                ws.Cells[lwcRow, 2].Value = "Add Labour Welfare Cess @ 1% (on Cost + GST) ";
                ws.Cells[lwcRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[lwcRow, 8].Formula = $"(H{totalRow}+H{gstRow})*0.01";
                ws.Cells[lwcRow, 8].Style.Numberformat.Format = currencyFmt;
                ApplyGridBorder(ws.Cells[lwcRow, 1, lwcRow, 8]);
                taxBaseEndRow = lwcRow;
            }

            int contRow = r;
            double contPct = Math.Max(0, options.ContingencyPercentage);
            ws.Cells[contRow, 2, contRow, 7].Merge = true;
            ws.Cells[contRow, 2].Value = $"Add contingency@{contPct:0.##}% ";
            ws.Cells[contRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[contRow, 8].Formula = $"SUM(H{totalRow}:H{taxBaseEndRow})*{contPct / 100.0:0.####}";
            ws.Cells[contRow, 8].Style.Numberformat.Format = currencyFmt;
            ApplyGridBorder(ws.Cells[contRow, 1, contRow, 8]);
            r++;

            int grandRow = r;
            ws.Cells[grandRow, 2, grandRow, 7].Merge = true;
            ws.Cells[grandRow, 2].Value = "Grand Total Rs. ";
            ws.Cells[grandRow, 2].Style.Font.Bold = true;
            ws.Cells[grandRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[grandRow, 8].Formula = $"SUM(H{totalRow}:H{contRow})";
            ws.Cells[grandRow, 8].Style.Font.Bold = true;
            ws.Cells[grandRow, 8].Style.Numberformat.Format = currencyFmt;
            ApplyGridBorder(ws.Cells[grandRow, 1, grandRow, 8]);
            r++;

            int sayRow = r;
            ws.Cells[sayRow, 2, sayRow, 7].Merge = true;
            ws.Cells[sayRow, 2].Value = "Say Rs. ";
            ws.Cells[sayRow, 2].Style.Font.Bold = true;
            ws.Cells[sayRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[sayRow, 8].Formula = $"ROUND(H{grandRow},0)";
            ws.Cells[sayRow, 8].Style.Font.Bold = true;
            ws.Cells[sayRow, 8].Style.Numberformat.Format = currencyFmt;
            ws.Cells[sayRow, 1, sayRow, 8].Style.Fill.PatternType = ExcelFillStyle.Solid;
            ws.Cells[sayRow, 1, sayRow, 8].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            ApplyGridBorder(ws.Cells[sayRow, 1, sayRow, 8]);

            // Signature block matching CPWD sample
            int sigRow = sayRow + 4;
            ws.Cells[sigRow, 2].Value = options.PreparedBy;
            ws.Cells[sigRow, 2].Style.Font.Bold = true;
            ws.Cells[sigRow, 2].Style.Font.Size = 9;
            ws.Cells[sigRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Left;

            ws.Cells[sigRow, 3, sigRow, 5].Merge = true;
            ws.Cells[sigRow, 3].Value = options.CheckedBy;
            ws.Cells[sigRow, 3].Style.Font.Bold = true;
            ws.Cells[sigRow, 3].Style.Font.Size = 9;
            ws.Cells[sigRow, 3].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;

            ws.Cells[sigRow, 6, sigRow, 8].Merge = true;
            ws.Cells[sigRow, 6].Value = options.ApprovedBy;
            ws.Cells[sigRow, 6].Style.Font.Bold = true;
            ws.Cells[sigRow, 6].Style.Font.Size = 9;
            ws.Cells[sigRow, 6].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

            // Column widths
            ws.Column(1).Width = 7;
            ws.Column(2).Width = 74;
            ws.Column(3).Width = 9;
            ws.Column(4).Width = 9;
            ws.Column(5).Width = 15;
            ws.Column(6).Width = 12;
            ws.Column(7).Width = 15;
            ws.Column(8).Width = 17;

            ws.PrinterSettings.Orientation = eOrientation.Landscape;
            ws.PrinterSettings.FitToPage = true;
            ws.PrinterSettings.FitToWidth = 1;
            ws.PrinterSettings.FitToHeight = 0;

            return subHeadRanges;
        }

        private static void WriteQuantityRateRow(
            ExcelWorksheet ws,
            int r,
            BoqSubrow sub,
            double costIndexFactor,
            string currencyFmt)
        {
            ws.Cells[r, 3].Value = Math.Round(sub.Quantity, 2);
            ws.Cells[r, 3].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Cells[r, 3].Style.Font.Size = 9;

            ws.Cells[r, 4].Value = sub.Unit;
            ws.Cells[r, 4].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Cells[r, 4].Style.Font.Size = 9;

            ws.Cells[r, 5].Value = Math.Round(sub.BasicRate, 2);
            ws.Cells[r, 5].Style.Numberformat.Format = currencyFmt;
            ws.Cells[r, 5].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 5].Style.Font.Size = 9;
            if (sub.BasicRate <= 0)
            {
                ws.Cells[r, 5].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[r, 5].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(255, 243, 205));
            }

            // Only DSR 2025 (P1) items receive regional Cost Index; Dept SoR 2026 & NS keep F blank / 1.0 parity
            if (sub.IsDsr2025)
            {
                ws.Cells[r, 6].Value = costIndexFactor;
                ws.Cells[r, 6].Style.Numberformat.Format = "0.00";
                ws.Cells[r, 6].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[r, 7].Formula = $"ROUND(E{r}*F{r},0)";
            }
            else
            {
                ws.Cells[r, 6].Value = "-";
                ws.Cells[r, 6].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[r, 7].Formula = $"ROUND(E{r},0)";
            }

            ws.Cells[r, 7].Style.Numberformat.Format = currencyFmt;
            ws.Cells[r, 7].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 7].Style.Font.Size = 9;

            ws.Cells[r, 8].Formula = $"C{r}*G{r}";
            ws.Cells[r, 8].Style.Numberformat.Format = currencyFmt;
            ws.Cells[r, 8].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 8].Style.Font.Size = 9;

            for (int c = 1; c <= 8; c++)
            {
                ws.Cells[r, c].Style.VerticalAlignment = ExcelVerticalAlignment.Top;
            }
        }

        private static void PopulateAbstractSheet(
            ExcelWorksheet ws,
            CpwdEstimateOptions options,
            List<SubHeadRowRange> subHeadRanges,
            string estimateSheetName,
            List<string> warnings)
        {
            ws.Cells.Style.Font.Name = "Times New Roman";
            ws.Cells.Style.Font.Size = 10;
            string currencyFmt = "\"₹\"\\ #,##0.00";

            ws.Cells["A1:E1"].Merge = true;
            ws.Cells["A1"].Value = "ABSTRACT OF COST (CPWD E&M FORMAT)";
            ws.Cells["A1"].Style.Font.Size = 14;
            ws.Cells["A1"].Style.Font.Bold = true;
            ws.Cells["A1"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Row(1).Height = 24;

            ws.Cells["A2:E2"].Merge = true;
            ws.Cells["A2"].Value = $"Name of Work: {options.NameOfWork}";
            ws.Cells["A2"].Style.Font.Bold = true;
            ws.Cells["A2"].Style.WrapText = true;
            ws.Row(2).Height = 26;

            ws.Cells["A3:E3"].Merge = true;
            ws.Cells["A3"].Value = $"{options.ReferenceMemo} | Cost Index (DSR 2025): {options.CostIndexFactor:0.00} | Tax Basis: {options.TaxParityMode}";
            ws.Cells["A3"].Style.WrapText = true;
            ws.Row(3).Height = 20;

            ApplyGridBorder(ws.Cells["A1:E3"]);

            var headers = new[] { "Sub-Head", "Description of Sub-Head", "Estimate Sheet Ref", "Amount (Rs.)", "% Share" };
            for (int c = 1; c <= 5; c++)
            {
                ws.Cells[5, c].Value = headers[c - 1];
                ws.Cells[5, c].Style.Font.Bold = true;
                ws.Cells[5, c].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[5, c].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[5, c].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            }
            ApplyGridBorder(ws.Cells["A5:E5"]);

            int r = 6;
            int dataStart = r;
            int placeholderTotalRow = dataStart + Math.Max(1, subHeadRanges.Count);

            foreach (var sh in subHeadRanges)
            {
                ws.Cells[r, 1].Value = sh.Code;
                ws.Cells[r, 1].Style.Font.Bold = true;
                ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;

                ws.Cells[r, 2].Value = sh.Title;
                ws.Cells[r, 2].Style.WrapText = true;

                ws.Cells[r, 3].Value = $"Rows {sh.StartRow}–{sh.EndRow}";
                ws.Cells[r, 3].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;

                ws.Cells[r, 4].Formula = $"'{estimateSheetName}'!H{sh.SubTotalRow}";
                ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
                ws.Cells[r, 4].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

                ws.Cells[r, 5].Formula = $"IF(D{placeholderTotalRow}=0,0,D{r}/D{placeholderTotalRow})";
                ws.Cells[r, 5].Style.Numberformat.Format = "0.0%";
                ws.Cells[r, 5].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;

                ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                r++;
            }

            if (subHeadRanges.Count == 0)
            {
                ws.Cells[r, 2].Value = "No billable items";
                ws.Cells[r, 4].Value = 0;
                ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                r++;
            }

            int dataEnd = r - 1;
            int totalRow = r;
            ws.Cells[totalRow, 2, totalRow, 3].Merge = true;
            ws.Cells[totalRow, 2].Value = "Total Sub-Heads Cost";
            ws.Cells[totalRow, 2].Style.Font.Bold = true;
            ws.Cells[totalRow, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[totalRow, 4].Formula = $"SUM(D{dataStart}:D{dataEnd})";
            ws.Cells[totalRow, 4].Style.Font.Bold = true;
            ws.Cells[totalRow, 4].Style.Numberformat.Format = currencyFmt;
            ws.Cells[totalRow, 5].Formula = $"SUM(E{dataStart}:E{dataEnd})";
            ws.Cells[totalRow, 5].Style.Numberformat.Format = "0.0%";
            ws.Cells[totalRow, 5].Style.Font.Bold = true;
            ApplyGridBorder(ws.Cells[totalRow, 1, totalRow, 5]);
            r++;

            bool isExclusiveAbs = string.Equals(options.TaxParityMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase);
            int taxEndRowAbs = totalRow;
            if (isExclusiveAbs)
            {
                ws.Cells[r, 2, r, 3].Merge = true;
                ws.Cells[r, 2].Value = "Add GST @ 18%";
                ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[r, 4].Formula = $"D{totalRow}*0.18";
                ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
                ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                int gstRowAbs = r++;

                ws.Cells[r, 2, r, 3].Merge = true;
                ws.Cells[r, 2].Value = "Add Labour Welfare Cess @ 1% (on Cost + GST)";
                ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[r, 4].Formula = $"(D{totalRow}+D{gstRowAbs})*0.01";
                ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
                ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                taxEndRowAbs = r++;
            }

            double contPct = Math.Max(0, options.ContingencyPercentage);
            ws.Cells[r, 2, r, 3].Merge = true;
            ws.Cells[r, 2].Value = $"Add Contingencies @ {contPct:0.##}% (CPWD Works Manual)";
            ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 4].Formula = $"SUM(D{totalRow}:D{taxEndRowAbs})*{contPct / 100.0:0.####}";
            ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
            ApplyGridBorder(ws.Cells[r, 1, r, 5]);
            int contRow = r++;

            ws.Cells[r, 2, r, 3].Merge = true;
            ws.Cells[r, 2].Value = "Grand Total (Rs.)";
            ws.Cells[r, 2].Style.Font.Bold = true;
            ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 4].Formula = $"SUM(D{totalRow}:D{contRow})";
            ws.Cells[r, 4].Style.Font.Bold = true;
            ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
            ApplyGridBorder(ws.Cells[r, 1, r, 5]);
            int grandRow = r++;

            ws.Cells[r, 2, r, 3].Merge = true;
            ws.Cells[r, 2].Value = "Say (Rs.)";
            ws.Cells[r, 2].Style.Font.Bold = true;
            ws.Cells[r, 2].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
            ws.Cells[r, 4].Formula = $"ROUND(D{grandRow},0)";
            ws.Cells[r, 4].Style.Font.Bold = true;
            ws.Cells[r, 4].Style.Numberformat.Format = currencyFmt;
            ws.Cells[r, 1, r, 5].Style.Fill.PatternType = ExcelFillStyle.Solid;
            ws.Cells[r, 1, r, 5].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            ApplyGridBorder(ws.Cells[r, 1, r, 5]);

            if (warnings != null && warnings.Count > 0)
            {
                r += 2;
                ws.Cells[r, 1, r, 5].Merge = true;
                ws.Cells[r, 1].Value = "BOQ Audit Warnings & Verification Notes:";
                ws.Cells[r, 1].Style.Font.Bold = true;
                ws.Cells[r, 1].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[r, 1].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(255, 243, 205));
                ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                r++;
                foreach (var w in warnings)
                {
                    ws.Cells[r, 1, r, 5].Merge = true;
                    ws.Cells[r, 1].Value = $"- {w}";
                    ws.Cells[r, 1].Style.Font.Size = 9;
                    ws.Cells[r, 1].Style.WrapText = true;
                    ApplyGridBorder(ws.Cells[r, 1, r, 5]);
                    r++;
                }
            }

            ws.Column(1).Width = 12;
            ws.Column(2).Width = 64;
            ws.Column(3).Width = 18;
            ws.Column(4).Width = 18;
            ws.Column(5).Width = 11;
        }

        private static void PopulateMeasurementSheet(
            ExcelWorksheet ws,
            CpwdEstimateOptions options,
            List<MeasurementEntry> measurements)
        {
            ws.Cells.Style.Font.Name = "Times New Roman";
            ws.Cells.Style.Font.Size = 10;

            ws.Cells["A1:J1"].Merge = true;
            ws.Cells["A1"].Value = $"DETAILED MEASUREMENT SHEET — {options.NameOfWork}";
            ws.Cells["A1"].Style.Font.Size = 12;
            ws.Cells["A1"].Style.Font.Bold = true;
            ws.Cells["A1"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Row(1).Height = 22;

            var headers = new[] { "Sl.", "Sheet", "Room / Feeder Path", "Item Category", "Specification / Make", "Qty", "Unit", "Length (m)", "Phase", "DSR / SoR Ref" };
            for (int c = 1; c <= 10; c++)
            {
                ws.Cells[3, c].Value = headers[c - 1];
                ws.Cells[3, c].Style.Font.Bold = true;
                ws.Cells[3, c].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[3, c].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[3, c].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            }
            ApplyGridBorder(ws.Cells["A3:J3"]);

            int r = 4;
            for (int i = 0; i < measurements.Count; i++)
            {
                var m = measurements[i];
                ws.Cells[r, 1].Value = i + 1;
                ws.Cells[r, 2].Value = m.SheetName;
                ws.Cells[r, 3].Value = m.LocationOrPath;
                ws.Cells[r, 4].Value = m.ItemType;
                ws.Cells[r, 5].Value = m.Spec;
                ws.Cells[r, 5].Style.WrapText = true;
                ws.Cells[r, 6].Value = Math.Round(m.Quantity, 2);
                ws.Cells[r, 7].Value = m.Unit;
                ws.Cells[r, 8].Value = m.LengthMeters > 0 ? Math.Round(m.LengthMeters, 2) : (object)"-";
                ws.Cells[r, 9].Value = string.IsNullOrWhiteSpace(m.Phase) ? "-" : m.Phase;
                ws.Cells[r, 10].Value = string.IsNullOrWhiteSpace(m.GsRef) ? "NS" : m.GsRef;
                ApplyGridBorder(ws.Cells[r, 1, r, 10]);
                r++;
            }

            ws.Column(1).Width = 6;
            ws.Column(2).Width = 16;
            ws.Column(3).Width = 28;
            ws.Column(4).Width = 22;
            ws.Column(5).Width = 36;
            ws.Column(6).Width = 9;
            ws.Column(7).Width = 9;
            ws.Column(8).Width = 11;
            ws.Column(9).Width = 9;
            ws.Column(10).Width = 20;
        }

        private static void PopulateAllocationAndLoadSheet(
            ExcelWorksheet ws,
            List<CanvasItem> allItems,
            List<CpwdRoomAllocationInput>? rooms)
        {
            ws.Cells.Style.Font.Name = "Times New Roman";
            ws.Cells.Style.Font.Size = 10;

            ws.Cells["A1:G1"].Merge = true;
            ws.Cells["A1"].Value = "ALLOCATION & ELECTRICAL LOAD CALCULATION (CPWD / IS 732)";
            ws.Cells["A1"].Style.Font.Size = 13;
            ws.Cells["A1"].Style.Font.Bold = true;
            ws.Cells["A1"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Row(1).Height = 24;

            // Section A: Load Summary by Category with Live Excel Formulas (matching sample Load Calc sheet)
            var headers = new[]
            {
                "Sl.", "Load / Fixture Category", "Qty", "Watt / Unit (W)", "Connected Load (W)", "Demand Factor", "Maximum Demand (W)"
            };
            for (int c = 1; c <= 7; c++)
            {
                ws.Cells[3, c].Value = headers[c - 1];
                ws.Cells[3, c].Style.Font.Bold = true;
                ws.Cells[3, c].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[3, c].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[3, c].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            }
            ApplyGridBorder(ws.Cells["A3:G3"]);

            var loadRows = BuildLoadAggregation(allItems, rooms);
            int r = 4;
            int dataStart = r;
            int sl = 1;
            foreach (var lr in loadRows)
            {
                ws.Cells[r, 1].Value = sl++;
                ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[r, 2].Value = lr.Category;
                ws.Cells[r, 3].Value = lr.Qty;
                ws.Cells[r, 3].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[r, 4].Value = Math.Round(lr.WattsPerUnit, 1);
                ws.Cells[r, 4].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ws.Cells[r, 5].Formula = $"C{r}*D{r}";
                ws.Cells[r, 5].Style.Numberformat.Format = "#,##0.0";
                ws.Cells[r, 6].Value = lr.DemandFactor;
                ws.Cells[r, 6].Style.Numberformat.Format = "0.00";
                ws.Cells[r, 7].Formula = $"E{r}*F{r}";
                ws.Cells[r, 7].Style.Numberformat.Format = "#,##0.0";
                ApplyGridBorder(ws.Cells[r, 1, r, 7]);
                r++;
            }

            if (loadRows.Count == 0)
            {
                ws.Cells[r, 2].Value = "No connected loads discovered on SLD";
                ws.Cells[r, 3].Value = 0;
                ws.Cells[r, 4].Value = 0;
                ws.Cells[r, 5].Value = 0;
                ws.Cells[r, 6].Value = 1.0;
                ws.Cells[r, 7].Value = 0;
                ApplyGridBorder(ws.Cells[r, 1, r, 7]);
                r++;
            }

            int dataEnd = r - 1;
            ws.Cells[r, 2].Value = "Total Connected Load / Maximum Demand (W)";
            ws.Cells[r, 2].Style.Font.Bold = true;
            ws.Cells[r, 3].Formula = $"SUM(C{dataStart}:C{dataEnd})";
            ws.Cells[r, 3].Style.Font.Bold = true;
            ws.Cells[r, 5].Formula = $"SUM(E{dataStart}:E{dataEnd})";
            ws.Cells[r, 5].Style.Font.Bold = true;
            ws.Cells[r, 5].Style.Numberformat.Format = "#,##0.0";
            ws.Cells[r, 7].Formula = $"SUM(G{dataStart}:G{dataEnd})";
            ws.Cells[r, 7].Style.Font.Bold = true;
            ws.Cells[r, 7].Style.Numberformat.Format = "#,##0.0";
            ApplyGridBorder(ws.Cells[r, 1, r, 7]);
            int wattsTotRow = r;

            // Summary Engineering KPIs (kW, +25% Future Reserve, kVA @ 0.85 PF, Phase Current @ 415V)
            r += 2;
            void AddSummaryMetric(string label, string formula, string numFmt, bool bold = false)
            {
                ws.Cells[r, 2, r, 5].Merge = true;
                ws.Cells[r, 2].Value = label;
                ws.Cells[r, 2].Style.Font.Bold = bold;
                ws.Cells[r, 6, r, 7].Merge = true;
                ws.Cells[r, 6].Formula = formula;
                ws.Cells[r, 6].Style.Numberformat.Format = numFmt;
                ws.Cells[r, 6].Style.Font.Bold = bold;
                ws.Cells[r, 6].Style.HorizontalAlignment = ExcelHorizontalAlignment.Right;
                ApplyGridBorder(ws.Cells[r, 2, r, 7]);
                r++;
            }

            int rowConnKw = r;
            AddSummaryMetric("Total Connected Load (kW)", $"E{wattsTotRow}/1000", "0.00\" kW\"", false);
            int rowMdKw = r;
            AddSummaryMetric("Total Maximum Demand after Diversity (kW)", $"G{wattsTotRow}/1000", "0.00\" kW\"", true);
            int rowFutureKw = r;
            AddSummaryMetric("Future Load Expansion Reserve @ 25% (kW)", $"F{rowMdKw}*0.25", "0.00\" kW\"", false);
            int rowDesignKw = r;
            AddSummaryMetric("Design Active Load (kW)", $"F{rowMdKw}+F{rowFutureKw}", "0.00\" kW\"", true);
            int rowKva = r;
            AddSummaryMetric("Design Apparent Load (kVA @ 0.85 Power Factor)", $"F{rowDesignKw}/0.85", "0.00\" kVA\"", true);
            AddSummaryMetric("Estimated 3-Phase Balanced Current per Phase (@ 415V)", $"(F{rowKva}*1000)/(1.73205*415)", "0.0\" A\"", true);

            // Section B: Optional Room / Floor Allocation Matrix (when rooms provided from Layout or SLD Room tags)
            if (rooms != null && rooms.Count > 0)
            {
                r += 2;
                ws.Cells[r, 1, r, 7].Merge = true;
                ws.Cells[r, 1].Value = "ROOM-WISE EQUIPMENT & AREA ALLOCATION";
                ws.Cells[r, 1].Style.Font.Bold = true;
                ws.Cells[r, 1].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[r, 1].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
                ApplyGridBorder(ws.Cells[r, 1, r, 7]);
                r++;

                var roomHdr = new[] { "Sl.", "Floor", "Room / Zone", "Room Type", "Area (sq.m)", "Fitted Points", "Connected Load (W)" };
                for (int c = 1; c <= 7; c++)
                {
                    ws.Cells[r, c].Value = roomHdr[c - 1];
                    ws.Cells[r, c].Style.Font.Bold = true;
                    ws.Cells[r, c].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                }
                ApplyGridBorder(ws.Cells[r, 1, r, 7]);
                r++;

                int rStart = r;
                int rmIdx = 1;
                foreach (var rm in rooms)
                {
                    int pts = rm.Components.Sum(x => Math.Max(0, x.Count));
                    double watts = rm.Components.Sum(x => Math.Max(0, x.Count) * Math.Max(0, x.Wattage));
                    ws.Cells[r, 1].Value = rmIdx++;
                    ws.Cells[r, 2].Value = rm.FloorName;
                    ws.Cells[r, 3].Value = string.IsNullOrWhiteSpace(rm.RoomName) ? rm.RoomType : rm.RoomName;
                    ws.Cells[r, 4].Value = rm.RoomType;
                    ws.Cells[r, 5].Value = Math.Round(rm.AreaSqm, 2);
                    ws.Cells[r, 6].Value = pts;
                    ws.Cells[r, 7].Value = Math.Round(watts, 0);
                    ApplyGridBorder(ws.Cells[r, 1, r, 7]);
                    r++;
                }

                ws.Cells[r, 2, r, 4].Merge = true;
                ws.Cells[r, 2].Value = "Total Building Area / Connected Points";
                ws.Cells[r, 2].Style.Font.Bold = true;
                ws.Cells[r, 5].Formula = $"SUM(E{rStart}:E{r - 1})";
                ws.Cells[r, 5].Style.Font.Bold = true;
                ws.Cells[r, 6].Formula = $"SUM(F{rStart}:F{r - 1})";
                ws.Cells[r, 6].Style.Font.Bold = true;
                ws.Cells[r, 7].Formula = $"SUM(G{rStart}:G{r - 1})";
                ws.Cells[r, 7].Style.Font.Bold = true;
                ApplyGridBorder(ws.Cells[r, 1, r, 7]);
            }

            ws.Column(1).Width = 6;
            ws.Column(2).Width = 34;
            ws.Column(3).Width = 14;
            ws.Column(4).Width = 18;
            ws.Column(5).Width = 18;
            ws.Column(6).Width = 14;
            ws.Column(7).Width = 20;
        }

        private static void PopulateApprovedMakeSheet(
            ExcelWorksheet ws,
            CpwdEstimateOptions options,
            List<BoqGroupItem> orderedGroups)
        {
            ws.Cells.Style.Font.Name = "Times New Roman";
            ws.Cells.Style.Font.Size = 10;

            ws.Cells["A1:D1"].Merge = true;
            ws.Cells["A1"].Value = "LIST OF CPWD NIT APPROVED MAKES (BRAND-NEUTRAL SCHEDULE SUPPORT)";
            ws.Cells["A1"].Style.Font.Size = 12;
            ws.Cells["A1"].Style.Font.Bold = true;
            ws.Cells["A1"].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
            ws.Row(1).Height = 24;

            ws.Cells["A2:D2"].Merge = true;
            ws.Cells["A2"].Value = $"Work: {options.NameOfWork} — CPWD DSR 2025 rates are brand-neutral; contractor shall supply strictly from EIC/NIT approved makes below.";
            ws.Cells["A2"].Style.WrapText = true;
            ws.Row(2).Height = 24;

            var headers = new[] { "Sl.", "Equipment / Material Category", "IS / CPWD Reference", "CPWD Approved NIT Makes" };
            for (int c = 1; c <= 4; c++)
            {
                ws.Cells[4, c].Value = headers[c - 1];
                ws.Cells[4, c].Style.Font.Bold = true;
                ws.Cells[4, c].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[4, c].Style.Fill.PatternType = ExcelFillStyle.Solid;
                ws.Cells[4, c].Style.Fill.BackgroundColor.SetColor(Color.FromArgb(235, 241, 248));
            }
            ApplyGridBorder(ws.Cells["A4:D4"]);

            var usedNames = new HashSet<string>(
                orderedGroups.SelectMany(g => g.Subrows.Select(s => s.ItemName)),
                StringComparer.OrdinalIgnoreCase);

            var catalog = new List<(Func<bool> Include, string Cat, string Std, string Makes)>
            {
                (() => usedNames.Any(n => n is "MCCB" or "MCB" or "RCCB" or "VTPN" or "HTPN" or "SPN DB" or "Main Switch" or "Change Over Switch" or "LT Cubical Panel"),
                    "LT Switchgear (MCCB, MCB, RCCB, DBs, SFU)",
                    "IS/IEC 60947-2, IS 8828, IS 12640",
                    "ABB / Legrand / L&T (Lauritz Knudsen) / Schneider Electric / Siemens"),
                (() => usedNames.Any(n => n is "Point Switch Board" or "On Board" or "Power & Industrial Socket" or "Wiring"),
                    "FRLS / HFFR Copper Wires & Modular Accessories",
                    "IS 694, IS 3854, IS 1293, IS 9537 (Conduit)",
                    "Wires: Finolex / Havells / KEI / Polycab / RR Kabel; Modular Switches: Legrand / L&T / Schneider / Anchor Panasonic; Conduits: AKG / BEC / Precision"),
                (() => usedNames.Any(n => n is "Cable" or "Cable End Termination" or "Compression Glands" or "Laying"),
                    "1.1 kV / 11 kV XLPE Power Cables & Brass Glands/Lugs",
                    "IS 7098 (Part-1/2), BS 6121 (Glands)",
                    "Cables: Gloster / Havells / KEI / Polycab / Universal; Glands & Lugs: Comet / Dowells / Jainson"),
                (() => usedNames.Any(n => n is "LED Light" or "Lighting Controls"),
                    "LED Luminaires & Occupancy/Daylight Controls",
                    "IS 10322, BEE 5-Star, THD < 10%",
                    "Bajaj / Crompton / Havells / Philips (Signify) / Wipro"),
                (() => usedNames.Any(n => n is "BLDC Fan" or "Ceiling Fan" or "Exhaust Fan" or "Wall Fan" or "Pedestal Fan" or "Fans (AC, Exhaust, Circulator)"),
                    "BLDC Ceiling Fans & AC / Exhaust / Wall / Pedestal Fans",
                    "IS 374:2019, BEE 5-Star",
                    "Atomberg / Crompton / Havells / Orient Electric / Usha"),
                (() => usedNames.Contains("Air Conditioning"),
                    "Split / Window / Cassette Air Conditioners & Piping",
                    "IS 1391 (Part-1/2), BEE ISEER >= 5.0",
                    "Blue Star / Carrier / Daikin / LG / Mitsubishi Electric / Voltas"),
                (() => usedNames.Any(n => n is "Transformer" or "VCB Panel" or "Rising Mains" or "DG Set" or "UPS" or "APFC Panel" or "Lifts"),
                    "HT VCB Panels, Transformers, DG Sets, UPS, APFC & Lifts",
                    "IS 1180, IS 13118, CPCB-IV+ (DG), IEC 62040 (UPS), IS 16636 (APFC), NBC 2016",
                    "Transformers: ABB / Crompton / Kirloskar / Voltamp; DG Sets: Cummins / Kirloskar / Ashok Leyland / Caterpillar; UPS: APC / Eaton / Vertiv / Delta; APFC/Switchgear: ABB / L&T / Schneider / Siemens; Lifts: Kone / Mitsubishi / Otis / Schindler"),
                (() => usedNames.Any(n => n is "Earthing" or "Lightning Conductor"),
                    "Plate / Pipe / Chemical Earthing & Lightning Protection",
                    "IS 3043:2018, IS/IEC 62305",
                    "ASHLOK / JEF Techno / OBO Bettermann / Approved ISI Galvanized & Electrolytic Cu"),
                (() => usedNames.Contains("Fire Alarm System"),
                    "Addressable Fire Detection & Alarm (FDA) System",
                    "IS 2189, UL / LPCB / EN-54",
                    "Apollo / Edwards (EST) / Honeywell Notifier / Morley-IAS / Siemens Cerberus")
            };

            int r = 5;
            int sl = 1;
            foreach (var entry in catalog)
            {
                if (!entry.Include() && orderedGroups.Count > 0) continue;
                ws.Cells[r, 1].Value = sl++;
                ws.Cells[r, 1].Style.HorizontalAlignment = ExcelHorizontalAlignment.Center;
                ws.Cells[r, 2].Value = entry.Cat;
                ws.Cells[r, 2].Style.Font.Bold = true;
                ws.Cells[r, 2].Style.WrapText = true;
                ws.Cells[r, 3].Value = entry.Std;
                ws.Cells[r, 3].Style.WrapText = true;
                ws.Cells[r, 4].Value = entry.Makes;
                ws.Cells[r, 4].Style.WrapText = true;
                ws.Row(r).Height = EstimateTextHeight(entry.Makes, 58);
                ApplyGridBorder(ws.Cells[r, 1, r, 4]);
                r++;
            }

            ws.Column(1).Width = 6;
            ws.Column(2).Width = 34;
            ws.Column(3).Width = 24;
            ws.Column(4).Width = 60;
        }

        // ---------------------------------------------------------------------
        // Helpers: Accessories, LT Panel, Tax Parity, Load Aggregation & Formatting
        // ---------------------------------------------------------------------

        private static CpwdEstimateOptions ResolveEffectiveOptions(CpwdEstimateOptions? raw)
        {
            var opt = raw ?? new CpwdEstimateOptions();
            if (opt.CostIndexFactor <= 0)
            {
                opt.CostIndexFactor = ApplicationSettings.Instance.CostIndexFactor > 0
                    ? ApplicationSettings.Instance.CostIndexFactor
                    : 1.0;
            }
            if (opt.ContingencyPercentage < 0)
            {
                opt.ContingencyPercentage = ApplicationSettings.Instance.ContingencyPercentage;
            }
            if (string.IsNullOrWhiteSpace(opt.TaxParityMode))
            {
                opt.TaxParityMode = string.IsNullOrWhiteSpace(ApplicationSettings.Instance.TaxParityMode)
                    ? "CPWD_TaxInclusive"
                    : ApplicationSettings.Instance.TaxParityMode;
            }
            return opt;
        }

        private static void ReconstructConnectorReferences(List<CanvasItem> allItems, List<Connector> allConnectors)
        {
            var lookup = new Dictionary<string, CanvasItem>(StringComparer.OrdinalIgnoreCase);
            foreach (var i in allItems)
            {
                if (!string.IsNullOrWhiteSpace(i.UniqueID))
                    lookup[i.UniqueID] = i;
            }

            foreach (var c in allConnectors)
            {
                if (c.SourceItem == null && !string.IsNullOrEmpty(c.SourceItemId) && lookup.TryGetValue(c.SourceItemId, out var src))
                    c.SourceItem = src;
                if (c.TargetItem == null && !string.IsNullOrEmpty(c.TargetItemId) && lookup.TryGetValue(c.TargetItemId, out var tgt))
                    c.TargetItem = tgt;
            }
        }

        private static bool IsVirtualOrInPortalConnector(Connector connector)
        {
            if (connector.IsVirtual) return true;
            static bool EndIsInPortal(CanvasItem? item)
            {
                if (item == null || item.Name != "Portal") return false;
                var d = item.Properties?.FirstOrDefault()?.GetValueOrDefault("Direction", "") ?? "";
                return string.Equals(d, "in", StringComparison.OrdinalIgnoreCase);
            }
            return EndIsInPortal(connector.SourceItem) || EndIsInPortal(connector.TargetItem);
        }

        private static bool IsDsr2025Item(string gsRef, string source, Dictionary<string, string> props)
        {
            if (source.Contains("Dept. SoR", StringComparison.OrdinalIgnoreCase) ||
                gsRef.Contains("Dept. SoR", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            if (gsRef.Contains("DSR", StringComparison.OrdinalIgnoreCase) ||
                source.Contains("DSR", StringComparison.OrdinalIgnoreCase) ||
                source.Contains("QuickBOQ", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            // Mixed Sheet 36 rows mark P1 explicitly via Tax Basis
            if (props.TryGetValue("Tax Basis", out var tb) && tb.Contains("Incl", StringComparison.OrdinalIgnoreCase) &&
                !source.Contains("Dept", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return false;
        }

        private static double ResolveRateValue(Dictionary<string, string> props, string taxParityMode)
        {
            bool useExclusive = string.Equals(taxParityMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase);
            if (!useExclusive)
            {
                double incl = ParseFirstDouble(props.GetValueOrDefault("Rate_Incl_Tax", ""), 0);
                if (incl > 0) return incl;
            }
            else
            {
                double excl = ParseFirstDouble(props.GetValueOrDefault("Rate_Excl_Tax", ""), 0);
                if (excl > 0) return excl;
            }

            double rate = ParseFirstDouble(props.GetValueOrDefault("Rate", ""), 0);
            if (rate <= 0) return 0;

            string gs = props.GetValueOrDefault("GS", "");
            string source = props.GetValueOrDefault("Source", "");
            string tb = props.GetValueOrDefault("Tax Basis", "");
            // If old item serialized Dept. SoR 2026 P2 base rate without Rate_Incl_Tax, apply 1.1918 CPWD parity
            if (!useExclusive &&
                (gs.Contains("Dept. SoR", StringComparison.OrdinalIgnoreCase) || tb.Contains("Excl", StringComparison.OrdinalIgnoreCase)) &&
                !props.ContainsKey("Rate_Incl_Tax"))
            {
                rate = Math.Round(rate * 1.1918, 2);
            }
            // If Dept_TaxExclusive requested on an old P1 DSR item lacking precomputed Rate_Excl_Tax, strip embedded 18% GST + 1% LWC
            else if (useExclusive &&
                IsDsr2025Item(gs, source, props) &&
                !props.ContainsKey("Rate_Excl_Tax") &&
                !tb.Contains("Excl", StringComparison.OrdinalIgnoreCase))
            {
                rate = Math.Round(rate / 1.1918, 2);
            }
            return rate;
        }

        private static string BuildMakeString(Dictionary<string, string> props, string alt1, string alt2)
        {
            var makes = new List<string>();
            if (props.TryGetValue("Company", out var c) && !string.IsNullOrWhiteSpace(c)) makes.Add(c.Trim());
            if (!string.IsNullOrWhiteSpace(alt1)) makes.Add(alt1.Trim());
            if (!string.IsNullOrWhiteSpace(alt2)) makes.Add(alt2.Trim());
            var distinct = makes.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            if (distinct.Count == 0) return "";
            if (distinct.Count == 1 && distinct[0].Contains("Approved", StringComparison.OrdinalIgnoreCase))
                return "Make: CPWD Approved Make";
            return $"Make: {string.Join(" / ", distinct)}";
        }

        private static string BuildVariantLabel(
            string itemName,
            Dictionary<string, string> props,
            int maxSpecCols,
            string makeSpec,
            string gsRef)
        {
            var excluded = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                "Item", "Company", "Rate", "Rate_Excl_Tax", "Rate_Incl_Tax", "Rate (Schedule)", "Rate (CPWD Incl. GST+LWC)",
                "Rate (Excl. GST+LWC)", "Rate (Incl. 18% GST+1% LWC)", "Unit", "Description", "GS", "Source",
                "Tax Basis", "Length", "Room", "Quantity", "_layoutComponentId", "Name", "Power", "Phase"
            };

            var specs = new List<string>();
            foreach (var kv in props)
            {
                if (excluded.Contains(kv.Key) || string.IsNullOrWhiteSpace(kv.Value)) continue;
                if (string.Equals(kv.Key, "Voltage Grade", StringComparison.OrdinalIgnoreCase) &&
                    (kv.Value.Trim().Equals("1.1 kV LT", StringComparison.OrdinalIgnoreCase) ||
                     kv.Value.Trim().Equals("1.1 kV", StringComparison.OrdinalIgnoreCase)))
                {
                    continue;
                }
                specs.Add(kv.Value.Trim());
            }

            if (!string.IsNullOrWhiteSpace(makeSpec)) specs.Add(makeSpec);
            if (!string.IsNullOrWhiteSpace(gsRef)) specs.Add($"[Ref: {gsRef}]");
            return string.Join(", ", specs);
        }

        private static string ExtractSpecSummary(Dictionary<string, string> props, string makeSpec)
        {
            var keys = new[] { "Capacity", "Voltage & Rating", "Current Rating", "Way", "Pole", "Core", "Size", "Conductor Size", "Size / Spec", "Type", "Method", "AC Category", "Fixture Category", "Device / Panel" };
            var vals = keys
                .Where(k => props.TryGetValue(k, out var v) && !string.IsNullOrWhiteSpace(v))
                .Select(k => props[k].Trim())
                .ToList();
            if (!string.IsNullOrWhiteSpace(makeSpec)) vals.Add(makeSpec);
            return vals.Count > 0 ? string.Join(", ", vals) : "Standard";
        }

        private delegate void BoqAdder(
            string itemName,
            Dictionary<string, string>? dataItem,
            string sheetName,
            string locationOrPath,
            double qty = 1.0,
            string? unitOverride = null,
            double lengthMeters = 0,
            string phase = "",
            string alt1 = "",
            string alt2 = "");

        private static void ProcessOnBoardAccessories(CanvasItem item, Dictionary<string, string> props, string sheetName, string roomLabel, BoqAdder add)
        {
            if (item.Accessories == null || item.Accessories.Count == 0) return;
            var opts = item.Accessories[0];
            if (string.Equals(opts.GetValueOrDefault("orboard_required", ""), "true", StringComparison.OrdinalIgnoreCase) &&
                item.Accessories.Count > 1)
            {
                double qty = ParseFirstDouble(opts.GetValueOrDefault("number_of_onboard", "1"), 1.0);
                add("On Board", item.Accessories[1], sheetName, roomLabel, qty,
                    unitOverride: "Each", alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
            }
        }

        private static bool IsEarthingConnectorConn(Connector connector)
        {
            if (connector == null) return false;
            if (string.Equals(connector.MaterialType, "Earthing", StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(connector.SourcePointKey) && connector.SourcePointKey.StartsWith("earth", StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(connector.TargetPointKey) && connector.TargetPointKey.StartsWith("earth", StringComparison.OrdinalIgnoreCase)) return true;
            if (connector.SourceItem?.Name is "Earthing" or "Earthing Station" or "Earth Busbar") return true;
            if (connector.TargetItem?.Name is "Earthing" or "Earthing Station" or "Earth Busbar") return true;
            return false;
        }

        private static bool IsHvCable(Connector? connector, Dictionary<string, string>? props)
        {
            string vg = props?.GetValueOrDefault("Voltage Grade", "") ?? "";
            if (vg.Contains("11", StringComparison.OrdinalIgnoreCase) ||
                vg.Contains("33", StringComparison.OrdinalIgnoreCase) ||
                vg.Contains("HT", StringComparison.OrdinalIgnoreCase) ||
                vg.Contains("HV", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            if (connector?.SourceItem?.Name == "VCB Panel")
                return true;
            if (connector?.TargetItem?.Name == "Transformer" &&
                !string.Equals(connector.SourceItem?.Name, "LT Cubical Panel", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return false;
        }

        private static void ProcessDbEndBoxesAndSwitchgear(
            CanvasItem item,
            Dictionary<string, string> props,
            string sheetName,
            string roomLabel,
            string taxParityMode,
            Action<string> warn,
            BoqAdder add)
        {
            if (item.Accessories != null && item.Accessories.Count > 0)
            {
                var acc0 = item.Accessories[0];
                if (string.Equals(acc0.GetValueOrDefault("endbox_required", ""), "true", StringComparison.OrdinalIgnoreCase))
                {
                    double qty = ParseFirstDouble(acc0.GetValueOrDefault("number_of_endbox", "2"), 2.0);
                    string endboxType = item.Name switch
                    {
                        "Main Switch" => "End box for TPN SFU",
                        "VTPN" => "End box for Vertical TPN DB",
                        "HTPN" => "End box for Horizontal TPN DB",
                        "SPN DB" => "End box for SPN DB",
                        _ => "End box for SPN DB"
                    };

                    // Scan all Accessories entries (including index 0) rather than hardcoding index 1
                    Dictionary<string, string>? endboxRow = item.Accessories.FirstOrDefault(a =>
                        a != null &&
                        (ParseFirstDouble(a.GetValueOrDefault("Rate", ""), 0) > 0 ||
                         ParseFirstDouble(a.GetValueOrDefault("Rate_Incl_Tax", ""), 0) > 0 ||
                         ParseFirstDouble(a.GetValueOrDefault("Rate_Excl_Tax", ""), 0) > 0));

                    if (endboxRow == null)
                    {
                        var dbRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase(endboxType, 2, taxParityMode).Properties;
                        string rawWay = props.GetValueOrDefault("Way", "");
                        int firstWay = (int)ParseFirstDouble(rawWay, 0);
                        int plusNWay = 0;
                        var mPlus = Regex.Match(rawWay, @"2\s*\+\s*(\d+)");
                        if (mPlus.Success) plusNWay = (int)ParseFirstDouble(mPlus.Groups[1].Value, 0);
                        int totalWay = (rawWay.TrimStart().StartsWith("2+", StringComparison.Ordinal) && plusNWay > 0)
                            ? 2 + plusNWay
                            : firstWay;

                        if (totalWay > 0 || plusNWay > 0)
                        {
                            endboxRow = dbRows.FirstOrDefault(r => (int)ParseFirstDouble(r.GetValueOrDefault("Way", ""), 0) == totalWay);
                            if (endboxRow == null && plusNWay > 0 && item.Name == "SPN DB")
                                endboxRow = dbRows.FirstOrDefault(r => (int)ParseFirstDouble(r.GetValueOrDefault("Way", ""), 0) == plusNWay);
                            if (endboxRow == null && plusNWay > 0)
                                endboxRow = dbRows.FirstOrDefault(r => (int)ParseFirstDouble(r.GetValueOrDefault("Way", ""), 0) == (2 + plusNWay));
                            int cmpTarget = (item.Name == "SPN DB" && plusNWay > 0) ? plusNWay : totalWay;
                            endboxRow ??= dbRows
                                .Where(r => ParseFirstDouble(r.GetValueOrDefault("Way", ""), 0) >= cmpTarget)
                                .OrderBy(r => ParseFirstDouble(r.GetValueOrDefault("Way", ""), 0))
                                .FirstOrDefault();
                        }
                        if (endboxRow == null && dbRows.Count > 0)
                        {
                            endboxRow = dbRows.LastOrDefault();
                            warn($"Fallback End Box row selected for '{item.Name}' Way='{props.GetValueOrDefault("Way", "")}'.");
                        }
                    }
                    if (endboxRow != null)
                    {
                        add(endboxType, endboxRow, sheetName, roomLabel, qty, unitOverride: "Each",
                            alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                    }
                }
            }

            if (item.Name is "VTPN" or "HTPN" or "SPN DB")
            {
                if (item.Incomer != null && item.Incomer.Count > 0 && item.Incomer.ContainsKey("Rate"))
                {
                    string incomerName = DetectDbIncomerType(item.Name, item.Incomer);
                    add(incomerName, item.Incomer, sheetName, $"{roomLabel} (Incomer)", 1, unitOverride: "Each",
                        alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                }

                if (item.Outgoing != null)
                {
                    foreach (var outProp in item.Outgoing)
                    {
                        if (outProp != null && outProp.ContainsKey("Rate") && ParseFirstDouble(outProp["Rate"], 0) > 0)
                        {
                            add("MCB", outProp, sheetName, $"{roomLabel} (Outgoing)", 1, unitOverride: "Each",
                                alt1: item.AlternativeCompany1, alt2: item.AlternativeCompany2);
                        }
                    }
                }
            }
        }

        private static string DetectDbIncomerType(string dbName, Dictionary<string, string> incomer)
        {
            if (incomer.TryGetValue("Item", out var itemCol) && !string.IsNullOrWhiteSpace(itemCol))
                return itemCol;

            string combined = string.Join(" ", incomer.Values);
            if (combined.Contains("RCCB", StringComparison.OrdinalIgnoreCase) ||
                combined.Contains("30mA", StringComparison.OrdinalIgnoreCase) ||
                combined.Contains("2.14", StringComparison.OrdinalIgnoreCase) ||
                combined.Contains("2.15", StringComparison.OrdinalIgnoreCase))
            {
                return "RCCB";
            }
            if (combined.Contains("MCCB", StringComparison.OrdinalIgnoreCase)) return "MCCB";
            if (combined.Contains("Isolator", StringComparison.OrdinalIgnoreCase)) return "MCB Isolator";
            return dbName == "VTPN" ? "MCCB" : (dbName == "SPN DB" ? "RCCB" : "MCB");
        }

        private static void ProcessLtCubicalPanel(CanvasItem item, Dictionary<string, string> props, string sheetName, string roomLabel, BoqAdder add)
        {
            int count = (int)ParseFirstDouble(props.GetValueOrDefault("Incomer Count", "1"), 1);
            for (int i = 1; i <= count; i++)
            {
                string prefix = $"Incomer{i}_";
                string type = props.GetValueOrDefault($"{prefix}Type", "");
                if (string.IsNullOrWhiteSpace(type)) continue;

                var deviceProps = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var k in new[] { "Rate", "Description", "Company", "GS", "Pole" })
                {
                    if (props.TryGetValue($"{prefix}{k}", out var v) && !string.IsNullOrWhiteSpace(v))
                        deviceProps[k] = v;
                }
                if (props.TryGetValue($"{prefix}Rating", out var rVal)) deviceProps["Current Rating"] = rVal;
                if (deviceProps.ContainsKey("Rate"))
                {
                    add(type, deviceProps, sheetName, $"{roomLabel} (Incomer {i})", 1, unitOverride: "Each");
                }
            }

            if (item.Outgoing != null)
            {
                foreach (var outItem in item.Outgoing)
                {
                    string type = outItem.GetValueOrDefault("Type", "");
                    if (!string.IsNullOrWhiteSpace(type) && outItem.ContainsKey("Rate"))
                    {
                        add(type, outItem, sheetName, $"{roomLabel} (Outgoing)", 1, unitOverride: "Each");
                    }
                }
            }
        }

        private static void ProcessAcAccessories(CanvasItem item, string sheetName, string roomLabel, double unitQty, string taxParityMode, BoqAdder add)
        {
            if (item.Accessories == null || item.Accessories.Count == 0) return;
            var acc = item.Accessories[0];

            double cuMeters = ParseFirstDouble(acc.GetValueOrDefault("copper_piping_m", "0"), 0) * unitQty;
            double drainMeters = ParseFirstDouble(acc.GetValueOrDefault("drain_pipe_m", "0"), 0) * unitQty;
            double frlsMeters = ParseFirstDouble(acc.GetValueOrDefault("frls_cable_m", "0"), 0) * unitQty;
            if (cuMeters <= 0 && drainMeters <= 0 && frlsMeters <= 0) return;

            var acRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Air Conditioning", 2, taxParityMode).Properties;

            if (cuMeters > 0)
            {
                var cuRow = acRows.FirstOrDefault(r =>
                    r.GetValueOrDefault("AC Category", "").Contains("Copper Refrigerant", StringComparison.OrdinalIgnoreCase));
                if (cuRow != null)
                    add("AC Piping & Drain", cuRow, sheetName, $"{roomLabel} (Cu Piping)", cuMeters, unitOverride: "Meter", lengthMeters: cuMeters);
            }
            if (frlsMeters > 0)
            {
                var wireRow = acRows.FirstOrDefault(r =>
                    r.GetValueOrDefault("AC Category", "").Contains("Interconnect Cable", StringComparison.OrdinalIgnoreCase));
                if (wireRow != null)
                    add("AC Piping & Drain", wireRow, sheetName, $"{roomLabel} (AC FRLS Cable)", frlsMeters, unitOverride: "Meter", lengthMeters: frlsMeters);
            }
            if (drainMeters > 0)
            {
                var drainRow = acRows.FirstOrDefault(r =>
                    r.GetValueOrDefault("AC Category", "").Contains("Drain Pipe", StringComparison.OrdinalIgnoreCase));
                if (drainRow != null)
                    add("AC Piping & Drain", drainRow, sheetName, $"{roomLabel} (AC Drain Pipe)", drainMeters, unitOverride: "Meter", lengthMeters: drainMeters);
            }
        }

        private static void ProcessSubstationEarthing(CanvasItem item, string sheetName, string roomLabel, string taxParityMode, BoqAdder add)
        {
            if (item.Accessories == null || item.Accessories.Count == 0) return;
            var acc = item.Accessories[0];
            int neutralPits = (int)ParseFirstDouble(acc.GetValueOrDefault("earthing_stations_neutral", "0"), 0);
            int bodyPits = (int)ParseFirstDouble(acc.GetValueOrDefault("earthing_stations_body", "0"), 0);
            int totalPits = neutralPits + bodyPits;
            if (totalPits <= 0) return;

            string desiredType = acc.GetValueOrDefault("earthing_type", "Copper Plate (With Charcoal & Salt)");
            var earthingRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Earthing", 2, taxParityMode).Properties;
            var matched = earthingRows.FirstOrDefault(r =>
                              r.GetValueOrDefault("Type", "").Contains(desiredType, StringComparison.OrdinalIgnoreCase))
                          ?? earthingRows.FirstOrDefault();

            if (matched != null)
            {
                add("Earthing", matched, sheetName, $"{roomLabel} (Substation Earthing)", totalPits, unitOverride: "Each");
            }
        }

        private static void HydrateConnectorFromDatabase(
            string matType,
            Dictionary<string, string> props,
            string taxParityMode,
            bool isHv,
            Action<string> warn)
        {
            var rows = DatabaseLoader.LoadDefaultPropertiesFromDatabase(matType, 2, taxParityMode).Properties;
            if (rows.Count == 0) return;

            Dictionary<string, string>? match = null;
            if (matType == "Cable")
            {
                string size = props.GetValueOrDefault("Size", "");
                string core = props.GetValueOrDefault("Core", "");
                string cond = props.GetValueOrDefault("Conductor", "");
                string vg = props.GetValueOrDefault("Voltage Grade", isHv ? "11 kV" : "");
                var pool = isHv
                    ? rows.Where(r => r.GetValueOrDefault("Voltage Grade", "").Contains("11", StringComparison.OrdinalIgnoreCase) ||
                                      r.GetValueOrDefault("Voltage Grade", "").Contains("33", StringComparison.OrdinalIgnoreCase)).ToList()
                    : rows;
                if (pool.Count == 0) pool = rows;

                match = pool.FirstOrDefault(r =>
                    (string.IsNullOrEmpty(size) || string.Equals(r.GetValueOrDefault("Size", "").Trim(), size.Trim(), StringComparison.OrdinalIgnoreCase)) &&
                    (string.IsNullOrEmpty(core) || string.Equals(r.GetValueOrDefault("Core", "").Trim(), core.Trim(), StringComparison.OrdinalIgnoreCase)) &&
                    (string.IsNullOrEmpty(cond) || string.Equals(r.GetValueOrDefault("Conductor", "").Trim(), cond.Trim(), StringComparison.OrdinalIgnoreCase)) &&
                    (string.IsNullOrEmpty(vg) || r.GetValueOrDefault("Voltage Grade", "").Contains(vg.Contains("33") ? "33" : (isHv ? "11" : ""), StringComparison.OrdinalIgnoreCase)));
                if (match == null)
                {
                    match = pool.FirstOrDefault();
                    warn($"Cable '{cond} {core} {size}' fell back to generic DB row during BOQ rate hydration.");
                }
            }
            else if (matType == "Earthing")
            {
                var meterRows = rows
                    .Where(r => string.Equals(r.GetValueOrDefault("Unit", "").Trim(), "Meter", StringComparison.OrdinalIgnoreCase) &&
                                !r.GetValueOrDefault("Type", "").Contains("Busbar", StringComparison.OrdinalIgnoreCase))
                    .ToList();
                var pool = meterRows.Count > 0 ? meterRows : rows;
                string reqType = props.GetValueOrDefault("Type", "");
                string reqSpec = props.GetValueOrDefault("Size / Spec", props.GetValueOrDefault("Size", ""));
                match = pool.FirstOrDefault(r =>
                            !string.IsNullOrEmpty(reqType) &&
                            string.Equals(r.GetValueOrDefault("Type", "").Trim(), reqType.Trim(), StringComparison.OrdinalIgnoreCase) &&
                            (string.IsNullOrEmpty(reqSpec) || string.Equals(r.GetValueOrDefault("Size / Spec", "").Trim(), reqSpec.Trim(), StringComparison.OrdinalIgnoreCase)))
                        ?? pool.FirstOrDefault(r =>
                            !string.IsNullOrEmpty(reqSpec) &&
                            r.GetValueOrDefault("Size / Spec", "").Contains(reqSpec.Trim(), StringComparison.OrdinalIgnoreCase));
                if (match == null)
                {
                    match = pool.FirstOrDefault();
                    warn($"Earthing conductor '{reqType} {reqSpec}' fell back to default DB row during BOQ hydration.");
                }
            }
            else
            {
                string condSize = props.GetValueOrDefault("Conductor Size", "");
                match = rows.FirstOrDefault(r =>
                    !string.IsNullOrEmpty(condSize) &&
                    string.Equals(r.GetValueOrDefault("Conductor Size", "").Trim(), condSize.Trim(), StringComparison.OrdinalIgnoreCase));
                if (match == null)
                {
                    match = rows.FirstOrDefault();
                    warn($"Wiring '{condSize}' fell back to default DB row during BOQ hydration.");
                }
            }

            if (match != null)
            {
                foreach (var kv in match)
                {
                    if (!props.ContainsKey(kv.Key) || kv.Key.StartsWith("Rate", StringComparison.OrdinalIgnoreCase) || kv.Key == "Description" || kv.Key == "GS" || kv.Key == "Source")
                        props[kv.Key] = kv.Value;
                }
            }
        }

        private static void HydrateLayingFromDatabase(
            Dictionary<string, string> layingProps,
            Dictionary<string, string>? cableProps,
            string taxParityMode,
            ref string layingKey,
            Action<string> warn)
        {
            string method = layingProps.GetValueOrDefault("Method", "");
            if (layingKey == "HV Cable Laying")
            {
                var hvRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("HV Cable Laying", 2, taxParityMode).Properties;
                if (hvRows.Count > 0)
                {
                    var hvMatch = hvRows.FirstOrDefault(r =>
                        string.IsNullOrEmpty(method) ||
                        r.GetValueOrDefault("Method", "").Contains(method, StringComparison.OrdinalIgnoreCase) ||
                        r.GetValueOrDefault("Description", "").Contains(method, StringComparison.OrdinalIgnoreCase))
                        ?? hvRows.FirstOrDefault();
                    if (hvMatch != null)
                    {
                        foreach (var kv in hvMatch) layingProps[kv.Key] = kv.Value;
                        return;
                    }
                }
                layingKey = "Laying";
            }

            var rows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Laying", 2, taxParityMode).Properties;
            if (rows.Count == 0) return;

            double sizeSqmm = ParseFirstDouble(cableProps?.GetValueOrDefault("Size", "0") ?? "0", 0);
            string bracket = sizeSqmm <= 35 ? "Upto 35"
                : sizeSqmm <= 95 ? "Above 35 and upto 95"
                : sizeSqmm <= 185 ? "Above 95 and upto 185"
                : "Above 185";

            var match = rows.FirstOrDefault(r =>
                            (string.IsNullOrEmpty(method) || r.GetValueOrDefault("Method", "").Contains(method, StringComparison.OrdinalIgnoreCase)) &&
                            r.GetValueOrDefault("Size", "").Contains(bracket, StringComparison.OrdinalIgnoreCase))
                        ?? rows.FirstOrDefault(r =>
                            string.IsNullOrEmpty(method) || r.GetValueOrDefault("Method", "").Contains(method, StringComparison.OrdinalIgnoreCase));
            if (match == null)
            {
                match = rows.FirstOrDefault();
                warn($"Laying '{method}' for {sizeSqmm} sq.mm fell back to default DB row.");
            }

            if (match != null)
            {
                foreach (var kv in match)
                    layingProps[kv.Key] = kv.Value;
            }
        }

        private static void ProcessCableTerminations(
            Connector connector,
            Dictionary<string, string> connProps,
            string sheetName,
            string pathLabel,
            string taxParityMode,
            bool isHv,
            Action<string> warn,
            BoqAdder add)
        {
            if (connector.Accessories == null || connector.Accessories.Count == 0) return;
            var acc0 = connector.Accessories[0];

            bool wantsTerm = string.Equals(acc0.GetValueOrDefault("glands_required", ""), "true", StringComparison.OrdinalIgnoreCase) ||
                             string.Equals(acc0.GetValueOrDefault("finishing_required", ""), "true", StringComparison.OrdinalIgnoreCase);
            if (!wantsTerm) return;

            int qty = (int)ParseFirstDouble(acc0.GetValueOrDefault("number_of_glands", ""), 0);
            if (qty <= 0) qty = (int)ParseFirstDouble(acc0.GetValueOrDefault("number_of_finishing", "2"), 2);
            if (qty <= 0) qty = 2;

            string core = connProps.GetValueOrDefault("Core", "4 Core");
            double sizeNum = ParseFirstDouble(connProps.GetValueOrDefault("Size", "0"), 0);
            string coreDigits = new string(core.Where(char.IsDigit).ToArray());
            bool wantOutdoor = acc0.GetValueOrDefault("finishing_method", "").Contains("Outdoor", StringComparison.OrdinalIgnoreCase);

            if (isHv)
            {
                var hvTermRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("HV Cable Termination", 2, taxParityMode).Properties;
                if (hvTermRows.Count > 0)
                {
                    var hvPool = hvTermRows.Where(r =>
                        wantOutdoor
                            ? r.GetValueOrDefault("Description", "").Contains("Outdoor", StringComparison.OrdinalIgnoreCase)
                            : r.GetValueOrDefault("Description", "").Contains("Indoor", StringComparison.OrdinalIgnoreCase)).ToList();
                    if (hvPool.Count == 0) hvPool = hvTermRows;
                    var hvMatched = hvPool.FirstOrDefault(r =>
                        sizeNum <= 0 ||
                        Math.Abs(ParseFirstDouble(r.GetValueOrDefault("Size", "0"), 0) - sizeNum) < 5)
                        ?? hvPool.FirstOrDefault();
                    if (hvMatched != null)
                    {
                        add("HV Cable Termination", hvMatched, sheetName, $"{pathLabel} (HV Termination)", qty,
                            unitOverride: "Each", alt1: connector.AlternativeCompany1, alt2: connector.AlternativeCompany2);
                        return;
                    }
                }
                warn($"HV termination row missing for {sizeNum} sq.mm on '{pathLabel}'; falling back to LT termination table.");
            }

            // CPWD DSR Ch. 11 (Sheet 20: prefer 11.1 Indoor Brass Gland + Crimping Lugs unless Outdoor specified)
            var termRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Cable End Termination", 2, taxParityMode).Properties;
            var methodFiltered = termRows.Where(r =>
                wantOutdoor
                    ? r.GetValueOrDefault("Method", "").Contains("Outdoor", StringComparison.OrdinalIgnoreCase)
                    : r.GetValueOrDefault("Method", "").Contains("Indoor", StringComparison.OrdinalIgnoreCase)).ToList();
            if (methodFiltered.Count == 0) methodFiltered = termRows;

            var matched = methodFiltered.FirstOrDefault(r =>
            {
                string rc = r.GetValueOrDefault("Core", "");
                double rs = ParseFirstDouble(r.GetValueOrDefault("Size", "0"), 0);
                return (string.IsNullOrEmpty(coreDigits) || rc.Contains(coreDigits, StringComparison.OrdinalIgnoreCase)) &&
                       Math.Abs(rs - sizeNum) < 0.1;
            }) ?? methodFiltered.FirstOrDefault(r => Math.Abs(ParseFirstDouble(r.GetValueOrDefault("Size", "0"), 0) - sizeNum) < 0.1);
            if (matched == null)
            {
                matched = methodFiltered.FirstOrDefault();
                warn($"Cable termination '{core} {sizeNum} sq.mm' fell back to generic DB row on '{pathLabel}'.");
            }

            if (matched != null)
            {
                add("Cable End Termination", matched, sheetName, $"{pathLabel} (Termination)", qty,
                    unitOverride: "Each", alt1: connector.AlternativeCompany1, alt2: connector.AlternativeCompany2);
            }
        }

        private sealed class LoadAggregateRow
        {
            public string Category { get; init; } = "";
            public int Qty { get; set; }
            public double WattsPerUnit { get; set; }
            public double DemandFactor { get; set; }
        }

        private static List<LoadAggregateRow> BuildLoadAggregation(
            List<CanvasItem> allItems,
            List<CpwdRoomAllocationInput>? rooms)
        {
            var dict = new Dictionary<string, (string BaseName, LoadAggregateRow Row)>(StringComparer.OrdinalIgnoreCase);

            foreach (var item in allItems)
            {
                if (item?.Name == null) continue;
                var props = item.Properties?.FirstOrDefault();
                if (props == null) continue;

                double watts = NetworkAnalyzer.IsLoadEquipment(item) && NetworkAnalyzer.TryParseLoadWatts(item, out double parsedW)
                    ? parsedW
                    : 0;
                if (watts <= 0 && !LoadPointNames.Contains(item.Name)) continue;
                if (watts <= 0) watts = InferDefaultLoadWatts(item.Name, props);
                if (watts <= 0) continue;

                double qty = ParseFirstDouble(props.GetValueOrDefault("Quantity", "1"), 1);
                if (qty <= 0) qty = 1;

                string key = $"{item.Name}||{Math.Round(watts, 1)}";
                if (!dict.TryGetValue(key, out var entry))
                {
                    entry = (item.Name, new LoadAggregateRow
                    {
                        Category = item.Name,
                        WattsPerUnit = watts,
                        DemandFactor = ApplicationSettings.GetDiversificationFactor(item.Name)
                    });
                    dict[key] = entry;
                }
                entry.Row.Qty += (int)Math.Ceiling(qty);
            }

            // Disambiguate category names when multiple distinct wattages exist for the same item name (e.g. 9W vs 150W LED Light)
            var multiVariantNames = dict.Values
                .GroupBy(v => v.BaseName, StringComparer.OrdinalIgnoreCase)
                .Where(g => g.Count() > 1)
                .Select(g => g.Key)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            var rows = dict.Values.Select(v => multiVariantNames.Contains(v.BaseName)
                ? new LoadAggregateRow
                {
                    Category = $"{v.BaseName} ({v.Row.WattsPerUnit:0.#}W)",
                    Qty = v.Row.Qty,
                    WattsPerUnit = v.Row.WattsPerUnit,
                    DemandFactor = v.Row.DemandFactor
                }
                : v.Row).ToList();

            // If SLD items had no load fixtures directly placed, fall back to Layout Room components
            if (rows.Count == 0 && rooms != null)
            {
                var roomDict = new Dictionary<string, LoadAggregateRow>(StringComparer.OrdinalIgnoreCase);
                foreach (var comp in rooms.SelectMany(rm => rm.Components))
                {
                    if (comp.Count <= 0 || comp.Wattage <= 0) continue;
                    string baseName = string.IsNullOrWhiteSpace(comp.Name) ? comp.Type : comp.Name;
                    string key = $"{baseName}||{Math.Round(comp.Wattage, 1)}";
                    if (!roomDict.TryGetValue(key, out var agg))
                    {
                        agg = new LoadAggregateRow
                        {
                            Category = baseName,
                            WattsPerUnit = comp.Wattage,
                            DemandFactor = ApplicationSettings.GetDiversificationFactor(baseName)
                        };
                        roomDict[key] = agg;
                    }
                    agg.Qty += comp.Count;
                }
                rows.AddRange(roomDict.Values);
            }

            return rows.OrderBy(v => v.Category).ToList();
        }

        private static double InferDefaultLoadWatts(string itemName, Dictionary<string, string> props)
        {
            if (itemName == "LED Light")
            {
                double w = ParseFirstDouble(props.GetValueOrDefault("Wattage / Spec", ""), 0);
                return w > 0 ? w : 18;
            }
            if (itemName is "Ceiling Fan" or "Exhaust Fan" or "Wall Fan" or "Pedestal Fan" or "Fans (AC, Exhaust, Circulator)")
            {
                double w = ParseFirstDouble(props.GetValueOrDefault("Power / Sweep", ""), 0);
                if (w > 0) return w;
            }
            return itemName switch
            {
                "BLDC Fan" => 35,
                "Fans (AC, Exhaust, Circulator)" => 52,
                "Ceiling Fan" => 38,
                "Wall Fan" => 85,
                "Pedestal Fan" => 75,
                "Exhaust Fan" => 40,
                "Air Conditioning" or "Split AC" or "AC Point" => 1600,
                "Geyser Point" or "Geyser" => 2000,
                "Power & Industrial Socket" => 1500,
                "Point Switch Board" => 0,
                "Call Bell" => 5,
                "Lifts" => props.GetValueOrDefault("Lift Type", "").Contains("Goods", StringComparison.OrdinalIgnoreCase) ? 15000 : 11000,
                _ => 60
            };
        }

        private static double ParseFirstDouble(string? raw, double fallback)
        {
            if (string.IsNullOrWhiteSpace(raw)) return fallback;
            var cleaned = raw.Replace(",", "");
            var m = Regex.Match(cleaned, @"-?\d+(\.\d+)?");
            return m.Success && double.TryParse(m.Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var val)
                ? val
                : fallback;
        }

        private static void ApplyGridBorder(ExcelRange range)
        {
            range.Style.Border.Top.Style = ExcelBorderStyle.Thin;
            range.Style.Border.Bottom.Style = ExcelBorderStyle.Thin;
            range.Style.Border.Left.Style = ExcelBorderStyle.Thin;
            range.Style.Border.Right.Style = ExcelBorderStyle.Thin;
        }

        private static double EstimateTextHeight(string text, int approxCharsPerLine)
        {
            if (string.IsNullOrEmpty(text)) return 18;
            int lines = 0;
            foreach (var rawLine in text.Split('\n'))
            {
                lines += Math.Max(1, (int)Math.Ceiling((double)rawLine.Length / approxCharsPerLine));
            }
            return Math.Max(18, Math.Min(180, lines * 13.5 + 6));
        }
    }
}
