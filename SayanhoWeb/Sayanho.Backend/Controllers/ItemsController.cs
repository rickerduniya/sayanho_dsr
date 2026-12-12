using Microsoft.AspNetCore.Mvc;
using Sayanho.Core.Models;
using Sayanho.Core.Logic;
using System.Collections.Generic;
using System.Linq;
using System.Drawing;

namespace Sayanho.Backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class ItemsController : ControllerBase
    {
        [HttpGet]
        public IEnumerable<ItemData> Get([FromQuery] string? taxParityMode = null)
        {
            // Full unified catalog (CPWD DSR 2025 + Dept SoR 2026 + Legacy compatibility aliases)
            var itemNames = new List<string>
            {
                // HT & Substation & Captive Power
                "VCB Panel", "Transformer", "DG Set",
                // LT Distribution & Conditioning
                "Source", "LT Cubical Panel", "APFC Panel", "UPS", "Rising Mains", "Busbar Chamber", "VTPN", "HTPN", "SPN DB",
                // Switchgear & Protection
                "Main Switch", "Change Over Switch", "MCCB", "RCCB",
                // Switchboards & Sockets
                "Point Switch Board", "Power & Industrial Socket", "Avg. 5A Switch Board", "Geyser Point", "Call Bell",
                // Lighting & Controls
                "LED Light", "Lighting Controls", "Pole Erection", "Bulb", "Tube Light",
                // Fans (separate CPWD BLDC + Dept SoR Ceiling / Exhaust / Wall / Pedestal)
                "BLDC Fan", "Ceiling Fan", "Exhaust Fan", "Wall Fan", "Pedestal Fan",
                // HVAC & Vertical Transport
                "Air Conditioning", "Lifts", "AC Point", "Split AC",
                // Earthing, Lightning & Fire Alarm
                "Earthing", "Earth Busbar", "Lightning Conductor", "Fire Alarm System",
                // Infrastructure
                "Cable Tray"
            };

            var items = new List<ItemData>();

            foreach (var name in itemNames)
            {
                var (properties, _, _) = DatabaseLoader.LoadDefaultPropertiesFromDatabase(name, 0, taxParityMode);
                
                var item = new ItemData
                {
                    Name = name,
                    Quantity = 0,
                    Rate = 0,
                    Power = GetDefaultPower(name),
                    Size = GetDefaultSize(name),
                    IconPath = GetIconPath(name),
                    ConnectionPoints = GetDefaultConnectionPoints(name),
                    Outgoing = GetDefaultOutgoing(name)
                };

                if (properties.Any())
                {
                    var firstProp = properties.First();
                    if (firstProp.ContainsKey("Rate") && double.TryParse(firstProp["Rate"], System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double rate))
                        item.Rate = (int)Math.Round(rate);
                }

                items.Add(item);
            }

            return items;
        }

        [HttpGet("catalog")]
        public IActionResult GetCatalog()
        {
            return Ok(new
            {
                index = DatabaseLoader.LoadIndexCatalog(),
                settingsDar = DatabaseLoader.LoadCpwdSettingsDar()
            });
        }

        [HttpGet("properties")]
        public IActionResult GetProperties([FromQuery] string name, [FromQuery] int condition = 0, [FromQuery] string? taxParityMode = null)
        {
            if (string.IsNullOrWhiteSpace(name))
            {
                return BadRequest(new { message = "Item name is required" });
            }

            var (properties, alt1, alt2) = DatabaseLoader.LoadDefaultPropertiesFromDatabase(name, condition, taxParityMode);
            return Ok(new
            {
                properties,
                alternativeCompany1 = alt1,
                alternativeCompany2 = alt2
            });
        }

        private int GetDefaultPower(string name)
        {
            return name switch
            {
                "LED Light" => 18,
                "Bulb" => 9,
                "Tube Light" => 20,
                "BLDC Fan" => 35,
                "Fans (AC, Exhaust, Circulator)" => 52,
                "Ceiling Fan" => 38,
                "Exhaust Fan" => 40,
                "Wall Fan" => 85,
                "Pedestal Fan" => 75,
                "Air Conditioning" => 1600,
                "Split AC" => 1600,
                "AC Point" => 1600,
                "Geyser Point" => 2000,
                "Power & Industrial Socket" => 1500,
                "Lighting Controls" => 5,
                "Fire Alarm System" => 150,
                "Lifts" => 11000,
                _ => 0
            };
        }

        private System.Drawing.Size GetDefaultSize(string name)
        {
            return name switch
            {
                "Source" => new System.Drawing.Size(60, 60),
                "VCB Panel" => new System.Drawing.Size(140, 140),
                "Transformer" => new System.Drawing.Size(140, 140),
                "DG Set" => new System.Drawing.Size(140, 120),
                "Main Switch" => new System.Drawing.Size(60, 80),
                "Change Over Switch" => new System.Drawing.Size(80, 80),
                "MCCB" => new System.Drawing.Size(60, 80),
                "RCCB" => new System.Drawing.Size(60, 80),
                "SPN DB" => new System.Drawing.Size(100, 120),
                "VTPN" => new System.Drawing.Size(120, 150),
                "Rising Mains" => new System.Drawing.Size(100, 180),
                "LT Cubical Panel" => new System.Drawing.Size(300, 200),
                "APFC Panel" => new System.Drawing.Size(120, 100),
                "UPS" => new System.Drawing.Size(120, 100),
                "Busbar Chamber" => new System.Drawing.Size(360, 150),
                "HTPN" => new System.Drawing.Size(150, 120),
                "LED Light" => new System.Drawing.Size(50, 50),
                "Lighting Controls" => new System.Drawing.Size(50, 50),
                "Pole Erection" => new System.Drawing.Size(80, 120),
                "BLDC Fan" => new System.Drawing.Size(50, 50),
                "Ceiling Fan" => new System.Drawing.Size(60, 60),
                "Exhaust Fan" => new System.Drawing.Size(60, 60),
                "Wall Fan" => new System.Drawing.Size(80, 80),
                "Pedestal Fan" => new System.Drawing.Size(80, 90),
                "Fans (AC, Exhaust, Circulator)" => new System.Drawing.Size(50, 50),
                "Air Conditioning" => new System.Drawing.Size(60, 60),
                "Lifts" => new System.Drawing.Size(110, 110),
                "Power & Industrial Socket" => new System.Drawing.Size(55, 55),
                "Earthing" => new System.Drawing.Size(60, 70),
                "Earth Busbar" => new System.Drawing.Size(240, 60),
                "Lightning Conductor" => new System.Drawing.Size(80, 100),
                "Fire Alarm System" => new System.Drawing.Size(120, 100),
                "Cable Tray" => new System.Drawing.Size(120, 80),
                "Bulb" => new System.Drawing.Size(40, 40),
                "Tube Light" => new System.Drawing.Size(50, 50),
                "Call Bell" => new System.Drawing.Size(50, 50),
                _ => new System.Drawing.Size(60, 60)
            };
        }

        private Dictionary<string, System.Drawing.Point> GetDefaultConnectionPoints(string name)
        {
            var points = new Dictionary<string, System.Drawing.Point>();
            
            switch (name)
            {
                case "Source":
                    points.Add("Out", new System.Drawing.Point(30, 60));
                    break;
                case "DG Set":
                    points.Add("Out", new System.Drawing.Point(70, 120));
                    points.Add("earth_left", new System.Drawing.Point(0, 60));
                    points.Add("earth_right", new System.Drawing.Point(140, 60));
                    points.Add("earth_neutral", new System.Drawing.Point(140, 92));
                    break;
                case "APFC Panel":
                    points.Add("In", new System.Drawing.Point(60, 0));
                    points.Add("earth_left", new System.Drawing.Point(0, 50));
                    points.Add("earth_right", new System.Drawing.Point(120, 50));
                    break;
                case "UPS":
                    points.Add("In", new System.Drawing.Point(60, 0));
                    points.Add("Out", new System.Drawing.Point(60, 100));
                    points.Add("earth_left", new System.Drawing.Point(0, 50));
                    points.Add("earth_right", new System.Drawing.Point(120, 50));
                    break;
                case "Lifts":
                    points.Add("In", new System.Drawing.Point(55, 0));
                    break;
                case "Pole Erection":
                    points.Add("In", new System.Drawing.Point(40, 0));
                    points.Add("Out", new System.Drawing.Point(40, 120));
                    break;
                case "Cable Tray":
                    points.Add("In", new System.Drawing.Point(60, 0));
                    points.Add("Out", new System.Drawing.Point(60, 80));
                    break;
                case "Wall Fan":
                    points.Add("In", new System.Drawing.Point(40, 0));
                    break;
                case "Pedestal Fan":
                    points.Add("In", new System.Drawing.Point(40, 0));
                    break;
                case "Ceiling Fan":
                case "Exhaust Fan":
                case "BLDC Fan":
                    points.Add("In", new System.Drawing.Point(30, 0));
                    break;
                case "Lightning Conductor":
                    points.Add("In", new System.Drawing.Point(40, 0));
                    points.Add("Out", new System.Drawing.Point(40, 100));
                    break;
                case "VCB Panel":
                    points.Add("In", new System.Drawing.Point(70, 0));
                    points.Add("Out1", new System.Drawing.Point(40, 140));
                    points.Add("Out2", new System.Drawing.Point(100, 140));
                    points.Add("earth_left", new System.Drawing.Point(0, 70));
                    points.Add("earth_right", new System.Drawing.Point(140, 70));
                    break;
                case "Transformer":
                    points.Add("In", new System.Drawing.Point(70, 0));
                    points.Add("Out", new System.Drawing.Point(70, 140));
                    points.Add("earth_left", new System.Drawing.Point(0, 70));
                    points.Add("earth_right", new System.Drawing.Point(140, 70));
                    points.Add("earth_neutral", new System.Drawing.Point(140, 108));
                    break;
                case "Main Switch":
                    points.Add("In", new System.Drawing.Point(30, 0));
                    points.Add("Out", new System.Drawing.Point(30, 80));
                    points.Add("earth_left", new System.Drawing.Point(0, 40));
                    points.Add("earth_right", new System.Drawing.Point(60, 40));
                    break;
                case "MCCB":
                case "RCCB":
                    points.Add("In", new System.Drawing.Point(30, 0));
                    points.Add("Out", new System.Drawing.Point(30, 80));
                    break;
                case "Lighting Controls":
                    points.Add("In", new System.Drawing.Point(25, 0));
                    points.Add("Out", new System.Drawing.Point(25, 50));
                    break;
                case "Change Over Switch":
                    points.Add("In1", new System.Drawing.Point(24, 0));
                    points.Add("In2", new System.Drawing.Point(68, 0));
                    points.Add("Out", new System.Drawing.Point(47, 80));
                    points.Add("earth_left", new System.Drawing.Point(0, 40));
                    points.Add("earth_right", new System.Drawing.Point(80, 40));
                    break;
                case "SPN DB":
                    points.Add("In", new System.Drawing.Point(50, 0));
                    points.Add("Out1", new System.Drawing.Point(20, 120));
                    points.Add("Out2", new System.Drawing.Point(50, 120));
                    points.Add("Out3", new System.Drawing.Point(80, 120));
                    points.Add("earth_left", new System.Drawing.Point(0, 60));
                    points.Add("earth_right", new System.Drawing.Point(100, 60));
                    break;
                case "VTPN":
                    points.Add("In", new System.Drawing.Point(60, 0));
                    points.Add("Out", new System.Drawing.Point(60, 150));
                    points.Add("earth_left", new System.Drawing.Point(0, 75));
                    points.Add("earth_right", new System.Drawing.Point(120, 75));
                    break;
                case "HTPN":
                    points.Add("In", new System.Drawing.Point(75, 0));
                    points.Add("Out", new System.Drawing.Point(75, 120));
                    points.Add("earth_left", new System.Drawing.Point(0, 60));
                    points.Add("earth_right", new System.Drawing.Point(150, 60));
                    break;
                case "Rising Mains":
                    points.Add("In", new System.Drawing.Point(50, 180));
                    points.Add("Out1", new System.Drawing.Point(100, 30));
                    points.Add("Out2", new System.Drawing.Point(100, 70));
                    points.Add("Out3", new System.Drawing.Point(100, 110));
                    points.Add("Out4", new System.Drawing.Point(100, 150));
                    points.Add("earth_left", new System.Drawing.Point(0, 90));
                    points.Add("earth_right", new System.Drawing.Point(100, 90));
                    break;
                case "Busbar Chamber":
                    points.Add("in", new System.Drawing.Point(180, 0)); // Lowercase 'in'
                    points.Add("out1", new System.Drawing.Point(30, 150));
                    points.Add("out2", new System.Drawing.Point(90, 150));
                    points.Add("out3", new System.Drawing.Point(150, 150));
                    points.Add("out4", new System.Drawing.Point(210, 150));
                    points.Add("out5", new System.Drawing.Point(270, 150));
                    points.Add("out6", new System.Drawing.Point(330, 150));
                    points.Add("earth_left", new System.Drawing.Point(0, 75));
                    points.Add("earth_right", new System.Drawing.Point(360, 75));
                    break;
                case "LT Cubical Panel":
                    points.Add("earth_left", new System.Drawing.Point(0, 100));
                    points.Add("earth_right", new System.Drawing.Point(300, 100));
                    break;
                case "Earthing":
                    points.Add("In", new System.Drawing.Point(30, 0));
                    points.Add("earth_left", new System.Drawing.Point(0, 35));
                    points.Add("earth_right", new System.Drawing.Point(60, 35));
                    break;
                case "Earth Busbar":
                    points.Add("earth_tap1", new System.Drawing.Point(30, 0));
                    points.Add("earth_tap2", new System.Drawing.Point(66, 0));
                    points.Add("earth_tap3", new System.Drawing.Point(102, 0));
                    points.Add("earth_tap4", new System.Drawing.Point(138, 0));
                    points.Add("earth_tap5", new System.Drawing.Point(174, 0));
                    points.Add("earth_tap6", new System.Drawing.Point(210, 0));
                    points.Add("earth_out1", new System.Drawing.Point(60, 60));
                    points.Add("earth_out2", new System.Drawing.Point(180, 60));
                    points.Add("earth_left", new System.Drawing.Point(0, 30));
                    points.Add("earth_right", new System.Drawing.Point(240, 30));
                    break;
                case "Fire Alarm System":
                    points.Add("In", new System.Drawing.Point(60, 0));
                    points.Add("Out1", new System.Drawing.Point(30, 100));
                    points.Add("Out2", new System.Drawing.Point(90, 100));
                    break;
                default:
                    points.Add("In", new System.Drawing.Point(0, 0));
                    break;
            }
            return points;
        }

        private string GetIconPath(string name)
        {
            var iconMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { "Source", "source.svg" },
                { "VCB Panel", "vcb_panel.svg" },
                { "Transformer", "transformer.svg" },
                { "DG Set", "dg_set.svg" },
                { "Main Switch", "main switch.svg" },
                { "Change Over Switch", "change over.svg" },
                { "MCCB", "mccb.svg" },
                { "RCCB", "rccb.svg" },
                { "SPN DB", "SPN DB.svg" },
                { "VTPN", "vtpn.svg" },
                { "HTPN", "HTPN.svg" },
                { "Rising Mains", "rising_mains.svg" },
                { "APFC Panel", "apfc_panel.svg" },
                { "UPS", "ups.svg" },
                { "Lifts", "lift.svg" },
                { "Pole Erection", "pole_erection.svg" },
                { "Cable Tray", "cable_tray.svg" },
                { "Lightning Conductor", "lightning_conductor.svg" },
                { "Bulb", "bulb.svg" },
                { "LED Light", "tube-light.svg" },
                { "Lighting Controls", "lighting_controls.svg" },
                { "Ceiling Fan", "ceiling-fan.svg" },
                { "BLDC Fan", "ceiling-fan.svg" },
                { "Wall Fan", "wall_fan.svg" },
                { "Pedestal Fan", "pedestal_fan.svg" },
                { "Fans (AC, Exhaust, Circulator)", "ceiling-fan.svg" },
                { "Point Switch Board", "point_switch_board.svg" },
                { "Avg. 5A Switch Board", "avg_5a_switch_board.svg" },
                { "Power & Industrial Socket", "avg_5a_switch_board.svg" },
                { "AC Point", "split-ac.svg" },
                { "Air Conditioning", "split-ac.svg" },
                { "Geyser Point", "geyser.svg" },
                { "Exhaust Fan", "exhaust-fan.svg" },
                { "Tube Light", "tube-light.svg" },
                { "Call Bell", "call-bell.svg" },
                { "Garden Light", "garden-light.svg" },
                { "Gate Light", "gate-light.svg" },
                { "LT Cubical Panel", "cubicle_panel.svg" },
                { "Busbar Chamber", "busbar_chamber.svg" },
                { "Earthing", "earthing_station.svg" },
                { "Earth Busbar", "earth_busbar.svg" },
                { "Fire Alarm System", "facp.svg" }
            };

            if (iconMap.TryGetValue(name, out var iconFile))
            {
                return $"/icons/{iconFile}";
            }

            return "/icons/load.svg"; // Default icon
        }
        private List<Dictionary<string, string>> GetDefaultOutgoing(string name)
        {
            var outgoing = new List<Dictionary<string, string>>();

            if (name == "Busbar Chamber")
            {
                // Default 1m = 6 outputs
                string[] phases = { "R", "Y", "B" };
                for (int i = 0; i < 6; i++)
                {
                    var outProps = new Dictionary<string, string>();
                    outProps["Phase"] = phases[i % 3];
                    outProps["Section"] = "1"; // Default section
                    outgoing.Add(outProps);
                }
            }

            return outgoing;
        }
    }
}
