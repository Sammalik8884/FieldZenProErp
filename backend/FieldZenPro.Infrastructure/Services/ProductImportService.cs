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
    public class ProductImportService : IProductImportService
    {
        private readonly ApplicationDbContext _context;

        public ProductImportService(ApplicationDbContext context)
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
            int updatedCount = 0, insertedCount = 0;

            using var stream = new MemoryStream(fileBytes);
            using var workbook = new XLWorkbook(stream);

            foreach (var worksheet in workbook.Worksheets)
            {
                int endRow = worksheet.LastRowUsed()?.RowNumber() ?? 0;
                int endCol = worksheet.LastColumnUsed()?.ColumnNumber() ?? 0;
                if (endRow == 0 || endCol == 0) continue;

                int headerRow = FindHeaderRow(worksheet, endRow, endCol);
                if (headerRow == -1) continue;

                var map = MapColumns(worksheet, headerRow, endCol);
                if (!map.ContainsKey("Description") && !map.ContainsKey("Item Code")) continue;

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
                    string? desc = GetValue(worksheet, row, map, "Description");
                    if (string.IsNullOrEmpty(desc)) continue;

                    string? itemCode = GetValue(worksheet, row, map, "Item Code")
                                   ?? GetValue(worksheet, row, map, "LIFECO Item Code");

                    decimal price = GetDecimalValue(worksheet, row, map, "USD");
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
                        existing.TechnicalSpecs = JsonConvert.SerializeObject(specs);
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
            return $"Imported: {insertedCount} New, {updatedCount} Updated.";
        }

        private static int FindHeaderRow(IXLWorksheet ws, int endRow, int endCol)
        {
            int maxScan = Math.Min(15, endRow);
            for (int r = 1; r <= maxScan; r++)
            {
                for (int c = 1; c <= endCol; c++)
                {
                    if (ws.Cell(r, c).GetFormattedString().Contains("description", StringComparison.OrdinalIgnoreCase))
                        return r;
                }
            }
            return -1;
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

        private static string? GetValue(IXLWorksheet ws, int r, Dictionary<string, int> m, string k)
        {
            var key = m.Keys.FirstOrDefault(x => x.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);
            return key != null ? ws.Cell(r, m[key]).GetFormattedString().Trim() : null;
        }

        private static decimal GetDecimalValue(IXLWorksheet ws, int r, Dictionary<string, int> m, string k)
        {
            var key = m.Keys.FirstOrDefault(x => x.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);
            if (key == null) return 0;

            var cell = ws.Cell(r, m[key]);
            if (cell.TryGetValue<decimal>(out var d)) return d;
            return ParseDecimal(cell.GetFormattedString());
        }

        private static decimal ParseDecimal(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = raw.Replace("$", "")
                          .Replace("£", "")
                          .Replace("€", "")
                          .Replace("USD", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("AED", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("SAR", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("GBP", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("EUR", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("PKR", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("Rs.", "", StringComparison.OrdinalIgnoreCase)
                          .Replace("Rs", "", StringComparison.OrdinalIgnoreCase)
                          .Replace(",", "")
                          .Replace(" ", "")
                          .Replace("\n", "")
                          .Trim();

            return decimal.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out decimal result) ? result : 0;
        }

        private static bool IsCoreColumn(string h)
        {
            h = h.ToLowerInvariant();
            return h.Contains("description") ||
                   (h.Contains("item code") && !h.Contains("panel")) ||
                   h.Contains("usd") ||
                   h.Contains("item of") ||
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
