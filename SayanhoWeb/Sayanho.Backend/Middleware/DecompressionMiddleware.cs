using System.IO.Compression;

namespace Sayanho.Backend.Middleware
{
    /// <summary>
    /// Middleware to automatically detect and decompress GZIP-encoded request bodies.
    /// This enables the frontend to send compressed payloads to reduce network transfer size.
    /// </summary>
    public class DecompressionMiddleware
    {
        private readonly RequestDelegate _next;
        private readonly ILogger<DecompressionMiddleware> _logger;

        public DecompressionMiddleware(RequestDelegate next, ILogger<DecompressionMiddleware> logger)
        {
            _next = next;
            _logger = logger;
        }

        private const long MaxDecompressedBytes = 50L * 1024 * 1024; // 50 MB decompression bomb guard

        public async Task InvokeAsync(HttpContext context)
        {
            // Check if the request body is GZIP compressed
            var contentEncoding = context.Request.Headers.ContentEncoding.ToString().ToLowerInvariant();
            
            if (contentEncoding.Contains("gzip"))
            {
                _logger.LogDebug("Decompressing GZIP request body for {Path}", context.Request.Path);
                
                var originalBody = context.Request.Body;
                await using var compressedStream = new MemoryStream();
                await originalBody.CopyToAsync(compressedStream);
                compressedStream.Position = 0;

                await using var decompressedStream = new MemoryStream();
                try
                {
                    using (var gzipStream = new GZipStream(compressedStream, CompressionMode.Decompress, leaveOpen: true))
                    {
                        var buffer = new byte[81920];
                        long totalRead = 0;
                        int bytesRead;
                        while ((bytesRead = await gzipStream.ReadAsync(buffer.AsMemory(0, buffer.Length))) > 0)
                        {
                            totalRead += bytesRead;
                            if (totalRead > MaxDecompressedBytes)
                            {
                                context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                                await context.Response.WriteAsync("Decompressed payload exceeds 50 MB limit.");
                                return;
                            }
                            await decompressedStream.WriteAsync(buffer.AsMemory(0, bytesRead));
                        }
                    }

                    decompressedStream.Position = 0;
                    _logger.LogDebug("Decompressed request: {Compressed}KB -> {Decompressed}KB",
                        compressedStream.Length / 1024,
                        decompressedStream.Length / 1024);

                    context.Request.Body = decompressedStream;
                    context.Request.ContentType = "application/json";
                    context.Request.ContentLength = decompressedStream.Length;
                    context.Request.Headers.Remove("Content-Encoding");

                    await _next(context);
                }
                catch (InvalidDataException ex)
                {
                    _logger.LogWarning(ex, "Invalid GZIP data received, treating buffered body as uncompressed");
                    compressedStream.Position = 0;
                    context.Request.Body = compressedStream;
                    context.Request.ContentLength = compressedStream.Length;
                    context.Request.Headers.Remove("Content-Encoding");
                    await _next(context);
                }
                finally
                {
                    context.Request.Body = originalBody;
                }
            }
            else
            {
                await _next(context);
            }
        }
    }

    /// <summary>
    /// Extension methods for adding decompression middleware
    /// </summary>
    public static class DecompressionMiddlewareExtensions
    {
        public static IApplicationBuilder UseDecompression(this IApplicationBuilder builder)
        {
            return builder.UseMiddleware<DecompressionMiddleware>();
        }
    }
}
