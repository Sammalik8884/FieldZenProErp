using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using ClosedXML.Excel;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs.Quotations;

namespace FieldZenPro.Infrastructure.Services
{
    public class QuotationExcelService
    {
        public byte[] GenerateExcel(QuotationDto quote, string? companyLegalName = null, string? companyTagline = null, string? countryCode = null)
        {
            var profile = CountryProfileHelper.Get(countryCode);
            var headerTitle = string.IsNullOrWhiteSpace(companyLegalName) ? "QUOTATION" : companyLegalName.Trim();
            var headerSub = string.IsNullOrWhiteSpace(companyTagline) ? "Commercial & Engineering Quotation" : companyTagline.Trim();

            using var workbook = new XLWorkbook();
            var ws = workbook.Worksheets.Add("Quotation");

            var brandColor = XLColor.FromHtml("#101828");
            var brandLightColor = XLColor.FromHtml("#F5F5F5");
            var textDarkColor = XLColor.FromHtml("#101828");
            var highlightGoldColor = XLColor.FromHtml("#B45309");
            var borderMuted = XLColor.FromHtml("#D4D4D4");
            var summaryHeaderBg = XLColor.FromHtml("#1F1F1F");
            var summaryRowBg = XLColor.FromHtml("#F5F5F5");

            ws.Style.Font.FontName = "Arial";
            ws.Style.Font.FontSize = 10;

            ws.Column(1).Width = 5;  // Sr#
            ws.Column(2).Width = 15; // Ref #
            ws.Column(3).Width = 50; // Description
            ws.Column(4).Width = 15; // Unit
            ws.Column(5).Width = 10; // Qty
            ws.Column(6).Width = 15; // Unit Price
            ws.Column(7).Width = 18; // Amount

            bool showRef = quote.Items.Any(i => !string.IsNullOrWhiteSpace(i.ReferenceNumber));
            if (!showRef)
            {
                ws.Column(2).Hide();
            }

            int currentRow = 1;

            // --- Header ---
            var titleRange = ws.Range(currentRow, 1, currentRow, 7).Merge();
            ws.Cell(currentRow, 1).Value = headerTitle;
            titleRange.Style.Font.Bold = true;
            titleRange.Style.Font.FontSize = 14;
            titleRange.Style.Font.FontColor = XLColor.White;
            titleRange.Style.Fill.BackgroundColor = brandColor;
            titleRange.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            currentRow++;

            var subRange = ws.Range(currentRow, 1, currentRow, 7).Merge();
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

            DrawMetaRow(currentRow, 1, "To", quote.CustomerName, true);
            DrawMetaRow(currentRow, 6, "Quotation #", quote.QuoteNumber, true);
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.ContactPersonName))
                DrawMetaRow(currentRow, 1, "Contact Person", quote.ContactPersonName);
            DrawMetaRow(currentRow, 6, "Date", quote.UpdatedAt.ToString("dd-MMM-yyyy"));
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.SiteName))
                DrawMetaRow(currentRow, 1, "Project / Site", quote.SiteName);
            if (quote.RevisionNumber > 0)
                DrawMetaRow(currentRow, 6, "Revision", $"R{quote.RevisionNumber}");
            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.BoqReferenceNumber))
            {
                DrawMetaRow(currentRow, 1, "BOQ Ref #", quote.BoqReferenceNumber);
                currentRow++;
            }

            currentRow++;

            if (!string.IsNullOrWhiteSpace(quote.QuoteHeadline))
            {
                var hr = ws.Range(currentRow, 1, currentRow, 7).Merge();
                ws.Cell(currentRow, 1).Value = $"QUOTATION FOR: {quote.QuoteHeadline.ToUpperInvariant()}";
                hr.Style.Font.Bold = true;
                hr.Style.Font.FontSize = 12;
                hr.Style.Font.FontColor = XLColor.White;
                hr.Style.Fill.BackgroundColor = brandColor;
                hr.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                currentRow += 2;
            }

            var importedItems = quote.Items.Where(i => i.ItemType == "Imported").ToList();
            var localItems = quote.Items.Where(i => i.ItemType == "Local").ToList();
            var serviceItems = quote.Items.Where(i => i.ItemType == "Service").ToList();
            var importedServiceItems = quote.Items.Where(i => i.ItemType == "ImportedService").ToList();
            var localServiceItems = quote.Items.Where(i => i.ItemType == "LocalService").ToList();

            char sectionLetter = 'A';

            void DrawSection(string title, List<QuotationItemDto> items)
            {
                if (!items.Any()) return;

                var secRange = ws.Range(currentRow, 1, currentRow, 7).Merge();
                ws.Cell(currentRow, 1).Value = title;
                secRange.Style.Font.Bold = true;
                secRange.Style.Font.FontColor = XLColor.White;
                secRange.Style.Fill.BackgroundColor = brandColor;
                currentRow++;

                string[] headers = { "#", "Ref #", "Description", "Unit", "Qty", "Unit Rate", "Amount" };
                for (int i = 0; i < headers.Length; i++)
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

                int index = 1;
                foreach (var item in items)
                {
                    ws.Cell(currentRow, 1).Value = index++;
                    ws.Cell(currentRow, 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                    ws.Cell(currentRow, 2).Value = item.ReferenceNumber ?? "";
                    ws.Cell(currentRow, 2).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                    ws.Cell(currentRow, 3).Value = item.Description ?? "Unknown Service";
                    ws.Cell(currentRow, 3).Style.Alignment.WrapText = true;

                    string unitText = "-";
                    if (!string.IsNullOrWhiteSpace(item.Unit) && item.UnitQty > 0) unitText = $"{item.UnitQty:G29} {item.Unit}";
                    else if (!string.IsNullOrWhiteSpace(item.Unit)) unitText = item.Unit;
                    ws.Cell(currentRow, 4).Value = unitText;
                    ws.Cell(currentRow, 4).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                    ws.Cell(currentRow, 5).Value = item.Quantity;
                    ws.Cell(currentRow, 5).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

                    ws.Cell(currentRow, 6).Value = item.UnitPrice;
                    ws.Cell(currentRow, 6).Style.NumberFormat.Format = "#,##0.00";
                    ws.Cell(currentRow, 6).Style.Font.FontColor = highlightGoldColor;

                    ws.Cell(currentRow, 7).Value = item.LineTotal;
                    ws.Cell(currentRow, 7).Style.NumberFormat.Format = "#,##0.00";
                    ws.Cell(currentRow, 7).Style.Font.Bold = true;

                    for (int c = 1; c <= 7; c++)
                    {
                        var bc = ws.Cell(currentRow, c);
                        bc.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                        bc.Style.Border.OutsideBorderColor = borderMuted;
                    }
                    currentRow++;
                }

                decimal sectionTotal = items.Sum(x => x.LineTotal);
                ws.Range(currentRow, 1, currentRow, 5).Merge();
                ws.Cell(currentRow, 1).Value = "Section Sub-Total  →";
                ws.Cell(currentRow, 1).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Right;

                var subTotalRange = ws.Range(currentRow, 1, currentRow, 7);
                subTotalRange.Style.Font.Bold = true;
                subTotalRange.Style.Font.FontColor = brandColor;
                subTotalRange.Style.Fill.BackgroundColor = brandLightColor;

                ws.Cell(currentRow, 7).Value = sectionTotal;
                ws.Cell(currentRow, 7).Style.NumberFormat.Format = "#,##0.00";

                for (int c = 1; c <= 7; c++)
                {
                    ws.Cell(currentRow, c).Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                    ws.Cell(currentRow, c).Style.Border.OutsideBorderColor = brandColor;
                }

                currentRow += 2;
            }

            DrawSection($"Section {sectionLetter++}: Imported Items Supply", importedItems);
            DrawSection($"Section {sectionLetter++}: Local Items Supply", localItems);
            DrawSection($"Section {sectionLetter++}: Services", serviceItems);
            DrawSection($"Section {sectionLetter++}: Imported Items Services", importedServiceItems);
            DrawSection($"Section {sectionLetter++}: Local Items Services", localServiceItems);

            // --- FINANCIAL SUMMARY ---
            var finHeader = ws.Range(currentRow, 6, currentRow, 7).Merge();
            ws.Cell(currentRow, 6).Value = "FINANCIAL SUMMARY";
            finHeader.Style.Font.Bold = true;
            finHeader.Style.Font.FontColor = XLColor.White;
            finHeader.Style.Fill.BackgroundColor = summaryHeaderBg;
            currentRow++;

            void DrawSummaryRow(string label, decimal value, bool isGrandTotal = false)
            {
                ws.Cell(currentRow, 6).Value = label;
                ws.Cell(currentRow, 7).Value = value;
                ws.Cell(currentRow, 7).Style.NumberFormat.Format = "#,##0.00";

                var sr = ws.Range(currentRow, 6, currentRow, 7);
                sr.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
                sr.Style.Border.OutsideBorderColor = borderMuted;

                if (isGrandTotal)
                {
                    sr.Style.Font.Bold = true;
                    sr.Style.Font.FontColor = XLColor.White;
                    sr.Style.Fill.BackgroundColor = summaryHeaderBg;
                }
                else
                {
                    sr.Style.Fill.BackgroundColor = summaryRowBg;
                }
                currentRow++;
            }

            bool hasTaxes = quote.GSTPercentage > 0 || quote.IncomeTaxPercentage > 0 || quote.ProvincialTaxPercentage > 0;
            if (hasTaxes) DrawSummaryRow("Sub Total (Before Taxes)", quote.SubTotal);
            else if (quote.Adjustment != 0) DrawSummaryRow("Sub Total", quote.SubTotal);

            if (quote.GSTPercentage > 0) DrawSummaryRow($"{profile.PrimaryTaxName} @ {quote.GSTPercentage:N0}%", quote.GSTAmount);
            if (quote.IncomeTaxPercentage > 0) DrawSummaryRow($"Income Tax @ {quote.IncomeTaxPercentage:N0}%", quote.IncomeTaxAmount);
            if (quote.ProvincialTaxPercentage > 0)
            {
                string taxTypeDisplay = string.IsNullOrWhiteSpace(quote.ProvincialTaxType) ? profile.SecondaryTaxName : quote.ProvincialTaxType;
                DrawSummaryRow($"{taxTypeDisplay} @ {quote.ProvincialTaxPercentage:N0}%", quote.ProvincialTaxAmount);
            }
            if (quote.Adjustment != 0) DrawSummaryRow("Adjustment", quote.Adjustment);

            DrawSummaryRow($"GRAND TOTAL PAYABLE ({quote.Currency})", quote.GrandTotal, true);
            currentRow += 2;

            // --- TERMS AND CONDITIONS ---
            var tcHeader = ws.Range(currentRow, 1, currentRow, 7).Merge();
            ws.Cell(currentRow, 1).Value = "TERMS & CONDITIONS";
            tcHeader.Style.Font.Bold = true;
            tcHeader.Style.Font.FontColor = brandColor;
            tcHeader.Style.Fill.BackgroundColor = brandLightColor;
            tcHeader.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
            tcHeader.Style.Border.OutsideBorderColor = brandColor;
            currentRow++;

            void DrawTermBlock(string title, string? content)
            {
                if (string.IsNullOrWhiteSpace(content)) return;
                var tr = ws.Range(currentRow, 1, currentRow, 7).Merge();
                ws.Cell(currentRow, 1).Value = title;
                tr.Style.Font.Bold = true;
                tr.Style.Font.FontColor = brandColor;
                currentRow++;

                var lines = content.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
                foreach (var line in lines)
                {
                    var lr = ws.Range(currentRow, 1, currentRow, 7).Merge();
                    ws.Cell(currentRow, 1).Value = $"• {line}";
                    lr.Style.Alignment.WrapText = true;
                    currentRow++;
                }
                currentRow++;
            }

            FieldZenPro.Domain.Entities.System.TermsAndConditionsTemplate? dynamicTc = null;
            if (!string.IsNullOrWhiteSpace(quote.TermsAndConditionsJson))
            {
                try
                {
                    dynamicTc = JsonSerializer.Deserialize<FieldZenPro.Domain.Entities.System.TermsAndConditionsTemplate>(
                        quote.TermsAndConditionsJson,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
                    );
                }
                catch { }
            }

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
                DrawTermBlock("Payment & Tax", "Prices are on actual basis.\n" + profile.PrimaryTaxName + " shown separately on supply rates where applicable.\nService tax shown separately on installation.\nCurrency: " + quote.Currency + ".\n30% Advance | 60% on Order Confirmation | 10% on Completion.\n100% Advance after Order & advance Payment confirmation.");
                DrawTermBlock("Delivery", profile.DeliveryTermsLine + "\nDelivery: 8-12 working weeks after order confirmation.");
                DrawTermBlock("Warranty", "12-month warranty from date of purchase against defective parts.\nDoes not cover consumables, wear & tear.\nDoes not cover misuse, incorrect installation, or natural disasters.\nDoes not cover chemical cleaning damage.");
                DrawTermBlock("Validity & Transportation", "Quotation validity: 20 days.\nPrices may be adjusted if exchange rate varies > +1%.\nEquipment prices are ex-works; further transport is client scope.\nSite power, travel & accommodation are client scope.");
                DrawTermBlock("Purchase Order", "Cancellation after PO: 30% of item value charged.\nPartial purchases are not accepted.\nPO must reference our Quotation Number.");
                DrawTermBlock("General", "LOI must be shared before PO if quotation is awarded.\n" + profile.GoverningLawLine);
            }

            using var ms = new MemoryStream();
            workbook.SaveAs(ms);
            return ms.ToArray();
        }
    }
}
