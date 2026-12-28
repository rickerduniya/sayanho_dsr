using Microsoft.AspNetCore.Mvc;
using Sayanho.Backend.Security;

namespace Sayanho.Backend.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController : ControllerBase
{
    [HttpPost("register")]
    public IActionResult Register() =>
        StatusCode(StatusCodes.Status410Gone, new
        {
            message = "Registration is handled by Firebase Authentication on the client."
        });

    [HttpPost("login")]
    public IActionResult Login() =>
        StatusCode(StatusCodes.Status410Gone, new
        {
            message = "Sign-in is handled by Firebase Authentication on the client."
        });

    [HttpGet("me")]
    public IActionResult Me()
    {
        var userId = User.GetUserId();
        if (userId is null)
        {
            return Unauthorized();
        }

        return Ok(new
        {
            id = userId,
            email = User.FindFirst(System.Security.Claims.ClaimTypes.Email)?.Value,
            displayName = User.Identity?.Name,
            emailVerified = string.Equals(
                User.FindFirst("email_verified")?.Value,
                "true",
                StringComparison.OrdinalIgnoreCase)
        });
    }

    [HttpPost("logout")]
    public IActionResult Logout() => NoContent();
}
