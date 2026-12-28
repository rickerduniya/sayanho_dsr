using System.Security.Claims;
using Sayanho.Backend.Services;

namespace Sayanho.Backend.Middleware;

/// <summary>
/// Authenticates incoming requests by verifying Firebase ID tokens sent in the
/// Authorization Bearer header. No local user database or session file is used.
/// </summary>
public sealed class SessionAuthenticationMiddleware
{
    private readonly RequestDelegate _next;

    public SessionAuthenticationMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context, FirebaseAuthService firebaseAuthService)
    {
        var authorization = context.Request.Headers.Authorization.ToString();
        if (authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            var token = authorization["Bearer ".Length..].Trim();
            var user = await firebaseAuthService.VerifyIdTokenAsync(token, context.RequestAborted);
            if (user is not null)
            {
                var identity = new ClaimsIdentity(new[]
                {
                    new Claim(ClaimTypes.NameIdentifier, user.Uid),
                    new Claim(ClaimTypes.Email, user.Email),
                    new Claim(ClaimTypes.Name, user.DisplayName),
                    new Claim("email_verified", user.EmailVerified ? "true" : "false")
                }, "FirebaseBearer");
                context.User = new ClaimsPrincipal(identity);
            }
        }

        await _next(context);
    }
}
