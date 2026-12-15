using Microsoft.AspNetCore.Http;
using System.Text.RegularExpressions;

namespace FieldZenPro.Infrastructure.Services
{
    /// <summary>Central upload rules: allowed file types, size limit and safe file names.</summary>
    public static class UploadValidator
    {
        public const long MaxBytes = 50L * 1024 * 1024; // 50 MB

        private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic",
            ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt", ".ppt", ".pptx",
            ".dwg", ".dxf", ".zip"
        };

        /// <summary>Throws ArgumentException (shown to the user as a 400) when the file is not acceptable.</summary>
        public static void Validate(IFormFile? file)
        {
            if (file == null || file.Length == 0)
                throw new ArgumentException("The uploaded file is empty.");

            if (file.Length > MaxBytes)
                throw new ArgumentException($"The file is too large. The maximum size is {MaxBytes / (1024 * 1024)} MB.");

            var ext = Path.GetExtension(file.FileName ?? string.Empty);
            if (string.IsNullOrEmpty(ext) || !AllowedExtensions.Contains(ext))
                throw new ArgumentException($"Files of type '{ext}' are not allowed. Allowed: {string.Join(", ", AllowedExtensions.OrderBy(e => e))}.");
        }

        /// <summary>Removes path parts and unsafe characters from a client-supplied file name.</summary>
        public static string SafeFileName(string? name)
        {
            var justName = Path.GetFileName(name ?? "file");
            var cleaned = Regex.Replace(justName, @"[^\w\-. ]", "_");
            cleaned = cleaned.Trim().TrimStart('.');
            if (cleaned.Length == 0) cleaned = "file";
            return cleaned.Length > 120 ? cleaned[^120..] : cleaned;
        }
    }
}
