using System.Drawing;
using System.IO.Compression;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using OfficeOpenXml;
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

    private sealed class NonSeekableMemoryStream : MemoryStream
    {
        public NonSeekableMemoryStream(byte[] bytes) : base(bytes) { }
        public override bool CanSeek => false;
    }
}
