using Sayanho.Core.Logic;
using Sayanho.Core.Models;

namespace Sayanho.Backend.Services
{
    /// <summary>
    /// Thin backend facade delegating CPWD DSR 2025 estimate generation to Sayanho.Core.Logic.CpwdEstimateEngine.
    /// </summary>
    public class EstimateService
    {
        private readonly CpwdEstimateEngine _engine = new();

        public byte[] GenerateEstimate(List<CanvasSheet> sheets, CpwdEstimateOptions? options = null, List<CpwdRoomAllocationInput>? rooms = null)
        {
            return _engine.GenerateEstimate(new CpwdEstimateRequest
            {
                Sheets = sheets ?? new List<CanvasSheet>(),
                Options = options,
                Rooms = rooms
            });
        }

        public byte[] GenerateEstimate(CpwdEstimateRequest request)
        {
            return _engine.GenerateEstimate(request);
        }

        public CpwdEstimateSummary GenerateEstimateSummary(CpwdEstimateRequest request)
        {
            return _engine.GenerateEstimateSummary(request);
        }
    }
}
