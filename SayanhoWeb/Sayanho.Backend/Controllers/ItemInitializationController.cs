using Microsoft.AspNetCore.Mvc;
using Sayanho.Core.Logic;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Sayanho.Backend.Controllers
{
    [Route("api/item-initialization")]
    [ApiController]
    public class ItemInitializationController : ControllerBase
    {
        [HttpPost("initialize")]
        public IActionResult InitializeItem([FromBody] InitializeItemRequest request)
        {
            if (request == null || string.IsNullOrEmpty(request.Name))
            {
                return BadRequest("Invalid request.");
            }

            var response = new InitializeItemResponse
            {
                Incomer = new Dictionary<string, string>(),
                Outgoing = new List<Dictionary<string, string>>(),
                Accessories = new List<Dictionary<string, string>>(),
                Properties = new List<Dictionary<string, string>>()
            };

            var defaultValues = request.Properties;
            if (defaultValues == null || defaultValues.Count == 0)
            {
                // If properties are not provided, try to load them
                var (props, _, _) = DatabaseLoader.LoadDefaultPropertiesFromDatabase(request.Name, 1);
                defaultValues = props;
            }
            
            if (defaultValues == null || defaultValues.Count == 0)
            {
                 return Ok(response);
            }

            var firstProp = defaultValues[0];

            if (request.Name == "Source")
            {
                 // Source properties are handled by frontend defaults
            }
            else if (request.Name == "Main Switch")
            {
                var endboxOptions = new Dictionary<string, string>
                {
                    { "endbox_required", "false" },
                    { "number_of_endbox", "2" }
                };
                response.Accessories.Add(endboxOptions);
            }
            else if (request.Name == "Change Over Switch")
            {
                if (!firstProp.ContainsKey("Current Rating")) firstProp["Current Rating"] = "63 A";
                if (!firstProp.ContainsKey("Voltage")) firstProp["Voltage"] = "415V TPN";
            }
            else if (request.Name == "Point Switch Board")
            {
                var orboardOptions = new Dictionary<string, string>
                {
                    { "orboard_required", "false" },
                    { "number_of_onboard", "1" }
                };
                response.Accessories.Add(orboardOptions);
            }
            else if (request.Name == "VTPN")
            {
                int vtpnCurrentRating = 250;
                if (firstProp.ContainsKey("Current Rating"))
                {
                    var match = Regex.Match(firstProp["Current Rating"], @"\d+");
                    if (match.Success)
                    {
                        vtpnCurrentRating = int.Parse(match.Value);
                    }
                }

                // Get Incomer options (MCCB - brand neutral, prefer FP then TP)
                var incomers = DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCCB", 2).Properties;
                var selectedIncomer = incomers.FirstOrDefault(row =>
                        row.GetValueOrDefault("Pole", "") == "FP" &&
                        row.GetValueOrDefault("Current Rating", "").Contains($"{vtpnCurrentRating}"))
                    ?? incomers.FirstOrDefault(row => row.GetValueOrDefault("Current Rating", "").Contains($"{vtpnCurrentRating}"))
                    ?? incomers.FirstOrDefault();

                if (selectedIncomer != null)
                {
                    response.Incomer = new Dictionary<string, string>(selectedIncomer);
                }

                // Get Outgoing options (MCB, TP)
                var selectedMCBData = DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB", 2).Properties
                    .Where(row => row.GetValueOrDefault("Pole") == "TP")
                    .OrderBy(row => ParseFirstInt(row.GetValueOrDefault("Current Rating")))
                    .FirstOrDefault();

                if (selectedMCBData != null)
                {
                    string wayText = firstProp.GetValueOrDefault("Way", "4 way (4+12)");
                    var match = Regex.Match(wayText, @"\d+");
                    if (int.TryParse(match.Value, out int wayValue))
                    {
                        for (int i = 0; i < wayValue; i++)
                        {
                            response.Outgoing.Add(new Dictionary<string, string>(selectedMCBData));
                        }
                    }
                }
            }
            else if (request.Name == "SPN DB")
            {
                // Default incomer: 2P 30mA RCCB (Sheet 29) per IS 732:2019 & CEA Safety Regs 2023
                var rccbOptions = DatabaseLoader.LoadDefaultPropertiesFromDatabase("RCCB", 2).Properties
                    .Where(row => row.GetValueOrDefault("Pole") == "2P")
                    .ToList();

                var priorityList = new[] { "40 A", "25 A", "63 A" };
                Dictionary<string, string>? selectedIncomer = null;
                foreach (var p in priorityList)
                {
                    selectedIncomer = rccbOptions.FirstOrDefault(r => string.Equals(r.GetValueOrDefault("Current Rating"), p, StringComparison.OrdinalIgnoreCase));
                    if (selectedIncomer != null) break;
                }
                selectedIncomer ??= rccbOptions.FirstOrDefault();

                if (selectedIncomer != null)
                {
                    var incomerCopy = new Dictionary<string, string>(selectedIncomer)
                    {
                        ["Item"] = "RCCB",
                        ["SelectedSensitivity"] = "30 mA"
                    };
                    response.Incomer = incomerCopy;
                }

                // Outgoing (MCB, SP)
                var selectedMCBData = DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB", 2).Properties
                    .Where(row => row.GetValueOrDefault("Pole") == "SP")
                    .OrderBy(row => ParseFirstInt(row.GetValueOrDefault("Current Rating")))
                    .FirstOrDefault();

                string wayText = firstProp.GetValueOrDefault("Way", "6 way (2+4)");
                var match = Regex.Match(wayText, @"(?<=2\+)\d+");
                if (!match.Success) match = Regex.Match(wayText, @"\d+");

                if (selectedMCBData != null && int.TryParse(match.Value, out int wayValue))
                {
                    for (int i = 0; i < wayValue; i++)
                    {
                        response.Outgoing.Add(new Dictionary<string, string>(selectedMCBData));
                    }
                }

                // Auto-attach matching SPN DB Cable End Box (Sheet 18: 6 way=2.23.1, 8 way=2.23.2, 10 way=2.23.3 for 2+10, 14 way=2.23.4 for 2+14)
                var endBoxRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("End box for SPN DB", 2).Properties;
                if (endBoxRows.Count > 0)
                {
                    int firstNum = ParseFirstInt(wayText);
                    int outWays = int.TryParse(match.Value, out int parsedOut) ? parsedOut : 0;
                    int totalWay = (wayText.StartsWith("2+") && outWays > 0) ? 2 + outWays : firstNum;

                    var matchedEndBox =
                        endBoxRows.FirstOrDefault(r => ParseFirstInt(r.GetValueOrDefault("Way")) == totalWay)
                        ?? (outWays > 0 ? endBoxRows.FirstOrDefault(r => ParseFirstInt(r.GetValueOrDefault("Way")) == outWays) : null)
                        ?? endBoxRows
                            .Where(r => ParseFirstInt(r.GetValueOrDefault("Way")) >= (outWays > 0 ? outWays : totalWay))
                            .OrderBy(r => ParseFirstInt(r.GetValueOrDefault("Way")))
                            .FirstOrDefault()
                        ?? endBoxRows.LastOrDefault();

                    if (matchedEndBox != null)
                    {
                        var acc = new Dictionary<string, string>(matchedEndBox)
                        {
                            ["endbox_required"] = "true",
                            ["number_of_endbox"] = "2",
                            ["Item"] = "End box for SPN DB"
                        };
                        response.Accessories.Add(acc);
                    }
                }
            }
            else if (request.Name == "HTPN")
            {
                // Default incomer: 4P RCCB (Sheet 29) per IS 732:2019 & CEA Safety Regs 2023
                var rccbOptions = DatabaseLoader.LoadDefaultPropertiesFromDatabase("RCCB", 2).Properties
                    .Where(row => row.GetValueOrDefault("Pole") == "4P")
                    .ToList();

                var priorityList = new[] { "63 A", "40 A", "25 A" };
                Dictionary<string, string>? selectedIncomer = null;
                foreach (var p in priorityList)
                {
                    selectedIncomer = rccbOptions.FirstOrDefault(r => string.Equals(r.GetValueOrDefault("Current Rating"), p, StringComparison.OrdinalIgnoreCase));
                    if (selectedIncomer != null) break;
                }
                selectedIncomer ??= rccbOptions.FirstOrDefault();

                if (selectedIncomer != null)
                {
                    var incomerCopy = new Dictionary<string, string>(selectedIncomer)
                    {
                        ["Item"] = "RCCB",
                        ["SelectedSensitivity"] = "30 mA"
                    };
                    response.Incomer = incomerCopy;
                }

                var selectedMCBData = DatabaseLoader.LoadDefaultPropertiesFromDatabase("MCB", 2).Properties
                    .Where(row => row.GetValueOrDefault("Pole") == "SP")
                    .OrderBy(row => ParseFirstInt(row.GetValueOrDefault("Current Rating")))
                    .FirstOrDefault();

                string wayText = firstProp.GetValueOrDefault("Way", "4 way (4+12)");
                var match = Regex.Match(wayText, @"\d+");
                if (selectedMCBData != null && int.TryParse(match.Value, out int wayValue))
                {
                    for (int i = 0; i < wayValue * 3; i++)
                    {
                        response.Outgoing.Add(new Dictionary<string, string>(selectedMCBData));
                    }
                }

                // Auto-attach matching Horizontal TPN DB End Box (Sheet 19)
                var endBoxRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("End box for Horizontal TPN DB", 2).Properties;
                if (endBoxRows.Count > 0)
                {
                    var matchedEndBox = endBoxRows.FirstOrDefault(r =>
                        ParseFirstInt(r.GetValueOrDefault("Way")) == ParseFirstInt(wayText)) ?? endBoxRows[0];
                    var acc = new Dictionary<string, string>(matchedEndBox)
                    {
                        ["endbox_required"] = "true",
                        ["number_of_endbox"] = "2",
                        ["Item"] = "End box for Horizontal TPN DB"
                    };
                    response.Accessories.Add(acc);
                }
            }
            else if (request.Name == "Rising Mains")
            {
                response.Accessories.Add(new Dictionary<string, string>
                {
                    { "Length_m", "12" },
                    { "TapOff_Count", "4" }
                });
            }
            else if (request.Name == "Transformer" || request.Name == "DG Set")
            {
                response.Accessories.Add(new Dictionary<string, string>
                {
                    { "earthing_stations_neutral", "2" },
                    { "earthing_stations_body", "2" },
                    { "earthing_type", "Copper Plate (With Charcoal & Salt)" }
                });
            }
            else if (request.Name == "VCB Panel")
            {
                response.Accessories.Add(new Dictionary<string, string>
                {
                    { "earthing_stations_body", "2" },
                    { "earthing_type", "Copper Plate (With Charcoal & Salt)" }
                });
            }
            else if (request.Name == "Air Conditioning" || request.Name == "AC Point" || request.Name == "Split AC")
            {
                var acRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Air Conditioning", 2).Properties;
                string trRaw = firstProp.GetValueOrDefault("recommendedTR", "")
                    is { Length: > 0 } rt ? rt
                    : firstProp.GetValueOrDefault("tonnage", "");
                if (string.IsNullOrWhiteSpace(trRaw))
                {
                    var specStr = firstProp.GetValueOrDefault("Capacity / Spec", "");
                    var trMatch = Regex.Match(specStr, @"(\d+(?:\.\d+)?)\s*(?:TR|Ton)", RegexOptions.IgnoreCase);
                    if (trMatch.Success) trRaw = trMatch.Groups[1].Value;
                }

                Dictionary<string, string>? selectedAcRow = null;
                if (double.TryParse(Regex.Match(trRaw ?? "", @"\d+(?:\.\d+)?").Value, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double tr) && tr > 0 && acRows.Count > 0)
                {
                    string requestedCat = firstProp.GetValueOrDefault("AC Category", "");
                    bool wantsWindow = requestedCat.Contains("Window", StringComparison.OrdinalIgnoreCase)
                        || request.Name.Equals("Window AC", StringComparison.OrdinalIgnoreCase);
                    bool wantsSplit = !wantsWindow && (
                        requestedCat.Contains("Split", StringComparison.OrdinalIgnoreCase)
                        || request.Name.Equals("Split AC", StringComparison.OrdinalIgnoreCase)
                        || request.Name.Equals("AC Point", StringComparison.OrdinalIgnoreCase));
                    bool wantsCassette = !wantsWindow && requestedCat.Contains("Cassette", StringComparison.OrdinalIgnoreCase);

                    var familyPool = wantsSplit
                        ? acRows.Where(r => r.GetValueOrDefault("AC Category", "").Contains("Split", StringComparison.OrdinalIgnoreCase)
                                         && !r.GetValueOrDefault("AC Category", "").Contains("Window", StringComparison.OrdinalIgnoreCase)).ToList()
                        : wantsWindow
                            ? acRows.Where(r => r.GetValueOrDefault("AC Category", "").Contains("Window", StringComparison.OrdinalIgnoreCase)).ToList()
                            : wantsCassette
                                ? acRows.Where(r => r.GetValueOrDefault("AC Category", "").Contains("Cassette", StringComparison.OrdinalIgnoreCase)).ToList()
                                : acRows;
                    if (familyPool.Count == 0) familyPool = acRows;

                    var catPool = !string.IsNullOrWhiteSpace(requestedCat)
                        ? familyPool.Where(r => string.Equals(r.GetValueOrDefault("AC Category", ""), requestedCat, StringComparison.OrdinalIgnoreCase)).ToList()
                        : new List<Dictionary<string, string>>();
                    var searchPool = catPool.Count > 0 ? catPool : familyPool;

                    string targetTrFixed = tr.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture);
                    string? preferredDsr = wantsWindow
                        ? null
                        : (tr <= 1.0 ? "32.1.1"
                            : tr <= 1.5 ? (requestedCat.Contains("Split AC", StringComparison.OrdinalIgnoreCase) ? "32.3.1" : "32.1.2")
                            : tr <= 2.0 ? "32.3.8"
                            : null);

                    selectedAcRow = (preferredDsr != null
                            ? searchPool.FirstOrDefault(r => r.GetValueOrDefault("GS", "").Contains(preferredDsr, StringComparison.OrdinalIgnoreCase))
                            : null)
                        ?? searchPool.FirstOrDefault(r => r.GetValueOrDefault("Capacity / Spec", "").Contains($"{targetTrFixed} TR", StringComparison.OrdinalIgnoreCase))
                        ?? (preferredDsr != null
                            ? familyPool.FirstOrDefault(r => r.GetValueOrDefault("GS", "").Contains(preferredDsr, StringComparison.OrdinalIgnoreCase))
                            : null)
                        ?? familyPool.FirstOrDefault(r => r.GetValueOrDefault("Capacity / Spec", "").Contains($"{targetTrFixed} TR", StringComparison.OrdinalIgnoreCase))
                        ?? searchPool.FirstOrDefault();

                    if (selectedAcRow != null)
                    {
                        var updatedProps = new Dictionary<string, string>(firstProp);
                        foreach (var kv in selectedAcRow)
                        {
                            updatedProps[kv.Key] = kv.Value;
                        }
                        if (!updatedProps.ContainsKey("Power") || updatedProps["Power"] == "1600 W" || string.IsNullOrWhiteSpace(updatedProps["Power"]))
                        {
                            int watts = tr <= 1.0 ? 1200 : tr <= 1.5 ? 1600 : tr <= 2.0 ? 2200 : (int)Math.Round(tr * 1050);
                            updatedProps["Power"] = $"{watts} W";
                        }
                        updatedProps["recommendedTR"] = tr.ToString("0.#", System.Globalization.CultureInfo.InvariantCulture);
                        response.Properties.Add(updatedProps);
                    }
                }

                string acCat = selectedAcRow?.GetValueOrDefault("AC Category", "") ?? firstProp.GetValueOrDefault("AC Category", "");
                bool needsPiping = acCat.Contains("Split", StringComparison.OrdinalIgnoreCase) ||
                                   acCat.Contains("Cassette", StringComparison.OrdinalIgnoreCase) ||
                                   request.Name == "Split AC";
                if (needsPiping)
                {
                    response.Accessories.Add(new Dictionary<string, string>
                    {
                        { "copper_piping_m", "5" },
                        { "frls_cable_m", "5" },
                        { "drain_pipe_m", "5" },
                        { "auto_piping", "true" }
                    });
                }
            }
            else if (request.Name == "Fire Alarm System")
            {
                string device = firstProp.GetValueOrDefault("Device / Panel", "");
                if (device.Contains("FACP", StringComparison.OrdinalIgnoreCase))
                {
                    response.Accessories.Add(new Dictionary<string, string>
                    {
                        { "MaxDevicesPerLoop", "126" },
                        { "AutoIsolatorPerNDevices", "20" },
                        { "Loops", device.Contains("Four", StringComparison.OrdinalIgnoreCase) ? "4" : "2" }
                    });
                }
            }
            else if (request.Name == "LT Cubical Panel")
            {
                response.Incomer = new Dictionary<string, string>();
                response.Outgoing = new List<Dictionary<string, string>>();
                response.Accessories = new List<Dictionary<string, string>>();
            }
            else if (request.Name == "Earth Busbar")
            {
                response.Incomer = new Dictionary<string, string>
                {
                    ["Length"] = firstProp.GetValueOrDefault("Length", "1"),
                    ["Taps"] = firstProp.GetValueOrDefault("Taps", "6"),
                    ["EarthingType"] = "Combined Body & System Earth Busbar"
                };
                response.Outgoing = new List<Dictionary<string, string>>();
                response.Accessories = new List<Dictionary<string, string>>();
            }

            return Ok(response);
        }

        private static int ParseFirstInt(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return int.MaxValue;
            var m = Regex.Match(text, @"\d+");
            return m.Success && int.TryParse(m.Value, out int v) ? v : int.MaxValue;
        }
    }

    public class InitializeItemRequest
    {
        public string Name { get; set; } = string.Empty;
        public List<Dictionary<string, string>> Properties { get; set; } = new List<Dictionary<string, string>>();
    }

    public class InitializeItemResponse
    {
        public Dictionary<string, string> Incomer { get; set; } = new Dictionary<string, string>();
        public List<Dictionary<string, string>> Outgoing { get; set; } = new List<Dictionary<string, string>>();
        public List<Dictionary<string, string>> Accessories { get; set; } = new List<Dictionary<string, string>>();
        public List<Dictionary<string, string>> Properties { get; set; } = new List<Dictionary<string, string>>();
    }
}
