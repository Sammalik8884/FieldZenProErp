using System.IO;
using System.Linq;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.DTOs.Quotations;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class ExcelRoundTripTests
{
    private readonly FzpFactory _f;

    public ExcelRoundTripTests(FzpFactory factory) => _f = factory;

    [Fact]
    public async Task Product_excel_import_and_quotation_excel_export_roundtrip_via_ClosedXML()
    {
        var tenantId = await _f.CreateTenantAsync("Excel Co");

        // 1. Build an in-memory .xlsx price list and import it into tenantId
        byte[] importBytes;
        using (var wb = new XLWorkbook())
        {
            var ws = wb.Worksheets.Add("Fire Detectors");
            ws.Cell(1, 1).Value = "Item Code";
            ws.Cell(1, 2).Value = "Description";
            ws.Cell(1, 3).Value = "USD";
            ws.Cell(1, 4).Value = "AED";
            ws.Cell(1, 5).Value = "Voltage";

            ws.Cell(2, 1).Value = "FD-101";
            ws.Cell(2, 2).Value = "Optical Smoke Detector";
            ws.Cell(2, 3).Value = 42.50m;
            ws.Cell(2, 4).Value = 156.00m;
            ws.Cell(2, 5).Value = "24V DC";

            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            importBytes = ms.ToArray();
        }

        using (var scope = _f.Services.CreateScope())
        {
            var importer = scope.ServiceProvider.GetRequiredService<IProductImportService>();
            var msg = await importer.ImportExcelFromBytesAsync(importBytes, "AcmeFire", tenantId);
            Assert.Contains("1 New", msg);

            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var product = await db.Products.IgnoreQueryFilters()
                .FirstOrDefaultAsync(p => p.TenantId == tenantId && p.ItemCode == "FD-101");
            Assert.NotNull(product);
            Assert.Equal("Optical Smoke Detector", product!.Name);
            Assert.Equal(42.50m, product.Price);
        }

        // 2. Export a Quotation via QuotationExcelService and read back with ClosedXML
        var excelService = new QuotationExcelService();
        var quote = new QuotationDto
        {
            QuoteNumber = "QT-00001-FPS-R0",
            CustomerName = "Karachi Industrial Park",
            QuoteHeadline = "Fire Detection Supply",
            Currency = "PKR",
            SubTotal = 125000m,
            GSTPercentage = 18m,
            GSTAmount = 22500m,
            GrandTotal = 147500m,
            UpdatedAt = System.DateTime.UtcNow,
            Items = new()
            {
                new QuotationItemDto
                {
                    ItemType = "Local",
                    Description = "Optical Smoke Detector",
                    Unit = "Nos",
                    Quantity = 10,
                    UnitPrice = 12500m,
                    LineTotal = 125000m
                }
            }
        };

        var exported = excelService.GenerateExcel(quote, "Karachi Safety Pvt Ltd", "Fire & Safety Engineering");
        Assert.NotEmpty(exported);

        using var readWb = new XLWorkbook(new MemoryStream(exported));
        var sheet = readWb.Worksheet("Quotation");
        Assert.Equal("Karachi Safety Pvt Ltd", sheet.Cell(1, 1).GetString());
        Assert.True(sheet.Column(2).IsHidden);      // Ref # hidden when unused
        Assert.False(sheet.Column(3).IsHidden);     // Description MUST remain visible!
        var allText = string.Join(" | ", sheet.CellsUsed().Select(c => c.GetFormattedString()));
        Assert.Contains("QT-00001-FPS-R0", allText);
        Assert.Contains("Optical Smoke Detector", allText);
        Assert.DoesNotContain("MY TECH", allText);
    }
}
