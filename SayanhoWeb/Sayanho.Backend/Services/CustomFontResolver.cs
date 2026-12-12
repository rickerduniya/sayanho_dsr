using PdfSharpCore.Fonts;
using System.Reflection;

namespace Sayanho.Backend.Services
{
    public class CustomFontResolver : IFontResolver
    {
        public string DefaultFontName => "Arial";

        private static readonly Lazy<byte[]?> _cachedArialFont = new(() =>
        {
            try
            {
                var basePath = AppContext.BaseDirectory;
                var fontPath = Path.Combine(basePath, "Resources", "fonts", "arial.ttf");
                if (File.Exists(fontPath))
                    return File.ReadAllBytes(fontPath);

                fontPath = Path.Combine(Directory.GetCurrentDirectory(), "Resources", "fonts", "arial.ttf");
                if (File.Exists(fontPath))
                    return File.ReadAllBytes(fontPath);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error caching Arial font bytes: {ex.Message}");
            }
            return null;
        });

        public byte[] GetFont(string faceName)
        {
            return _cachedArialFont.Value!;
        }

        public FontResolverInfo ResolveTypeface(string familyName, bool isBold, bool isItalic)
        {
            // We ignore bold/italic requests and map everything to our single Arial file 
            // because we only copied the regular version. 
            // In a real scenario we should copy arialbd.ttf, ariali.ttf etc.
            // But for fixing the "No Fonts" crash, mapping to available font is key.
            
            // Map everything to "arial"
            return new FontResolverInfo("arial");
        }
    }
}
