using System.Text;
using FirebaseAdmin;
using FirebaseAdmin.Auth;
using Google.Apis.Auth.OAuth2;

namespace Sayanho.Backend.Services;

public sealed class FirebaseAuthService
{
    private const int MaxTokenLength = 4096;
    private readonly FirebaseApp? _firebaseApp;
    private readonly ILogger<FirebaseAuthService> _logger;

    public FirebaseAuthService(IConfiguration configuration, ILogger<FirebaseAuthService> logger)
    {
        _logger = logger;
        _firebaseApp = InitializeFirebaseApp(configuration);
    }

    public bool IsConfigured => _firebaseApp is not null;

    public async Task<FirebaseAuthenticatedUser?> VerifyIdTokenAsync(string token, CancellationToken cancellationToken = default)
    {
        if (_firebaseApp is null || string.IsNullOrWhiteSpace(token) || token.Length > MaxTokenLength)
        {
            return null;
        }

        try
        {
            var decoded = await FirebaseAuth.GetAuth(_firebaseApp)
                .VerifyIdTokenAsync(token, cancellationToken);

            var email = GetClaimString(decoded.Claims, "email") ?? string.Empty;
            var displayName = GetClaimString(decoded.Claims, "name");
            if (string.IsNullOrWhiteSpace(displayName))
            {
                displayName = email.Contains('@') ? email.Split('@')[0] : "Engineer";
            }

            var emailVerified = decoded.Claims.TryGetValue("email_verified", out var verifiedValue)
                && verifiedValue is bool flag
                && flag;

            return new FirebaseAuthenticatedUser(decoded.Uid, email, displayName, emailVerified);
        }
        catch (FirebaseAuthException ex)
        {
            _logger.LogDebug("Rejected Firebase ID token: {ErrorCode}", ex.AuthErrorCode);
            return null;
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    private FirebaseApp? InitializeFirebaseApp(IConfiguration configuration)
    {
        const string appName = "sayanho-firebase-auth";
        var existing = FirebaseApp.GetInstance(appName);
        if (existing is not null)
        {
            return existing;
        }

        var rawCredentials = Environment.GetEnvironmentVariable("FIREBASE_CREDENTIALS_JSON")
            ?? configuration["Firebase:CredentialsJson"];
        var credentialsPath = Environment.GetEnvironmentVariable("GOOGLE_APPLICATION_CREDENTIALS");
        var projectId = Environment.GetEnvironmentVariable("FIREBASE_PROJECT_ID")
            ?? configuration["Firebase:ProjectId"];

        if (string.IsNullOrWhiteSpace(rawCredentials) && string.IsNullOrWhiteSpace(credentialsPath))
        {
            _logger.LogWarning(
                "Firebase Admin credentials are not configured. Set FIREBASE_CREDENTIALS_JSON (raw or base64 service account JSON) or GOOGLE_APPLICATION_CREDENTIALS. Protected endpoints will reject requests until configured.");
            return null;
        }

        try
        {
            GoogleCredential credential;
            if (!string.IsNullOrWhiteSpace(rawCredentials))
            {
                var json = DecodeCredentialsJson(rawCredentials);
                credential = CredentialFactory
                    .FromJson<ServiceAccountCredential>(json)
                    .ToGoogleCredential();
            }
            else
            {
                credential = CredentialFactory
                    .FromFile<ServiceAccountCredential>(credentialsPath!)
                    .ToGoogleCredential();
            }

            var options = new AppOptions
            {
                Credential = credential,
                ProjectId = string.IsNullOrWhiteSpace(projectId) ? null : projectId.Trim()
            };

            var app = FirebaseApp.Create(options, appName);
            _logger.LogInformation("Firebase Admin initialized for token verification.");
            return app;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to initialize Firebase Admin credentials. Protected endpoints will reject requests.");
            return null;
        }
    }

    private static string DecodeCredentialsJson(string value)
    {
        var trimmed = value.Trim();
        if (trimmed.StartsWith('{'))
        {
            return trimmed;
        }

        var decodedBytes = Convert.FromBase64String(trimmed);
        return Encoding.UTF8.GetString(decodedBytes);
    }

    private static string? GetClaimString(IReadOnlyDictionary<string, object> claims, string key) =>
        claims.TryGetValue(key, out var value) ? value?.ToString() : null;
}

public sealed record FirebaseAuthenticatedUser(
    string Uid,
    string Email,
    string DisplayName,
    bool EmailVerified);
