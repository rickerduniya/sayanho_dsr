using Microsoft.AspNetCore.Mvc;
using Sayanho.Backend.Services;
using Sayanho.Core.Models;

namespace Sayanho.Backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class EstimateController : ControllerBase
    {
        private readonly IWebHostEnvironment _env;

        public EstimateController(IWebHostEnvironment env)
        {
            _env = env;
        }

        [HttpPost("test")]
        public async Task<IActionResult> TestDeserialize()
        {
            if (!_env.IsDevelopment())
            {
                return NotFound();
            }
            try
            {
                using var reader = new StreamReader(Request.Body);
                var body = await reader.ReadToEndAsync();
                Console.WriteLine($"[INFO] Raw request body length: {body.Length}");

                var options = new System.Text.Json.JsonSerializerOptions
                {
                    PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase,
                    Converters = { new Sayanho.Backend.Converters.PointJsonConverter(), new Sayanho.Backend.Converters.SizeJsonConverter() }
                };

                var sheets = System.Text.Json.JsonSerializer.Deserialize<List<CanvasSheet>>(body, options);
                return Ok(new { success = true, sheetCount = sheets?.Count ?? 0 });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] Test deserialization failed: {ex}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost]
        public IActionResult GenerateEstimate(
            [FromBody] List<CanvasSheet> sheets,
            [FromQuery] double? costIndex = null,
            [FromQuery] double? contingency = null,
            [FromQuery] string? workName = null,
            [FromQuery] string? refMemo = null,
            [FromQuery] string? taxMode = null)
        {
            try
            {
                if (sheets == null || sheets.Count == 0)
                {
                    return BadRequest(new { message = "No sheets provided" });
                }

                CpwdEstimateOptions? opts = null;
                if (costIndex.HasValue || contingency.HasValue || !string.IsNullOrWhiteSpace(workName) ||
                    !string.IsNullOrWhiteSpace(refMemo) || !string.IsNullOrWhiteSpace(taxMode))
                {
                    opts = new CpwdEstimateOptions();
                    if (costIndex.HasValue && costIndex.Value > 0) opts.CostIndexFactor = costIndex.Value;
                    if (contingency.HasValue && contingency.Value >= 0) opts.ContingencyPercentage = contingency.Value;
                    if (!string.IsNullOrWhiteSpace(workName)) opts.NameOfWork = workName;
                    if (!string.IsNullOrWhiteSpace(refMemo)) opts.ReferenceMemo = refMemo;
                    if (!string.IsNullOrWhiteSpace(taxMode)) opts.TaxParityMode = taxMode;
                }

                var service = new EstimateService();
                var fileBytes = service.GenerateEstimate(sheets, opts);
                var fileName = $"Estimate_CPWD_DSR2025_{DateTime.Now:yyyy-MM-dd}.xlsx";

                return File(fileBytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] Estimate generation failed: {ex}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("cpwd")]
        public IActionResult GenerateCpwdEstimate([FromBody] CpwdEstimateRequest request)
        {
            try
            {
                if (request == null || request.Sheets == null || request.Sheets.Count == 0)
                {
                    return BadRequest(new { message = "No sheets provided" });
                }

                var service = new EstimateService();
                var fileBytes = service.GenerateEstimate(request);
                var fileName = $"Estimate_CPWD_DSR2025_{DateTime.Now:yyyy-MM-dd}.xlsx";

                return File(fileBytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] CPWD estimate generation failed: {ex}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("cpwd/summary")]
        public IActionResult GenerateCpwdEstimateSummary([FromBody] CpwdEstimateRequest request)
        {
            try
            {
                if (request == null || request.Sheets == null || request.Sheets.Count == 0)
                {
                    return BadRequest(new { message = "No sheets provided" });
                }

                var service = new EstimateService();
                var summary = service.GenerateEstimateSummary(request);
                return Ok(summary);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] CPWD estimate summary failed: {ex}");
                return BadRequest(new { message = ex.Message });
            }
        }
    }
}
