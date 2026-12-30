using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json;

namespace FieldZenPro.Infrastructure.Services
{
    public class FikeProductImportService : IFikeProductImportService
    {
        private readonly ApplicationDbContext _context;

        public FikeProductImportService(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<string> ImportExcelAsync(IFormFile file, string brandName, int tenantId)
        {
            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            return await ImportExcelFromBytesAsync(ms.ToArray(), brandName, tenantId);
        }

        public async Task<string> ImportExcelFromBytesAsync(byte[] fileBytes, string brandName, int tenantId)
        {
            if (fileBytes.Length >= 4 && fileBytes[0] == 0xD0 && fileBytes[1] == 0xCF && fileBytes[2] == 0x11 && fileBytes[3] == 0xE0)
            {
                throw new InvalidOperationException("Password-encrypted Excel file detected. Please save the workbook without password protection as standard .xlsx before importing.");
            }

            int updatedCount = 0, insertedCount = 0;

            using var memoryStream = new MemoryStream(fileBytes);
            using var workbook = new XLWorkbook(memoryStream);

            foreach (var worksheet in workbook.Worksheets)
            {
                int endRow = worksheet.LastRowUsed()?.RowNumber() ?? 0;
                int endCol = worksheet.LastColumnUsed()?.ColumnNumber() ?? 0;
                if (endRow == 0 || endCol == 0) continue;

                int headerRow = FindHeaderRow(worksheet, endRow, endCol);
                if (headerRow == -1) continue;

                var map = MapColumns(worksheet, headerRow, endCol);
                if (!HasRequiredColumns(map)) continue;

                var category = await GetOrCreateCategoryAsync(worksheet.Name.Trim(), tenantId);

                var existingProducts = await _context.Products
                    .IgnoreQueryFilters()
                    .Where(p => p.TenantId == tenantId && p.Brand == brandName)
                    .ToListAsync();
                var productMap = existingProducts
                    .GroupBy(p => p.ItemCode ?? p.Name)
                    .ToDictionary(g => g.Key, g => g.FirstOrDefault());

                int batchSize = 500;
                int currentBatch = 0;

                for (int row = headerRow + 1; row <= endRow; row++)
                {
                    string? desc = GetBestMatch(worksheet, row, map, "Description", "Desc", "Product Name", "Name");
                    if (string.IsNullOrEmpty(desc)) continue;

                    string? itemCode = GetBestMatch(worksheet, row, map, "Item Code", "Part Number", "Part No", "Item");

                    decimal price = GetDecimalValue(worksheet, row, map, "USD", "Price", "Unit Price", "List Price");
                    decimal priceAED = GetDecimalValue(worksheet, row, map, "AED");

                    string uniqueKey = !string.IsNullOrEmpty(itemCode) ? itemCode : desc;

                    var specs = new Dictionary<string, string>();
                    foreach (var col in map)
                    {
                        if (!IsCoreColumn(col.Key))
                        {
                            string val = worksheet.Cell(row, col.Value).GetFormattedString().Trim();
                            if (!string.IsNullOrEmpty(val) && val != "0" && val != "NA")
                            {
                                specs[col.Key] = val;
                            }
                        }
                    }

                    productMap.TryGetValue(uniqueKey, out var existing);

                    if (existing != null)
                    {
                        existing.Name = desc;
                        existing.Price = price;
                        existing.PriceAED = priceAED;
                        if (specs.Count > 0) existing.TechnicalSpecs = JsonConvert.SerializeObject(specs);
                        existing.Brand = brandName;
                        existing.Type = FieldZenPro.Domain.Enums.ProductType.Imported;
                        updatedCount++;
                        currentBatch++;
                    }
                    else
                    {
                        var newProduct = new Product
                        {
                            Name = desc,
                            Description = desc,
                            ItemCode = uniqueKey,
                            Price = price,
                            PriceAED = priceAED,
                            Brand = brandName,
                            Type = FieldZenPro.Domain.Enums.ProductType.Imported,
                            CategoryId = category.Id,
                            TenantId = tenantId,
                            TechnicalSpecs = JsonConvert.SerializeObject(specs)
                        };
                        _context.Products.Add(newProduct);
                        productMap[uniqueKey] = newProduct;
                        insertedCount++;
                        currentBatch++;
                    }

                    if (currentBatch >= batchSize)
                    {
                        await _context.SaveChangesAsync();
                        currentBatch = 0;
                    }
                }
            }

            await _context.SaveChangesAsync();
            return $"FIKE Imported: {insertedCount} New, {updatedCount} Updated.";
        }

        private static int FindHeaderRow(IXLWorksheet ws, int endRow, int endCol)
        {
            int maxScan = Math.Min(15, endRow);
            for (int r = 1; r <= maxScan; r++)
            {
                for (int c = 1; c <= endCol; c++)
                {
                    var text = ws.Cell(r, c).GetFormattedString();
                    if (text.Contains("description", StringComparison.OrdinalIgnoreCase) ||
                        text.Contains("part no", StringComparison.OrdinalIgnoreCase) ||
                        text.Contains("item code", StringComparison.OrdinalIgnoreCase))
                        return r;
                }
            }
            return -1;
        }

        private static bool HasRequiredColumns(Dictionary<string, int> map)
        {
            var keys = map.Keys.Select(k => k.ToLowerInvariant()).ToList();
            bool hasDesc = keys.Any(k => k.Contains("description") || k.Contains("desc") || k.Contains("name"));
            bool hasCode = keys.Any(k => k.Contains("item code") || k.Contains("part number") || k.Contains("part no") || k.Contains("item"));
            return hasDesc || hasCode;
        }

        private static Dictionary<string, int> MapColumns(IXLWorksheet ws, int r, int endCol)
        {
            var map = new Dictionary<string, int>();
            for (int c = 1; c <= endCol; c++)
            {
                string h = ws.Cell(r, c).GetFormattedString().Replace("\n", " ").Replace("\r", "").Trim();
                if (!string.IsNullOrEmpty(h)) map[h] = c;
            }
            return map;
        }

        private static string? GetBestMatch(IXLWorksheet ws, int r, Dictionary<string, int> m, params string[] possibleKeys)
        {
            foreach (var pk in possibleKeys)
            {
                var key = m.Keys.FirstOrDefault(x => x.IndexOf(pk, StringComparison.OrdinalIgnoreCase) >= 0);
                if (key != null)
                {
                    var val = ws.Cell(r, m[key]).GetFormattedString().Trim();
                    if (!string.IsNullOrEmpty(val)) return val;
                }
            }
            return null;
        }

        private static decimal GetDecimalValue(IXLWorksheet ws, int r, Dictionary<string, int> m, params string[] possibleKeys)
        {
            foreach (var pk in possibleKeys)
            {
                var key = m.Keys.FirstOrDefault(x => x.IndexOf(pk, StringComparison.OrdinalIgnoreCase) >= 0);
                if (key != null)
                {
                    var cell = ws.Cell(r, m[key]);
                    decimal current = cell.TryGetValue<decimal>(out var d) ? d : ParseDecimal(cell.GetFormattedString());
                    if (current > 0) return current;
                }
            }
            return 0;
        }

        private static decimal ParseDecimal(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = raw.Replace("$", "")
                          .Replace("USD", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("AED", "", StringComparison.OrdinalIgnoreCase)
                          .Replace(",", "")
                          .Replace(" ", "")
                          .Replace("\n", "")
                          .Trim();
            return decimal.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out decimal result) ? result : 0;
        }

        private static bool IsCoreColumn(string h)
        {
            h = h.ToLowerInvariant();
            return h.Contains("description") || h.Contains("desc") || h.Contains("name") ||
                   h.Contains("item code") || h.Contains("part no") || h.Contains("part number") || h.Contains("item") ||
                   h.Contains("usd") || h.Contains("price") ||
                   h.Contains("aed");
        }

        private async Task<Category> GetOrCreateCategoryAsync(string name, int tenantId)
        {
            var c = await _context.Categories
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(x => x.Name == name && x.TenantId == tenantId);
            if (c == null)
            {
                c = new Category { Name = name, TenantId = tenantId };
                _context.Categories.Add(c);
                await _context.SaveChangesAsync();
            }
            return c;
        }
    }
}
