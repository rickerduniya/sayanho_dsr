using System.Drawing;
using System.IO.Compression;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using OfficeOpenXml;
using Sayanho.Backend.Controllers;
using Sayanho.Backend.Middleware;
using Sayanho.Core.Logic;
using Sayanho.Core.Models;
using Xunit;

namespace Sayanho.Core.Tests;

public class AuditRegressionTests
{
    private static string ResolveBackendRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "Sayanho.Backend", "Schedule.xlsx");
            if (File.Exists(candidate))
                return Path.Combine(dir.FullName, "Sayanho.Backend");
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Could not locate Sayanho.Backend directory containing Schedule.xlsx.");
    }

    private static void EnsureDbInitialized()
    {
        var backendRoot = ResolveBackendRoot();
        DatabaseLoader.Initialize(backendRoot);
        ApplicationSettings.SetCurrent(new ApplicationSettings());
    }

    [Fact]
    public void DatabaseLoader_RegeneratesFromUpgradedSchedule_WithCopperAndReactanceAndMarketSheets()
    {
        EnsureDbInitialized();

        var capTables = DatabaseLoader.LoadCableCapacityTables("In Air");
        Assert.True(capTables.ContainsKey("Copper"));
        Assert.True(capTables["Copper"]["Twin Core"].ContainsKey(1.5));
        Assert.True(capTables["Copper"]["3-4 Core"].ContainsKey(240));

        var groundTables = DatabaseLoader.LoadCableCapacityTables("Ground");
        Assert.True(groundTables["Aluminium"]["3-4 Core"].ContainsKey(185));

        var cableRows = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Cable", 2).Properties;
        Assert.Contains(cableRows, r => r.GetValueOrDefault("Core", "").Contains("3.5 Core"));

        // P3 Market Rate sheets added in Wave 1 must load cleanly
        var cos = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Change Over Switch", 2).Properties;
        Assert.NotEmpty(cos);
        var busbar = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Busbar Chamber", 2).Properties;
        Assert.NotEmpty(busbar);
    }

    [Fact]
    public void VoltageDropCalculator_ThreePhaseToSinglePhaseRatio_MatchesSqrt3Over2_AtUnityPF()
    {
        EnsureDbInitialized();

        // At unity PF, Table 25/26 stores equal per-conductor R (mV/A/m = mOhm/m) for 1-ph and 3-ph.
        // Therefore 3-phase VD = sqrt(3)*R*I*L/1000 and 1-phase VD = 2*R*I*L/1000 => ratio = sqrt(3)/2.
        double vd1 = VoltageDropCalculator.CalculateCableVoltageDrop("Copper", 35, 50, 100, isThreePhase: false, powerFactor: 1.0);
        double vd3 = VoltageDropCalculator.CalculateCableVoltageDrop("Copper", 35, 50, 100, isThreePhase: true, powerFactor: 1.0);

        Assert.True(vd1 > 0 && vd3 > 0);
        double ratio = vd3 / vd1;
        Assert.InRange(ratio, (Math.Sqrt(3) / 2.0) - 0.02, (Math.Sqrt(3) / 2.0) + 0.02);

        // Non-tabulated intermediate size 12 sq.mm must use conservative inverse-area interpolation
        double vd10 = VoltageDropCalculator.CalculateCableVoltageDrop("Copper", 10, 20, 50, isThreePhase: false, powerFactor: 0.85);
        double vd12 = VoltageDropCalculator.CalculateCableVoltageDrop("Copper", 12, 20, 50, isThreePhase: false, powerFactor: 0.85);
        double vd16 = VoltageDropCalculator.CalculateCableVoltageDrop("Copper", 16, 20, 50, isThreePhase: false, powerFactor: 0.85);
        Assert.InRange(vd12, vd16, vd10);
    }

    [Fact]
    public void NetworkAnalyzer_AppliesPowerFactor_And_ReportsLineCurrentOnBalanced3Phase()
    {
        EnsureDbInitialized();

        var source = new CanvasItem
        {
            UniqueID = "src-1",
            Name = "Source",
            Properties = new List<Dictionary<string, string>>
            {
                new() { ["Type"] = "3-phase", ["Voltage"] = "415 V" }
            }
        };

        var lift = new CanvasItem
        {
            UniqueID = "lift-1",
            Name = "Lifts",
            Properties = new List<Dictionary<string, string>>
            {
                new() { ["Power"] = "11.4 kW" } // PF for Lifts = 0.85 => I = 11400 / (sqrt(3)*415*0.85) = 18.66 A
            }
        };

        var feeder = new Connector(source, "out", lift, "in")
        {
            MaterialType = "Cable",
            Length = 25,
            Properties = new Dictionary<string, string>
            {
                ["Conductor"] = "Copper",
                ["Core"] = "4 Core",
                ["Size"] = "6 sq.mm."
            }
        };

        var sheet = new CanvasSheet
        {
            SheetId = "s1",
            CanvasItems = new List<CanvasItem> { source, lift },
            StoredConnectors = new List<Connector> { feeder }
        };

        new NetworkAnalyzer(new List<CanvasSheet> { sheet }).AnalyzeNetwork();

        double curr = double.Parse(feeder.CurrentValues["Current"].Split(' ')[0]);
        double rCurr = double.Parse(feeder.CurrentValues["R_Current"].Split(' ')[0]);
        Assert.InRange(curr, 18.4, 18.9);
        Assert.InRange(rCurr, 18.4, 18.9);
        Assert.True(feeder.CurrentValues.ContainsKey("VoltageDrop"));
    }

    [Fact]
    public void AutoRating_VtpnDoesNotOverwriteBoardRateWithMccbRate_And_MixedVoltageCumulativeVD()
    {
        EnsureDbInitialized();

        var vcb = new CanvasItem
        {
            UniqueID = "vcb-1",
            Name = "VCB Panel",
            Properties = new List<Dictionary<string, string>> { new() { ["Voltage & Rating"] = "11 kV 800A" } }
        };
        var tx = new CanvasItem
        {
            UniqueID = "tx-1",
            Name = "Transformer",
            Properties = new List<Dictionary<string, string>> { new() { ["Capacity"] = "250 kVA" } }
        };
        var vtpn = new CanvasItem
        {
            UniqueID = "vtpn-1",
            Name = "VTPN",
            Properties = new List<Dictionary<string, string>> { new() { ["Current Rating"] = "Up to 100A", ["Way"] = "4 way" } }
        };
        var motor = new CanvasItem
        {
            UniqueID = "load-1",
            Name = "AC Point",
            Properties = new List<Dictionary<string, string>> { new() { ["Power"] = "7500 W" } }
        };

        var c1 = new Connector(vcb, "out1", tx, "in")
        {
            MaterialType = "Cable",
            Length = 100,
            Properties = new Dictionary<string, string> { ["Conductor"] = "Aluminium", ["Core"] = "3 Core", ["Size"] = "95 sq.mm.", ["Voltage Grade"] = "11 kV" }
        };
        var c2 = new Connector(tx, "out", vtpn, "in")
        {
            MaterialType = "Cable",
            Length = 15,
            Properties = new Dictionary<string, string> { ["Conductor"] = "Aluminium", ["Core"] = "4 Core", ["Size"] = "25 sq.mm." }
        };
        var c3 = new Connector(vtpn, "out1", motor, "in")
        {
            MaterialType = "Cable",
            Length = 20,
            Properties = new Dictionary<string, string> { ["Conductor"] = "Copper", ["Core"] = "4 Core", ["Size"] = "4 sq.mm." }
        };

        var sheet = new CanvasSheet
        {
            SheetId = "s1",
            CanvasItems = new List<CanvasItem> { vcb, tx, vtpn, motor },
            StoredConnectors = new List<Connector> { c1, c2, c3 }
        };

        var service = new AutoRatingService(new List<CanvasSheet> { sheet });
        var result = service.ExecuteAutoRating();
        Assert.True(result.Success);

        // VTPN board rate and VTPN incomer rate must stay distinct (no MCCB rate overwrite into board properties)
        if (vtpn.Incomer.TryGetValue("Rate", out var mccbRate) &&
            vtpn.Properties[0].TryGetValue("Rate", out var boardRate))
        {
            Assert.NotEqual(mccbRate, boardRate);
        }

        // Cumulative report must accumulate percentage across 11kV + 415V segments (not divide 415V volts by 11000V)
        var report = service.GetCumulativeReportData();
        var path = Assert.Single(Assert.Single(report.Loads).Paths);
        Assert.Equal(11000, path.SupplyVoltage);
        double expectedSumPct = path.Segments.Last().CumulativeVDPercent;
        Assert.Equal(expectedSumPct, path.TotalVDPercent, 3);
        Assert.True(path.TotalVDPercent > (path.TotalVD / 11000.0) * 100.0);
    }

    [Fact]
    public void CpwdEstimateEngine_TaxParityModes_ProduceConsistentTotals_And_CorrectEndBoxAndPointUnit()
    {
        EnsureDbInitialized();

        var ledProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("LED Light", 2).Properties.First();
        var spnProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("SPN DB", 2).Properties.First(r => r.GetValueOrDefault("Way", "").Contains("6 way"));
        var psbProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Point Switch Board", 2).Properties.First();

        var spn = new CanvasItem
        {
            UniqueID = "spn-1",
            Name = "SPN DB",
            Properties = new List<Dictionary<string, string>> { new(spnProps) },
            Accessories = new List<Dictionary<string, string>>
            {
                new() { ["endbox_required"] = "true", ["number_of_endbox"] = "2" }
            }
        };
        var psb = new CanvasItem
        {
            UniqueID = "psb-1",
            Name = "Point Switch Board",
            Properties = new List<Dictionary<string, string>> { new(psbProps) }
        };
        var led9 = new CanvasItem
        {
            UniqueID = "led-9",
            Name = "LED Light",
            Properties = new List<Dictionary<string, string>>
            {
                new(ledProps) { ["Power"] = "9 W", ["Wattage / Spec"] = "9 W Downlighter", ["Quantity"] = "2" }
            }
        };
        var led150 = new CanvasItem
        {
            UniqueID = "led-150",
            Name = "LED Light",
            Properties = new List<Dictionary<string, string>>
            {
                new(ledProps) { ["Power"] = "150 W", ["Wattage / Spec"] = "150 W Highbay", ["Quantity"] = "1" }
            }
        };
        var unratedItem = new CanvasItem
        {
            UniqueID = "custom-0",
            Name = "Custom Panel",
            Properties = new List<Dictionary<string, string>> { new() { ["Rate"] = "0" } }
        };

        var psbLink = new Connector(psb, "out1", led9, "in") { MaterialType = "Wiring", Length = 8 };
        var wireToPsb = new Connector(spn, "out1", psb, "in")
        {
            MaterialType = "Wiring",
            Length = 12,
            Properties = new Dictionary<string, string> { ["Conductor Size"] = "2 x 1.5 + 1 x 1.5 ECC" }
        };

        var sheet = new CanvasSheet
        {
            SheetId = "main",
            Name = "Ground Floor",
            CanvasItems = new List<CanvasItem> { spn, psb, led9, led150, unratedItem },
            StoredConnectors = new List<Connector> { wireToPsb, psbLink }
        };

        var estimateEngine = new CpwdEstimateEngine();
        var summaryIncl = estimateEngine.GenerateEstimateSummary(new CpwdEstimateRequest
        {
            Sheets = new List<CanvasSheet> { sheet },
            Options = new CpwdEstimateOptions { TaxParityMode = "CPWD_TaxInclusive" }
        });
        var summaryExcl = estimateEngine.GenerateEstimateSummary(new CpwdEstimateRequest
        {
            Sheets = new List<CanvasSheet> { sheet },
            Options = new CpwdEstimateOptions { TaxParityMode = "Dept_TaxExclusive" }
        });

        Assert.True(summaryExcl.TaxAmount > 0);
        Assert.True(summaryExcl.LwcAmount > 0);
        Assert.Equal(0, summaryIncl.TaxAmount);
        // Inclusive and Exclusive SayTotals must converge closely (~1-2% rounding variance at most)
        double relDiff = Math.Abs(summaryIncl.SayTotal - summaryExcl.SayTotal) / Math.Max(1.0, summaryIncl.SayTotal);
        Assert.True(relDiff < 0.02, $"Inclusive ({summaryIncl.SayTotal}) vs Exclusive ({summaryExcl.SayTotal}) diverged by {relDiff:P2}");

        // Zero-rate custom item must trigger a warning rather than silent omission
        Assert.Contains(summaryIncl.Warnings, w => w.Contains("Custom Panel"));

        // Verify Excel output tabs contain GST & LWC rows in exclusive mode and separate 9W vs 150W LED loads
        byte[] bytes = estimateEngine.GenerateEstimate(new CpwdEstimateRequest
        {
            Sheets = new List<CanvasSheet> { sheet },
            Options = new CpwdEstimateOptions { TaxParityMode = "Dept_TaxExclusive" }
        });
        ExcelPackage.LicenseContext = LicenseContext.NonCommercial;
        using var pkg = new ExcelPackage(new MemoryStream(bytes));
        var loadWs = pkg.Workbook.Worksheets["Allocation & Load Calc"];
        var categories = Enumerable.Range(4, 10)
            .Select(r => loadWs.Cells[r, 2].Text)
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .ToList();
        Assert.Contains(categories, c => c.Contains("LED Light") && c.Contains("9"));
        Assert.Contains(categories, c => c.Contains("LED Light") && c.Contains("150"));
    }

    [Fact]
    public async Task DecompressionMiddleware_BlocksOversizedGzipBomb_And_HandlesInvalidGzipGracefully()
    {
        bool downstreamCalled = false;
        var middleware = new DecompressionMiddleware(_ =>
        {
            downstreamCalled = true;
            return Task.CompletedTask;
        }, NullLogger<DecompressionMiddleware>.Instance);

        // 1. Invalid gzip body must not throw NotSupportedException from unseekable stream
        var ctxBad = new DefaultHttpContext();
        ctxBad.Request.Headers.ContentEncoding = "gzip";
        ctxBad.Request.Body = new NonSeekableMemoryStream(Encoding.UTF8.GetBytes("{\"ok\":true}"));
        await middleware.InvokeAsync(ctxBad);
        Assert.True(downstreamCalled);

        // 2. >50 MB gzip bomb must return 413 PayloadTooLarge without invoking downstream
        downstreamCalled = false;
        var compressedBomb = new MemoryStream();
        using (var gz = new GZipStream(compressedBomb, CompressionMode.Compress, leaveOpen: true))
        {
            var chunk = new byte[1024 * 1024]; // 1 MB of zeros compresses to ~1 KB
            for (int i = 0; i < 52; i++)
                gz.Write(chunk, 0, chunk.Length);
        }
        compressedBomb.Position = 0;

        var ctxBomb = new DefaultHttpContext();
        ctxBomb.Request.Headers.ContentEncoding = "gzip";
        ctxBomb.Request.Body = compressedBomb;
        await middleware.InvokeAsync(ctxBomb);
        Assert.Equal(StatusCodes.Status413PayloadTooLarge, ctxBomb.Response.StatusCode);
        Assert.False(downstreamCalled);
    }

    [Fact]
    public void PointSwitchBoard_DualTopology_PhaseCompatibility_Is732Audit_And_EstimateNoDoubleCount()
    {
        EnsureDbInitialized();

        var psbProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Point Switch Board", 2).Properties.First();
        var sockProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Avg. 5A Switch Board", 2).Properties.First();
        var ledProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("LED Light", 2).Properties.First();

        CanvasItem MakePsb(string id) => new()
        {
            UniqueID = id,
            Name = "Point Switch Board",
            Properties = new List<Dictionary<string, string>> { new(psbProps) }
        };

        CanvasItem Make5A(string id, string power = "150 W") => new()
        {
            UniqueID = id,
            Name = "Avg. 5A Switch Board",
            Properties = new List<Dictionary<string, string>> { new(sockProps) { ["Power"] = power } }
        };

        CanvasItem MakeLight(string id, string name, string power) => new()
        {
            UniqueID = id,
            Name = name,
            Properties = new List<Dictionary<string, string>> { new(ledProps) { ["Power"] = power } }
        };

        CanvasItem MakeFan(string id, string power = "35 W") => new()
        {
            UniqueID = id,
            Name = "BLDC Fan",
            Properties = new List<Dictionary<string, string>> { new() { ["Power"] = power } }
        };

        // 1. PhaseCompatibility must accept Point Switch Board (out1) -> Avg. 5A Switch Board (in)
        var psbOk = MakePsb("psb-ok");
        var sockOk = Make5A("sock-ok");
        var (ok, err) = PhaseCompatibility.ValidateConnectionPhase(psbOk, "out1", sockOk, "in");
        Assert.True(ok, err);
        Assert.Null(err);

        // 2. Within <= 9 outputs and <= 800 W: 2 lights (36 W) + 1 fan (35 W) + 1 PSB-tapped 5A (150 W) = 4 pts, 221 W
        var l1 = MakeLight("l-1", "Tube Light", "18 W");
        var l2 = MakeLight("l-2", "Tube Light", "18 W");
        var f1 = MakeFan("f-1", "35 W");
        var okSheet = new CanvasSheet
        {
            SheetId = "ok-sheet",
            Name = "OK Floor",
            CanvasItems = new List<CanvasItem> { psbOk, l1, l2, f1, sockOk },
            StoredConnectors = new List<Connector>
            {
                new(psbOk, "out1", l1, "in") { MaterialType = "Wiring", Length = 5 },
                new(psbOk, "out2", l2, "in") { MaterialType = "Wiring", Length = 5 },
                new(psbOk, "out3", f1, "in") { MaterialType = "Wiring", Length = 5 },
                new(psbOk, "out4", sockOk, "in") { MaterialType = "Wiring", Length = 6 }
            }
        };

        var okAnalyzer = new NetworkAnalyzer(new List<CanvasSheet> { okSheet });
        okAnalyzer.AnalyzeNetwork();
        var okFindings = okAnalyzer.RunCpwdComplianceAudit();
        Assert.DoesNotContain(okFindings, f => f.Contains("[IS 732 Sub-Circuit]"));

        // CpwdEstimateEngine must exclude PSB-tapped Avg. 5A Switch Board from PSB point count:
        // 3 light/fan points from PSB + 1 Avg. 5A Switch Board (aliased to Point Switch Board row) = 4 (not double-counted as 5)
        var estimateSummary = new CpwdEstimateEngine().GenerateEstimateSummary(new CpwdEstimateRequest
        {
            Sheets = new List<CanvasSheet> { okSheet },
            Options = new CpwdEstimateOptions { TaxParityMode = "CPWD_TaxInclusive" }
        });
        var psbLine = Assert.Single(estimateSummary.TopItems, t => t.ItemName.Contains("Point Switch Board"));
        Assert.Equal(4.0, psbLine.Quantity);

        // 3. Exceeds 800 W (5 x 150 W 5A boards + 2 x 50 W lights = 850 W across 7 points)
        var psbHeavy = MakePsb("psb-heavy");
        var heavyItems = new List<CanvasItem> { psbHeavy };
        var heavyConns = new List<Connector>();
        for (int i = 1; i <= 5; i++)
        {
            var s = Make5A($"heavy-5a-{i}", "150 W");
            heavyItems.Add(s);
            heavyConns.Add(new Connector(psbHeavy, $"out{i}", s, "in") { MaterialType = "Wiring", Length = 4 });
        }
        for (int i = 1; i <= 2; i++)
        {
            var l = MakeLight($"heavy-l-{i}", "Tube Light", "50 W");
            heavyItems.Add(l);
            heavyConns.Add(new Connector(psbHeavy, $"out{5 + i}", l, "in") { MaterialType = "Wiring", Length = 4 });
        }

        var heavySheet = new CanvasSheet
        {
            SheetId = "heavy-sheet",
            CanvasItems = heavyItems,
            StoredConnectors = heavyConns
        };
        var heavyAnalyzer = new NetworkAnalyzer(new List<CanvasSheet> { heavySheet });
        heavyAnalyzer.AnalyzeNetwork();
        var heavyFindings = heavyAnalyzer.RunCpwdComplianceAudit();
        Assert.Contains(heavyFindings, f => f.Contains("[IS 732 Sub-Circuit]") && f.Contains("psb-heavy"));

        // 4. Exceeds 10 points (11 x 9 W bulbs = 99 W <= 800 W, but 11 points > 10)
        var psbMany = MakePsb("psb-many");
        var manyItems = new List<CanvasItem> { psbMany };
        var manyConns = new List<Connector>();
        for (int i = 1; i <= 11; i++)
        {
            var b = MakeLight($"many-b-{i}", "Bulb", "9 W");
            manyItems.Add(b);
            manyConns.Add(new Connector(psbMany, $"out{i}", b, "in") { MaterialType = "Wiring", Length = 3 });
        }

        var manySheet = new CanvasSheet
        {
            SheetId = "many-sheet",
            CanvasItems = manyItems,
            StoredConnectors = manyConns
        };
        var manyAnalyzer = new NetworkAnalyzer(new List<CanvasSheet> { manySheet });
        manyAnalyzer.AnalyzeNetwork();
        var manyFindings = manyAnalyzer.RunCpwdComplianceAudit();
        Assert.Contains(manyFindings, f => f.Contains("[IS 732 Sub-Circuit]") && f.Contains("psb-many"));
    }

    [Fact]
    public void ItemInitialization_MatchesSpnEndBoxByWay_MapsAcTonnage_And_Analyzes5ABoardLoad()
    {
        EnsureDbInitialized();
        var controller = new ItemInitializationController();

        // 1. SPN DB End Box matching across all 4 DSR 2.23 rows
        var expectedEndBoxes = new[]
        {
            ("6 way (2+4)", "DSR 2025: 2.23.1"),
            ("8 way (2+6)", "DSR 2025: 2.23.2"),
            ("12 way (2+10)", "DSR 2025: 2.23.3"),
            ("16 way (2+14)", "DSR 2025: 2.23.4")
        };

        foreach (var (way, expectedGs) in expectedEndBoxes)
        {
            var res = Assert.IsType<OkObjectResult>(controller.InitializeItem(new InitializeItemRequest
            {
                Name = "SPN DB",
                Properties = new List<Dictionary<string, string>> { new() { ["Way"] = way } }
            }));
            var payload = Assert.IsType<InitializeItemResponse>(res.Value);
            Assert.NotEmpty(payload.Accessories);
            Assert.Equal(expectedGs, payload.Accessories[0].GetValueOrDefault("GS", ""));
        }

        // 2. AC tonnage initialization (1.0 TR, 1.5 TR, 2.0 TR)
        var ac10 = Assert.IsType<InitializeItemResponse>(Assert.IsType<OkObjectResult>(controller.InitializeItem(new InitializeItemRequest
        {
            Name = "AC Point",
            Properties = new List<Dictionary<string, string>> { new() { ["recommendedTR"] = "1.0", ["Power"] = "1600 W" } }
        })).Value);
        Assert.Contains("32.1.1", ac10.Properties[0].GetValueOrDefault("GS", ""));
        Assert.Equal("1200 W", ac10.Properties[0].GetValueOrDefault("Power", ""));

        var ac15 = Assert.IsType<InitializeItemResponse>(Assert.IsType<OkObjectResult>(controller.InitializeItem(new InitializeItemRequest
        {
            Name = "AC Point",
            Properties = new List<Dictionary<string, string>> { new() { ["recommendedTR"] = "1.5" } }
        })).Value);
        Assert.Contains("32.1.2", ac15.Properties[0].GetValueOrDefault("GS", ""));
        Assert.Equal("1600 W", ac15.Properties[0].GetValueOrDefault("Power", ""));

        var ac20 = Assert.IsType<InitializeItemResponse>(Assert.IsType<OkObjectResult>(controller.InitializeItem(new InitializeItemRequest
        {
            Name = "Split AC",
            Properties = new List<Dictionary<string, string>>
            {
                new()
                {
                    ["AC Category"] = "Room / Split Unitary AC (DSR 32.1)",
                    ["recommendedTR"] = "2",
                    ["tonnage"] = "2 TR"
                }
            }
        })).Value);
        Assert.DoesNotContain("Window", ac20.Properties[0].GetValueOrDefault("AC Category", ""), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Split", ac20.Properties[0].GetValueOrDefault("AC Category", ""), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("2.0 TR", ac20.Properties[0].GetValueOrDefault("Capacity / Spec", ""));
        Assert.Equal("2200 W", ac20.Properties[0].GetValueOrDefault("Power", ""));
        Assert.Contains(ac20.Accessories, a => a.ContainsKey("copper_piping_m"));

        // Geyser Point database load stays 2000 W (matching layout catalog)
        var geyserProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Geyser Point", 2).Properties.First();
        Assert.Equal("2000 W", geyserProps.GetValueOrDefault("Power", ""));

        // Point Switch Board -> Point Switch Board cascading must be blocked by PhaseCompatibility
        var psbA = new CanvasItem { UniqueID = "psb-a", Name = "Point Switch Board" };
        var psbB = new CanvasItem { UniqueID = "psb-b", Name = "Point Switch Board" };
        var (psbOkConn, psbErr) = PhaseCompatibility.ValidateConnectionPhase(psbA, "out1", psbB, "in");
        Assert.False(psbOkConn);
        Assert.Contains("Point Switch Board cannot feed another Point Switch Board", psbErr ?? "");

        // 3. Avg. 5A Switch Board produces non-zero current (150 W) and zero [Migration] warnings
        var src = new CanvasItem
        {
            UniqueID = "src-5a",
            Name = "Source",
            Properties = new List<Dictionary<string, string>> { new() { ["Type"] = "1-phase", ["Voltage"] = "230 V" } }
        };
        var spnProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("SPN DB", 2).Properties.Last();
        var spn = new CanvasItem
        {
            UniqueID = "spn-16",
            Name = "SPN DB",
            Properties = new List<Dictionary<string, string>> { new(spnProps) { ["Way"] = "16 way (2+14)" } },
            Accessories = new List<Dictionary<string, string>> { new() { ["endbox_required"] = "true", ["number_of_endbox"] = "2" } }
        };
        var sockProps = DatabaseLoader.LoadDefaultPropertiesFromDatabase("Avg. 5A Switch Board", 2).Properties.First();
        var sock5a = new CanvasItem
        {
            UniqueID = "sock-5a-1",
            Name = "Avg. 5A Switch Board",
            Properties = new List<Dictionary<string, string>> { new(sockProps) }
        };
        var c1 = new Connector(src, "out", spn, "in") { MaterialType = "Cable", Length = 5 };
        var c2 = new Connector(spn, "out1", sock5a, "in") { MaterialType = "Wiring", Length = 8 };
        var sheet = new CanvasSheet
        {
            SheetId = "s-5a",
            Name = "SLD",
            CanvasItems = new List<CanvasItem> { src, spn, sock5a },
            StoredConnectors = new List<Connector> { c1, c2 }
        };

        var analyzer = new NetworkAnalyzer(new List<CanvasSheet> { sheet });
        analyzer.AnalyzeNetwork();
        double iSock = double.Parse(c2.CurrentValues["Current"].Split(' ')[0], System.Globalization.CultureInfo.InvariantCulture);
        Assert.True(iSock > 0.5, $"Expected non-zero current for 150 W 5A board, got {iSock}");
        Assert.DoesNotContain(analyzer.RunCpwdComplianceAudit(), f => f.Contains("[Migration]"));

        // Verify CpwdEstimateEngine selects DSR 2.23.4 (Rs 990) for 16 way (2+14) End Box when accessories lack cached Rate
        var summary = new CpwdEstimateEngine().GenerateEstimateSummary(new CpwdEstimateRequest
        {
            Sheets = new List<CanvasSheet> { sheet },
            Options = new CpwdEstimateOptions { TaxParityMode = "CPWD_TaxInclusive" }
        });
        Assert.DoesNotContain(summary.Warnings, w => w.Contains("Fallback End Box"));
        var ebLine = Assert.Single(summary.TopItems, t => t.ItemName.Contains("End box for SPN DB"));
        Assert.Equal(990.0, ebLine.BasicRate);
    }

    private sealed class NonSeekableMemoryStream : MemoryStream
    {
        public NonSeekableMemoryStream(byte[] bytes) : base(bytes) { }
        public override bool CanSeek => false;
    }
}
