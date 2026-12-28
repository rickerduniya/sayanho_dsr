using Microsoft.AspNetCore.Mvc;

namespace Sayanho.Backend.Controllers
{
    /// <summary>
    /// Legacy server-disk diagram endpoints are retired so stateless deployments
    /// (e.g. Render free tier) never write user drawings to ephemeral container disk.
    /// Cloud project persistence now lives in Cloud Firestore (slot_1..slot_5).
    /// </summary>
    [ApiController]
    [Route("api/[controller]")]
    public class DiagramController : ControllerBase
    {
        private static readonly object GonePayload = new
        {
            message = "Cloud project storage has moved to Cloud Firestore. Refresh the app to use the latest client."
        };

        [HttpGet]
        public IActionResult GetAllDiagrams() => StatusCode(StatusCodes.Status410Gone, GonePayload);

        [HttpGet("{id}")]
        public IActionResult GetDiagram(string id) => StatusCode(StatusCodes.Status410Gone, GonePayload);

        [HttpPost]
        public IActionResult SaveDiagram() => StatusCode(StatusCodes.Status410Gone, GonePayload);

        [HttpDelete("{id}")]
        public IActionResult DeleteDiagram(string id) => StatusCode(StatusCodes.Status410Gone, GonePayload);
    }
}
