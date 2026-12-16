using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using ClosedXML.Excel;
using FieldZenPro.Application.DTOs.Quotations;

namespace FieldZenPro.Infrastructure.Services
{
    public class SupplyQuotationExcelService
    {
        public byte[] GenerateExcel(SupplyQuotationDto quote, string? companyLegalName = null, string? companyTagline = null)
        {
            var headerTitle = string.IsNullOrWhiteSpace(companyLegalName) ? "SUPPLY QUOTATION" : companyLegalName.Trim();
            var headerSub = string.IsNullOrWhiteSpace(companyTagline) ? "Commercial & Engineering Supply Quotation" : companyTagline.Trim();

            using var workbook = new XLWorkbook();
            var ws = workbook.Worksheets.Add("Quotation");

            var brandColor = XLColor.FromHtml("#101828");
            var brandLightColor = XLColor.FromHtml("#F5F5F5");
            var textDarkColor = XLColor.FromHtml("#101828");
            var highlightGoldColor = XLColor.FromHtml("#B45309");
            var borderMuted = XLColor.FromHtml("#D4D4D4");

            ws.Style.Font.FontName = "Arial";
            ws.Style.Font.FontSize = 10;

            var supplyColumns = new List<string>();
            try
            {
                supplyColumns = JsonSerializer.Deserialize<List<string>>(quote.SupplyColumnsJson ?? "[]") ?? new List<string>();
            }
            catch { }

            int totalCols = 5 + supplyColumns.Count;

            ws.Column(1).Width = 5;  // Sr#
            ws.Column(2).Width = 50; // Description
            ws.Column(3).Width = 10; // Qty
            ws.Column(4).Width = 15; // Unit
            int colIndex = 5;
            foreach (var _ in supplyColumns)
            {
                ws.Column(colIndex).Width = 15;
                colIndex++;
            }
            ws.Column(colIndex).Width = 18; // Amount

            int currentRow = 1;

            var titleRange = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
            ws.Cell(currentRow, 1).Value = headerTitle;
            titleRange.Style.Font.Bold = true;
            titleRange.Style.Font.FontSize = 14;
            titleRange.Style.Font.FontColor = XLColor.White;
            titleRange.Style.Fill.BackgroundColor = brandColor;
            titleRange.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            currentRow++;

            var subRange = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
            ws.Cell(currentRow, 1).Value = headerSub;
            subRange.Style.Font.FontColor = XLColor.White;
            subRange.Style.Fill.BackgroundColor = brandColor;
            subRange.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            currentRow += 2;

            void DrawMetaRow(int row, int startCol, string label, string? value, bool highlight = false)
            {
                var lc = ws.Cell(row, startCol);
                lc.Value = label;
                lc.Style.Font.Bold = true;
                if (highlight)
                {
                    lc.Style.Fill.BackgroundColor = brandColor;
                    lc.Style.Font.FontColor = XLColor.White;
                }
                else
                {
                    lc.Style.Fill.BackgroundColor = brandLightColor;
                    lc.Style.Font.FontColor = textDarkColor;
                }
                lc.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;

                var vc = ws.Cell(row, startCol + 1);
                vc.Value = value ?? "";
                vc.Style.Font.Bold = true;
                if (highlight) vc.Style.Font.FontColor = brandColor;
                vc.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
            }

            DrawMetaRow(currentRow, 1, "To", quote.HeaderToName, true);
            DrawMetaRow(currentRow, totalCols - 1, "Quotation #", quote.QuoteNumber, true);
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.HeaderDesignation))
                DrawMetaRow(currentRow, 1, "Designation", quote.HeaderDesignation);
            DrawMetaRow(currentRow, totalCols - 1, "Date", quote.QuoteDate.ToString("dd-MMM-yyyy"));
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.HeaderCompany))
                DrawMetaRow(currentRow, 1, "Company", quote.HeaderCompany);
            if (!string.IsNullOrWhiteSpace(quote.RevisionNumber))
                DrawMetaRow(currentRow, totalCols - 1, "Revision", quote.RevisionNumber);
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.HeaderLocation))
            {
                DrawMetaRow(currentRow, 1, "Location", quote.HeaderLocation);
                currentRow++;
            }

            currentRow++;

            var hr = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
            ws.Cell(currentRow, 1).Value = $"QUOTATION FOR {(quote.QuotationFor ?? "").ToUpperInvariant()} (Supply ONLY)";
            hr.Style.Font.Bold = true;
            hr.Style.Font.FontSize = 12;
            hr.Style.Font.FontColor = XLColor.White;
            hr.Style.Fill.BackgroundColor = brandColor;
            hr.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            currentRow += 2;

            var headers = new List<string> { "#", "Description", "Qty", "Unit" };
            headers.AddRange(supplyColumns);
            headers.Add("Amount");

            for (int i = 0; i < headers.Count; i++)
            {
                var hc = ws.Cell(currentRow, i + 1);
                hc.Value = headers[i];
                hc.Style.Font.Bold = true;
                hc.Style.Font.FontColor = XLColor.White;
                hc.Style.Fill.BackgroundColor = brandColor;
                hc.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                hc.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                hc.Style.Border.OutsideBorderColor = XLColor.White;
            }
            currentRow++;

            foreach (var item in quote.Items.OrderBy(i => i.SNo))
            {
                ws.Cell(currentRow, 1).Value = item.SNo;
                ws.Cell(currentRow, 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                ws.Cell(currentRow, 2).Value = item.Description ?? "";
                ws.Cell(currentRow, 2).Style.Alignment.WrapText = true;

                ws.Cell(currentRow, 3).Value = item.Quantity;
                ws.Cell(currentRow, 3).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                ws.Cell(currentRow, 4).Value = item.Unit ?? "";
                ws.Cell(currentRow, 4).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                var rates = new Dictionary<string, decimal>();
                try
                {
                    rates = JsonSerializer.Deserialize<Dictionary<string, decimal>>(item.RatesJson ?? "{}") ?? new Dictionary<string, decimal>();
                }
                catch { }

                int dCol = 5;
                foreach (var colName in supplyColumns)
                {
                    decimal rate = rates.TryGetValue(colName, out var val) ? val : 0;
                    ws.Cell(currentRow, dCol).Value = rate;
                    ws.Cell(currentRow, dCol).Style.NumberFormat.Format = "#,##0.00";
                    ws.Cell(currentRow, dCol).Style.Font.FontColor = highlightGoldColor;
                    dCol++;
                }

                ws.Cell(currentRow, dCol).Value = item.TotalAmount;
                ws.Cell(currentRow, dCol).Style.NumberFormat.Format = "#,##0.00";
                ws.Cell(currentRow, dCol).Style.Font.Bold = true;

                for (int c = 1; c <= totalCols; c++)
                {
                    ws.Cell(currentRow, c).Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                    ws.Cell(currentRow, c).Style.Border.OutsideBorderColor = borderMuted;
                }
                currentRow++;
            }

            ws.Cell(currentRow, totalCols - 1).Value = "Net Total:";
            ws.Cell(currentRow, totalCols - 1).Style.Font.Bold = true;
            ws.Cell(currentRow, totalCols - 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;
            ws.Cell(currentRow, totalCols).Value = quote.NetTotal;
            ws.Cell(currentRow, totalCols).Style.NumberFormat.Format = "#,##0.00";
            ws.Cell(currentRow, totalCols).Style.Font.Bold = true;
            currentRow++;

            ws.Cell(currentRow, totalCols - 1).Value = $"Tax ({quote.TaxPercentage}%):";
            ws.Cell(currentRow, totalCols - 1).Style.Font.Bold = true;
            ws.Cell(currentRow, totalCols - 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;
            ws.Cell(currentRow, totalCols).Value = quote.TaxAmount;
            ws.Cell(currentRow, totalCols).Style.NumberFormat.Format = "#,##0.00";
            ws.Cell(currentRow, totalCols).Style.Font.Bold = true;
            currentRow++;

            ws.Cell(currentRow, totalCols - 1).Value = "Grand Total:";
            ws.Cell(currentRow, totalCols - 1).Style.Font.Bold = true;
            ws.Cell(currentRow, totalCols - 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;
            ws.Cell(currentRow, totalCols - 1).Style.Font.FontColor = brandColor;
            ws.Cell(currentRow, totalCols).Value = quote.GrandTotal;
            ws.Cell(currentRow, totalCols).Style.NumberFormat.Format = "#,##0.00";
            ws.Cell(currentRow, totalCols).Style.Font.Bold = true;
            ws.Cell(currentRow, totalCols).Style.Font.FontColor = brandColor;
            currentRow += 2;

            ws.Cell(currentRow, 2).Value = "Issued By:";
            ws.Cell(currentRow, 2).Style.Font.Bold = true;
            ws.Cell(currentRow, 2).Style.Font.FontColor = XLColor.Gray;

            ws.Cell(currentRow, totalCols - 1).Value = "Approved By:";
            ws.Cell(currentRow, totalCols - 1).Style.Font.Bold = true;
            ws.Cell(currentRow, totalCols - 1).Style.Font.FontColor = XLColor.Gray;
            currentRow++;

            ws.Cell(currentRow, 2).Value = string.IsNullOrWhiteSpace(quote.IssuedBy) ? "________________________" : quote.IssuedBy;
            ws.Cell(currentRow, 2).Style.Font.Bold = true;

            ws.Cell(currentRow, totalCols - 1).Value = string.IsNullOrWhiteSpace(quote.ApprovedBy) ? "________________________" : quote.ApprovedBy;
            ws.Cell(currentRow, totalCols - 1).Style.Font.Bold = true;
            currentRow += 2;

            void DrawTermBlock(string title, string? content)
            {
                if (string.IsNullOrWhiteSpace(content)) return;
                var tr = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
                ws.Cell(currentRow, 1).Value = title;
                tr.Style.Font.Bold = true;
                tr.Style.Font.FontColor = brandColor;
                currentRow++;

                var lines = content.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
                foreach (var line in lines)
                {
                    var lr = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
                    ws.Cell(currentRow, 1).Value = $"• {line}";
                    lr.Style.Alignment.WrapText = true;
                    currentRow++;
                }
                currentRow++;
            }

            if (!string.IsNullOrWhiteSpace(quote.TermsAndConditionsJson))
            {
                var tcHeader = ws.Range(currentRow, 1, currentRow, totalCols).Merge();
                ws.Cell(currentRow, 1).Value = "TERMS & CONDITIONS";
                tcHeader.Style.Font.Bold = true;
                tcHeader.Style.Font.FontColor = brandColor;
                tcHeader.Style.Fill.BackgroundColor = brandLightColor;
                tcHeader.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                tcHeader.Style.Border.OutsideBorderColor = brandColor;
                currentRow++;

                FieldZenPro.Domain.Entities.System.TermsAndConditionsTemplate? dynamicTc = null;
                try
                {
                    dynamicTc = JsonSerializer.Deserialize<FieldZenPro.Domain.Entities.System.TermsAndConditionsTemplate>(
                        quote.TermsAndConditionsJson,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
                    );
                }
                catch { }

                if (dynamicTc != null && (
                    !string.IsNullOrWhiteSpace(dynamicTc.PaymentAndTax) ||
                    !string.IsNullOrWhiteSpace(dynamicTc.Delivery) ||
                    !string.IsNullOrWhiteSpace(dynamicTc.Warranty) ||
                    !string.IsNullOrWhiteSpace(dynamicTc.PurchaseOrder) ||
                    !string.IsNullOrWhiteSpace(dynamicTc.ValidityAndTransportation) ||
                    !string.IsNullOrWhiteSpace(dynamicTc.General)))
                {
                    DrawTermBlock("Payment & Tax", dynamicTc.PaymentAndTax);
                    DrawTermBlock("Delivery", dynamicTc.Delivery);
                    DrawTermBlock("Warranty", dynamicTc.Warranty);
                    DrawTermBlock("Validity & Transportation", dynamicTc.ValidityAndTransportation);
                    DrawTermBlock("Purchase Order", dynamicTc.PurchaseOrder);
                    DrawTermBlock("General", dynamicTc.General);
                }
                else
                {
                    DrawTermBlock("General", quote.TermsAndConditionsJson);
                }
            }

            using var ms = new MemoryStream();
            workbook.SaveAs(ms);
            return ms.ToArray();
        }
    }
}
