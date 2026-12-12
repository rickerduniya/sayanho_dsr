using Sayanho.Core.Logic;
using Microsoft.AspNetCore.StaticFiles;
using Sayanho.Backend.Converters;
using Sayanho.Backend.Filters;
using Sayanho.Backend.Middleware;
using Sayanho.Backend.Services;
using PdfSharpCore.Fonts;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using System.Threading.RateLimiting;

// Configure PDFSharp Font Resolver
GlobalFontSettings.FontResolver = new CustomFontResolver();

var builder = WebApplication.CreateBuilder(args);

// Configure Kestrel to bind to all interfaces and use PORT from environment (for Render/Docker)
var port = Environment.GetEnvironmentVariable("PORT") ?? "5000";
builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// Large project files are compressed by the client. Keep a bounded fallback size.
builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = 25 * 1024 * 1024; // 25MB
});

// Initialize DatabaseLoader
Sayanho.Core.Logic.DatabaseLoader.Initialize(builder.Environment.ContentRootPath);

// Add services to the container.
builder.Services.AddControllers(options =>
{
    // Add custom filter to log model binding errors
    options.Filters.Add<ModelBindingExceptionFilter>();
}).AddJsonOptions(options =>
{
    // Use camelCase to better interop with the frontend TypeScript models
    options.JsonSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    
    // Handle circular references (e.g., Connector.SourceItem -> CanvasItem -> Connector)
    options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
    
    // Increase max depth to handle deep object graphs
    options.JsonSerializerOptions.MaxDepth = 128;
    
    // Add custom converters
    options.JsonSerializerOptions.Converters.Add(new ConnectorJsonConverter()); // Extract item IDs during deserialization
    options.JsonSerializerOptions.Converters.Add(new PointJsonConverter());
    options.JsonSerializerOptions.Converters.Add(new SizeJsonConverter());
});
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSingleton<AuthenticationService>();
// Server-to-server relay for LLM providers browsers cannot call directly
// (Z.ai: no CORS preflight answer on POST /chat/completions). Bound timeout + disable auto-redirects for SSRF safety.
builder.Services.AddHttpClient("zai-proxy", client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
})
.ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
{
    AllowAutoRedirect = false
});
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        }));
    options.AddPolicy("ai-proxy", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 30,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        }));
});

// Add CORS - read allowed origins from appsettings plus the ALLOWED_ORIGINS
// environment variable (comma- or semicolon-separated).
var allowedOrigins = builder.Configuration.GetSection("AllowedOrigins").Get<string[]>() ?? new string[0];
var extraOrigins = (Environment.GetEnvironmentVariable("ALLOWED_ORIGINS") ?? string.Empty)
    .Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
allowedOrigins = allowedOrigins.Concat(extraOrigins).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

builder.Services.AddCors(options =>
{
    options.AddPolicy("ConfiguredCors", policy =>
    {
        if (allowedOrigins.Length > 0)
        {
            policy.WithOrigins(allowedOrigins)
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
        else if (builder.Environment.IsDevelopment())
        {
            policy.SetIsOriginAllowed(origin =>
                    Uri.TryCreate(origin, UriKind.Absolute, out var uri) && uri.IsLoopback)
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
    });
});

var app = builder.Build();

app.UseForwardedHeaders();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseRouting();
app.UseCors("ConfiguredCors");
app.UseRateLimiter();
app.UseMiddleware<SessionAuthenticationMiddleware>();

// Add decompression middleware to handle GZIP-compressed request bodies from frontend
// This must be BEFORE any middleware that reads the request body
app.UseDecompression();



// Enable static files (for serving SVG icons)
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        ctx.Context.Response.Headers.Append("Access-Control-Allow-Origin", "*");
    }
});

// Check if wwwroot/icons exists (Standard Production Path)
var wwwrootIconsPath = Path.Combine(builder.Environment.WebRootPath ?? Path.Combine(builder.Environment.ContentRootPath, "wwwroot"), "icons");
if (Directory.Exists(wwwrootIconsPath))
{
    Console.WriteLine($"Serving icons from standard path: {wwwrootIconsPath}");
}
else
{
    Console.WriteLine($"Warning: Standard icons directory not found at {wwwrootIconsPath}");
}

// Serve icons from the external directory (Local Development Fallback)
var externalIconsPath = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, "../../Sayanho - C# version/icons"));
if (Directory.Exists(externalIconsPath))
{
    Console.WriteLine($"Serving icons from external path: {externalIconsPath}");
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(externalIconsPath),
        RequestPath = "/icons",
        OnPrepareResponse = ctx =>
        {
            ctx.Context.Response.Headers.Append("Access-Control-Allow-Origin", "*");
        }
    });
}

app.UseAuthorization();

// Health check endpoints.
// "/" is used by Render's platform health probe.
// "/api/health" and "/health" are used by the frontend wake-up / keep-alive service.
// These must stay cheap: no database access, no allocation-heavy work, so they can be
// polled every few minutes without adding load.
var startedAtUtc = DateTime.UtcNow;

IResult BuildHealthPayload() => Results.Ok(new
{
    status = "healthy",
    service = "Sayanho Backend API",
    serverTimeUtc = DateTime.UtcNow,
    uptimeSeconds = (long)(DateTime.UtcNow - startedAtUtc).TotalSeconds
});

app.MapGet("/", BuildHealthPayload);
app.MapGet("/health", BuildHealthPayload);
app.MapGet("/api/health", BuildHealthPayload);

// Some hosts and proxies send HEAD for uptime probes. Answer them without a body.
app.MapMethods("/api/health", new[] { "HEAD" }, () => Results.Ok());

app.MapControllers();

app.Run();
