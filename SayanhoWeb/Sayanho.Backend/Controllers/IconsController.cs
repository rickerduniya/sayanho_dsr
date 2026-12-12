using Microsoft.AspNetCore.Mvc;
using System.IO;

namespace Sayanho.Backend.Controllers
{
    [Route("api/icons")]
    [ApiController]
    public class IconsController : ControllerBase
    {
        private readonly IWebHostEnvironment _env;

        public IconsController(IWebHostEnvironment env)
        {
            _env = env;
        }

        [HttpGet("{*fileName}")]
        public IActionResult GetIcon(string fileName)
        {
            if (string.IsNullOrWhiteSpace(fileName) || fileName.Contains("..") || Path.IsPathRooted(fileName))
            {
                return BadRequest("Invalid filename.");
            }

            // Normalize relative separators without double-URL-decoding
            string sanitized = fileName.Replace('\\', '/').TrimStart('/');

            // Try wwwroot/icons first (standard production path)
            var wwwrootIconsPath = Path.GetFullPath(Path.Combine(_env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot"), "icons"));
            var wwwrootPrefix = wwwrootIconsPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var wwwrootFilePath = Path.GetFullPath(Path.Combine(wwwrootIconsPath, sanitized));

            // Security check enforcing directory boundary
            if (wwwrootFilePath.StartsWith(wwwrootPrefix, StringComparison.OrdinalIgnoreCase))
            {
                if (System.IO.File.Exists(wwwrootFilePath))
                {
                    var contentType = GetContentType(wwwrootFilePath);
                    var fileBytes = System.IO.File.ReadAllBytes(wwwrootFilePath);
                    return File(fileBytes, contentType);
                }
            }

            // Fallback to external icons directory (for local development compatibility)
            var externalIconsPath = Path.GetFullPath(Path.Combine(_env.ContentRootPath, "../../Sayanho - C# version/icons"));
            var externalPrefix = externalIconsPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var externalFilePath = Path.GetFullPath(Path.Combine(externalIconsPath, sanitized));

            // Security check enforcing directory boundary
            if (!externalFilePath.StartsWith(externalPrefix, StringComparison.OrdinalIgnoreCase))
            {
                return BadRequest("Invalid file path.");
            }

            if (!System.IO.File.Exists(externalFilePath))
            {
                return NotFound($"Icon not found: {fileName}");
            }

            var contentTypeExternal = GetContentType(externalFilePath);
            var fileBytesExternal = System.IO.File.ReadAllBytes(externalFilePath);

            return File(fileBytesExternal, contentTypeExternal);
        }

        private string GetContentType(string path)
        {
            var ext = Path.GetExtension(path).ToLowerInvariant();
            return ext switch
            {
                ".svg" => "image/svg+xml",
                ".png" => "image/png",
                ".jpg" => "image/jpeg",
                ".jpeg" => "image/jpeg",
                _ => "application/octet-stream"
            };
        }
    }
}
