using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.DTOs.Quotations;
using FieldZenPro.Application.Interfaces;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace FieldZenPro.Infrastructure.Services
{
    public class QuotationPdfService
    {
        // ── Brand palette ─────────────────────────────────────────
        private static readonly Color Brand       = Color.FromHex("#005B9A");   // deep blue
        private static readonly Color BrandLight  = Color.FromHex("#E8F4FC");   // pale blue
        private static readonly Color BrandAccent = Color.FromHex("#4B5563");   // dark gray for summary
        private static readonly Color BrandAccentLight = Color.FromHex("#F3F4F6");  // light gray
        private static readonly Color RowAlt      = Color.FromHex("#F7FAFE");   // alternating row
        private static readonly Color RowAlt2     = Color.FromHex("#FFFFFF");
        private static readonly Color BorderGrey  = Color.FromHex("#D1D5DB");
        private static readonly Color TextDark    = Color.FromHex("#111827");
        private static readonly Color TextMuted   = Color.FromHex("#6B7280");
        private static readonly Color HighlightGold = Color.FromHex("#CA8A04");

        private readonly ITenantBrandingService? _branding;

        public QuotationPdfService(ITenantBrandingService? branding = null)
        {
            _branding = branding;
        }

        public byte[] GeneratePdf(QuotationDto quote, TenantSettingsDto? settings = null)
        {
            QuestPDF.Settings.License = LicenseType.Community;
            settings ??= _branding?.GetCurrentAsync().GetAwaiter().GetResult() ?? new TenantSettingsDto();

            var useLegacy = settings.UseLegacyStaticLetterhead;
            var headerImagePath = useLegacy
                ? Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", "images", "image2.png")
                : string.Empty;
            var footerImagePath = useLegacy
                ? Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", "images", "image3.png")
                : string.Empty;

            var document = Document.Create(container =>
            {
                container.Page(page =>
                {
                    page.Size(PageSizes.A4);
                    page.MarginHorizontal(28);
                    page.MarginTop(22);
                    page.MarginBottom(14);
                    page.DefaultTextStyle(x => x
                        .FontFamily(Fonts.Arial)
                        .FontSize(8.5f)
                        .FontColor(TextDark));

                    page.Header().Element(c => ComposeCompanyLogo(c, headerImagePath, settings));
                    page.Content().Element(c => ComposeFullDocument(c, quote, settings));
                    page.Footer().Element(c => ComposeFooter(c, footerImagePath, settings));
                });
            });

            return document.GeneratePdf();
        }

        // ─────────────────────────────────────────────────────────
        //  FULL DOCUMENT (header embedded, shown only on page 1)
        // ─────────────────────────────────────────────────────────
        void ComposeFullDocument(IContainer container, QuotationDto quote, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                // ── Meta Info (Only on Page 1) ──
                col.Item().PaddingTop(10).PaddingBottom(6).Element(c => ComposeQuoteMetaInfo(c, quote));

                if (!string.IsNullOrWhiteSpace(quote.QuoteHeadline))
                {
                    col.Item().ShowOnce().PaddingTop(4).PaddingBottom(8)
                        .Background(Brand).Padding(8).AlignCenter()
                        .Text($"QUOTATION FOR: {quote.QuoteHeadline.ToUpper()}")
                        .Bold().FontSize(9.5f).FontColor(Colors.White);
                }

                // ── CONTENT ──
                col.Item().PaddingTop(6).Element(c => ComposeContent(c, quote, settings));
            });
        }

        // ─────────────────────────────────────────────────────────
        //  HEADER — Repeating Company Letterhead ONLY
        // ─────────────────────────────────────────────────────────
        void ComposeCompanyLogo(IContainer container, string headerImagePath, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                if (settings.UseLegacyStaticLetterhead && !string.IsNullOrEmpty(headerImagePath) && File.Exists(headerImagePath))
                {
                    col.Item().Image(headerImagePath).FitWidth();
                }
                else
                {
                    var companyTitle = !string.IsNullOrWhiteSpace(settings.LegalName)
                        ? settings.LegalName
                        : (!string.IsNullOrWhiteSpace(settings.DisplayName) ? settings.DisplayName : "QUOTATION");

                    col.Item().Padding(10).Background(Brand).Row(row =>
                    {
                        row.RelativeItem().Column(c =>
                        {
                            c.Item().Text(companyTitle)
                                .Bold().FontSize(14).FontColor(Colors.White);
                            if (!string.IsNullOrWhiteSpace(settings.Tagline))
                            {
                                c.Item().Text(settings.Tagline)
                                    .FontSize(8).FontColor(Colors.White);
                            }
                        });
                    });
                }
            });
        }

        // ─────────────────────────────────────────────────────────
        //  META INFO — Non-repeating quote details
        // ─────────────────────────────────────────────────────────
        void ComposeQuoteMetaInfo(IContainer container, QuotationDto quote)
        {
            container.Column(col =>
            {
                // Meta info row
                col.Item().Row(row =>
                {
                    // LEFT: Customer info boxes (same style as quote # boxes)
                    row.RelativeItem(3).Column(c =>
                    {
                        void InfoRow(string label, string value, bool highlight = false)
                        {
                            c.Item().Table(t =>
                            {
                                t.ColumnsDefinition(cd => { cd.RelativeColumn(); cd.RelativeColumn(1.8f); });
                                t.Cell().Background(highlight ? Brand : BrandLight)
                                    .PaddingHorizontal(5).PaddingVertical(3)
                                    .Text(label).FontSize(8)
                                    .FontColor(highlight ? Colors.White : TextMuted).SemiBold();
                                t.Cell().Border(0.5f).BorderColor(BorderGrey)
                                    .PaddingHorizontal(5).PaddingVertical(3)
                                    .Text(value).FontSize(8)
                                    .FontColor(highlight ? Brand : TextDark).SemiBold();
                            });
                        }

                        InfoRow("To", quote.CustomerName, true);
                        if (!string.IsNullOrWhiteSpace(quote.ContactPersonName))
                            InfoRow("Contact Person", quote.ContactPersonName);
                        if (!string.IsNullOrWhiteSpace(quote.SiteName))
                            InfoRow("Project / Site", quote.SiteName);
                        if (!string.IsNullOrWhiteSpace(quote.BoqReferenceNumber))
                            InfoRow("BOQ Ref #", quote.BoqReferenceNumber);
                    });

                    // CENTER spacer
                    row.ConstantItem(20);

                    // RIGHT: Quote number block
                    row.RelativeItem(2).Column(c =>
                    {
                        void MetaRow(string label, string value, bool highlight = false)
                        {
                            c.Item().Table(t =>
                            {
                                t.ColumnsDefinition(cd => { cd.RelativeColumn(); cd.RelativeColumn(1.2f); });
                                t.Cell().Background(highlight ? Brand : BrandLight)
                                    .PaddingHorizontal(5).PaddingVertical(3)
                                    .Text(label).FontSize(8)
                                    .FontColor(highlight ? Colors.White : TextMuted).SemiBold();
                                t.Cell().Border(0.5f).BorderColor(BorderGrey)
                                    .PaddingHorizontal(5).PaddingVertical(3)
                                    .Text(value).FontSize(8)
                                    .FontColor(highlight ? Brand : TextDark).SemiBold();
                            });
                        }

                        MetaRow("Quotation #", quote.QuoteNumber, true);
                        MetaRow("Date", quote.UpdatedAt.ToString("dd-MMM-yyyy"));
                        if (quote.RevisionNumber > 0)
                            MetaRow("Revision", $"R{quote.RevisionNumber}");
                    });
                });
            });
        }

        // ─────────────────────────────────────────────────────────
        //  CONTENT — item sections + summary
        // ─────────────────────────────────────────────────────────
        void ComposeContent(IContainer container, QuotationDto quote, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                var importedItems = quote.Items.Where(i => i.ItemType == "Imported").ToList();
                var localItems    = quote.Items.Where(i => i.ItemType == "Local").ToList();
                var serviceItems  = quote.Items.Where(i => i.ItemType == "Service").ToList();
                var importedServiceItems = quote.Items.Where(i => i.ItemType == "ImportedService").ToList();
                var localServiceItems = quote.Items.Where(i => i.ItemType == "LocalService").ToList();

                char sectionLetter = 'A';

                if (importedItems.Any())
                {
                    col.Item().PaddingBottom(14)
                        .Element(c => DrawSection(c, $"Section {sectionLetter}: Imported Items Supply", importedItems, quote.Currency, true));
                    sectionLetter++;
                }

                if (localItems.Any())
                {
                    col.Item().PaddingBottom(14)
                        .Element(c => DrawSection(c, $"Section {sectionLetter}: Local Items Supply", localItems, quote.Currency, false));
                    sectionLetter++;
                }

                if (serviceItems.Any())
                {
                    col.Item().PaddingBottom(14)
                        .Element(c => DrawSection(c, $"Section {sectionLetter}: Services", serviceItems, quote.Currency, false, false));
                    sectionLetter++;
                }

                if (importedServiceItems.Any())
                {
                    col.Item().PaddingBottom(14)
                        .Element(c => DrawSection(c, $"Section {sectionLetter}: Imported Items Services", importedServiceItems, quote.Currency, false, false));
                    sectionLetter++;
                }

                if (localServiceItems.Any())
                {
                    col.Item().PaddingBottom(14)
                        .Element(c => DrawSection(c, $"Section {sectionLetter}: Local Items Services", localServiceItems, quote.Currency, false, false));
                    sectionLetter++;
                }

                // Grand summary
                col.Item().PaddingTop(4).Row(row =>
                {
                    row.RelativeItem();
                    row.ConstantItem(280).Element(c => ComposeSummary(c, quote, settings));
                });

                // Terms & Conditions
                col.Item().PaddingTop(16).Element(c => ComposeTerms(c, quote, settings));
            });
        }

        // ─────────────────────────────────────────────────────────
        //  SECTION TABLE (with Unit column)
        // ─────────────────────────────────────────────────────────
        void DrawSection(IContainer container, string title, List<QuotationItemDto> items, string currency, bool showCalcBreakdown, bool showUnit = true)
        {
            bool showRefNumber = items.Any(i => !string.IsNullOrWhiteSpace(i.ReferenceNumber));

            container.Column(col =>
            {
                // Section header bar
                col.Item()
                    .Background(Brand)
                    .PaddingHorizontal(8).PaddingVertical(5)
                    .Row(row =>
                    {
                        row.RelativeItem().Text(title ?? "").Bold().FontSize(9).FontColor(Colors.White);
                        row.ConstantItem(120).AlignRight()
                            .Text($"Amount in {currency ?? ""}").FontSize(7.5f).FontColor(Colors.White).Italic();
                    });

                col.Item().Table(table =>
                {
                    table.ColumnsDefinition(columns =>
                    {
                        columns.ConstantColumn(22);  // #
                        if (showRefNumber)
                        {
                            columns.ConstantColumn(50);  // Ref#
                        }
                        columns.RelativeColumn(2);    // Description
                        columns.RelativeColumn(1);    // Remarks
                        if (showUnit)
                        {
                            columns.ConstantColumn(55);  // Unit
                        }
                        columns.ConstantColumn(28);  // Qty
                        columns.ConstantColumn(75);  // Unit Price
                        columns.ConstantColumn(85);  // Total
                    });

                    // Column headers
                    table.Header(header =>
                    {
                        header.Cell().Element(TH).AlignCenter().Text("#");
                        if (showRefNumber)
                        {
                            header.Cell().Element(TH).AlignCenter().Text("Ref #");
                        }
                        header.Cell().Element(TH).Text("Description");
                        header.Cell().Element(TH).Text("Remarks");
                        if (showUnit)
                        {
                            header.Cell().Element(TH).AlignCenter().Text("Unit");
                        }
                        header.Cell().Element(TH).AlignCenter().Text("Qty");
                        header.Cell().Element(TH).AlignRight().Text($"Unit Rate");
                        header.Cell().Element(TH).AlignRight().Text("Amount");
                    });

                    // Data rows
                    int rowIndex = 0;
                    foreach (var item in items)
                    {
                        rowIndex++;
                        bool isAlt = rowIndex % 2 == 0;

                        table.Cell().Element(c => TD(c, isAlt))
                            .AlignCenter().Text(rowIndex.ToString());
                        
                        // Ref # cell
                        if (showRefNumber)
                        {
                            table.Cell().Element(c => TD(c, isAlt)).AlignCenter().Text(text =>
                            {
                                text.Span(item.ReferenceNumber ?? "").FontSize(7.5f);
                            });
                        }

                        // Description cell
                        table.Cell().Element(c => TD(c, isAlt)).Column(dc =>
                        {
                            dc.Item().Text(item.Description ?? "Unknown Service").FontSize(8);
                        });
                        
                        // Remarks cell
                        table.Cell().Element(c => TD(c, isAlt)).Column(dc =>
                        {
                            dc.Item().Text(item.Remarks ?? "").FontSize(8);
                        });
                        // Unit cell - show unit type and quantity (conditional)
                        if (showUnit)
                        {
                            table.Cell().Element(c => TD(c, isAlt)).AlignCenter().Text(text =>
                            {
                                if (!string.IsNullOrWhiteSpace(item.Unit) && item.UnitQty > 0)
                                {
                                    text.Span($"{item.UnitQty:G29} {item.Unit}").FontSize(7.5f);
                                }
                                else if (!string.IsNullOrWhiteSpace(item.Unit))
                                {
                                    text.Span(item.Unit).FontSize(7.5f);
                                }
                                else
                                {
                                    text.Span("-").FontSize(7.5f).FontColor(TextMuted);
                                }
                            });
                        }

                        table.Cell().Element(c => TD(c, isAlt)).AlignCenter().Text(item.Quantity.ToString());
                        table.Cell().Element(c => TD(c, isAlt)).AlignRight()
                            .Text(item.UnitPrice.ToString("N2")).FontColor(HighlightGold);
                        table.Cell().Element(c => TD(c, isAlt)).AlignRight()
                            .Text(item.LineTotal.ToString("N2")).SemiBold();
                    }

                    // Section sub-total row
                    decimal sectionTotal = items.Sum(x => x.LineTotal);
                    uint span = 4;
                    if (showUnit) span++;
                    if (showRefNumber) span++;

                    table.Cell().ColumnSpan(span)
                        .Background(BrandLight).Border(0.5f).BorderColor(Brand)
                        .PaddingHorizontal(5).PaddingVertical(4)
                        .AlignRight().DefaultTextStyle(x => x.FontSize(8.5f).FontColor(Brand))
                        .Text("Section Sub-Total  →");
                    table.Cell()
                        .Background(BrandLight).Border(0.5f).BorderColor(Brand)
                        .PaddingHorizontal(5).PaddingVertical(4)
                        .DefaultTextStyle(x => x.FontSize(8.5f).FontColor(Brand))
                        .Text("");
                    table.Cell()
                        .Background(BrandLight).Border(0.5f).BorderColor(Brand)
                        .PaddingHorizontal(5).PaddingVertical(4)
                        .AlignRight().DefaultTextStyle(x => x.Bold().FontSize(8.5f).FontColor(Brand))
                        .Text(sectionTotal.ToString("N2"));
                });
            });
        }

        // ─────────────────────────────────────────────────────────
        //  SUMMARY TABLE
        // ─────────────────────────────────────────────────────────
        void ComposeSummary(IContainer container, QuotationDto quote, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                col.Item().Background(BrandAccent).PaddingHorizontal(8).PaddingVertical(5)
                    .Text("FINANCIAL SUMMARY").Bold().FontSize(9).FontColor(Colors.White);

                col.Item().Table(table =>
                {
                    table.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn();
                        cd.ConstantColumn(90);
                    });

                    void SRow(string label, string value, bool bold = false, Color? bg = null, Color? textColor = null)
                    {
                        Func<TextStyle, TextStyle> lStyle = bold
                            ? (TextStyle x) => x.Bold().FontSize(8.5f).FontColor(textColor ?? TextDark)
                            : (TextStyle x) => x.FontSize(8.5f).FontColor(textColor ?? TextDark);

                        table.Cell()
                            .Background(bg ?? RowAlt2)
                            .Border(0.5f).BorderColor(BorderGrey)
                            .PaddingHorizontal(6).PaddingVertical(4)
                            .DefaultTextStyle(lStyle)
                            .Text(label);

                        table.Cell()
                            .Background(bg ?? RowAlt2)
                            .Border(0.5f).BorderColor(BorderGrey)
                            .PaddingHorizontal(6).PaddingVertical(4)
                            .AlignRight()
                            .DefaultTextStyle(lStyle)
                            .Text(value);
                    }

                    bool hasTaxes = quote.GSTPercentage > 0 || quote.IncomeTaxPercentage > 0 || quote.ProvincialTaxPercentage > 0;
                    
                    if (hasTaxes)
                    {
                        SRow("Sub Total (Before Taxes)", quote.SubTotal.ToString("N2"), bg: BrandLight);
                    }
                    else if (quote.Adjustment != 0)
                    {
                        SRow("Sub Total", quote.SubTotal.ToString("N2"), bg: BrandLight);
                    }

                    var amtProfile = CountryProfileHelper.Get(settings.CountryCode);
                    if (quote.GSTPercentage > 0)
                        SRow($"{amtProfile.PrimaryTaxName} @ {quote.GSTPercentage:N0}%", quote.GSTAmount.ToString("N2"));

                    if (quote.IncomeTaxPercentage > 0)
                        SRow($"Income Tax @ {quote.IncomeTaxPercentage:N0}%", quote.IncomeTaxAmount.ToString("N2"));
                        
                    if (quote.ProvincialTaxPercentage > 0)
                    {
                        string taxTypeDisplay = string.IsNullOrWhiteSpace(quote.ProvincialTaxType) ? amtProfile.SecondaryTaxName : quote.ProvincialTaxType;
                        SRow($"{taxTypeDisplay} @ {quote.ProvincialTaxPercentage:N0}%", quote.ProvincialTaxAmount.ToString("N2"));
                    }

                    if (quote.Adjustment != 0)
                        SRow("Adjustment", quote.Adjustment.ToString("N2"));

                    SRow($"GRAND TOTAL PAYABLE ({quote.Currency ?? ""})", quote.GrandTotal.ToString("N2"),
                         bold: true, bg: BrandAccent, textColor: Colors.White);
                });
            });
        }

        // ─────────────────────────────────────────────────────────
        //  TERMS & CONDITIONS + SIGNATURES
        // ─────────────────────────────────────────────────────────
        void ComposeTerms(IContainer container, QuotationDto quote, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                // Header
                col.Item().Background(BrandLight).Border(0.5f).BorderColor(Brand)
                    .PaddingHorizontal(8).PaddingVertical(5)
                    .Text("TERMS & CONDITIONS").Bold().FontSize(9).FontColor(Brand);

                col.Item().PaddingTop(4).Table(tcTerms =>
                {
                    tcTerms.ColumnsDefinition(tcd => { tcd.RelativeColumn(); tcd.RelativeColumn(); });

                    void TermBlock(string title, string[] points)
                    {
                        tcTerms.Cell().Element(tc => tc.Padding(4)).Column(bc =>
                        {
                            bc.Item().Text(title).Bold().FontSize(9f).FontColor(Brand);
                            foreach (var p in points)
                            {
                                bc.Item().PaddingTop(2).Row(r =>
                                {
                                    r.AutoItem().Text("• ").FontSize(8.5f).FontColor(Brand);
                                    r.RelativeItem().PaddingLeft(2).Text(p).FontSize(8.5f).FontColor(TextDark);
                                });
                            }
                        });
                    }

                    void DynamicTermBlock(string title, string content)
                    {
                        var lines = content.Split('\n', System.StringSplitOptions.RemoveEmptyEntries)
                                           .Select(l => l.Trim())
                                           .Where(l => l.Length > 0)
                                           .ToArray();
                        
                        if (lines.Length > 0)
                        {
                            TermBlock(title, lines);
                        }
                    }

                    // Try to parse dynamic T&C
                    FieldZenPro.Domain.Entities.System.TermsAndConditionsTemplate dynamicTc = null;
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
                        void RenderCustomBlock(string title, string content)
                        {
                            if (!string.IsNullOrWhiteSpace(content))
                            {
                                DynamicTermBlock(title, content.Trim());
                            }
                        }

                        RenderCustomBlock("Payment & Tax", dynamicTc.PaymentAndTax);
                        RenderCustomBlock("Delivery", dynamicTc.Delivery);
                        RenderCustomBlock("Warranty", dynamicTc.Warranty);
                        RenderCustomBlock("Validity & Transportation", dynamicTc.ValidityAndTransportation);
                        RenderCustomBlock("Purchase Order", dynamicTc.PurchaseOrder);
                        RenderCustomBlock("General", dynamicTc.General);
                    }
                    else
                    {
                        // Fallback to legacy hardcoded T&C (localized by tenant country)
                        var tcProfile = CountryProfileHelper.Get(settings.CountryCode);
                        TermBlock("Payment & Tax", new[]
                        {
                            "Prices are on actual basis.",
                            $"{tcProfile.PrimaryTaxName} shown separately on supply rates where applicable.",
                            "Service tax shown separately on installation.",
                            $"Currency: {quote.Currency}.",
                            "30% Advance | 60% on Order Confirmation | 10% on Completion.",
                            "100% Advance after Order & advance Payment confirmation."
                        });

                        TermBlock("Delivery", new[]
                        {
                            tcProfile.DeliveryTermsLine,
                            "Delivery: 8-12 working weeks after order confirmation."
                        });

                        TermBlock("Warranty", new[]
                        {
                            "12-month warranty from date of purchase against defective parts.",
                            "Does not cover consumables, wear & tear.",
                            "Does not cover misuse, incorrect installation, or natural disasters.",
                            "Does not cover chemical cleaning damage."
                        });

                        TermBlock("Validity & Transportation", new[]
                        {
                            "Quotation validity: 20 days.",
                            "Prices may be adjusted if exchange rate varies > +1%.",
                            "Equipment prices are ex-works; further transport is client scope.",
                            "Site power, travel & accommodation are client scope."
                        });

                        TermBlock("Purchase Order", new[]
                        {
                            "Cancellation after PO: 30% of item value charged.",
                            "Partial purchases are not accepted.",
                            "PO must reference our Quotation Number."
                        });

                        TermBlock("General", new[]
                        {
                            "LOI must be shared before PO if quotation is awarded.",
                            tcProfile.GoverningLawLine
                        });
                    }
                });

                // Signature row
                col.Item().EnsureSpace().PaddingTop(30).Border(0.5f).BorderColor(BorderGrey).Padding(10).Row(row =>
                {
                    void SigBlock(string role, string? name, string? title, string? phone, string? email)
                    {
                        row.RelativeItem().Column(c =>
                        {
                            c.Item().Text(role).Bold().FontSize(7.5f).FontColor(Brand);
                            c.Item().PaddingTop(18).LineHorizontal(0.5f).LineColor(BorderGrey);
                            if (!string.IsNullOrWhiteSpace(name))
                            {
                                c.Item().PaddingTop(3).Text(name).SemiBold().FontSize(8.5f);
                            }
                            if (!string.IsNullOrWhiteSpace(title))
                            {
                                c.Item().Text(title).FontSize(7.5f).FontColor(TextMuted);
                            }
                            if (!string.IsNullOrWhiteSpace(phone))
                            {
                                c.Item().Text(phone).FontSize(7.5f).FontColor(TextMuted);
                            }
                            if (!string.IsNullOrWhiteSpace(email))
                            {
                                c.Item().Text(email).FontSize(7f).FontColor(BrandAccent);
                            }
                        });
                    }

                    var approverName = !string.IsNullOrWhiteSpace(settings.EstimationSignatoryName)
                        ? settings.EstimationSignatoryName
                        : settings.SignatoryName;
                    var approverTitle = !string.IsNullOrWhiteSpace(settings.EstimationSignatoryTitle)
                        ? settings.EstimationSignatoryTitle
                        : settings.SignatoryTitle;
                    var approverPhone = !string.IsNullOrWhiteSpace(settings.EstimationSignatoryPhone)
                        ? settings.EstimationSignatoryPhone
                        : settings.SignatoryPhone;
                    var approverEmail = !string.IsNullOrWhiteSpace(settings.EstimationSignatoryEmail)
                        ? settings.EstimationSignatoryEmail
                        : settings.SignatoryEmail;

                    SigBlock("Approved By:", approverName, approverTitle, approverPhone, approverEmail);

                    if (quote.ShowStamp && settings.UseLegacyStaticLetterhead)
                    {
                        var stampPath = Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", "images", "stamp.png");
                        if (File.Exists(stampPath))
                        {
                            row.ConstantItem(100).PaddingHorizontal(15).AlignCenter().AlignMiddle().Image(stampPath).FitArea();
                        }
                        else
                        {
                            row.ConstantItem(30);
                        }
                    }
                    else
                    {
                        row.ConstantItem(30);
                    }

                    var prepName = string.IsNullOrWhiteSpace(quote.PreparedByName) ? "System Generated" : quote.PreparedByName;
                    var prepTitle = string.IsNullOrWhiteSpace(quote.PreparedByDesignation) ? "" : quote.PreparedByDesignation;
                    var prepEmail = string.IsNullOrWhiteSpace(quote.PreparedByEmail) ? "" : quote.PreparedByEmail;

                    SigBlock("Prepared By:", prepName, prepTitle, "", prepEmail);
                });
            });
        }

        // ─────────────────────────────────────────────────────────
        //  FOOTER — Expanded with company info, image, and page number below
        // ─────────────────────────────────────────────────────────
        void ComposeFooter(IContainer container, string footerImagePath, TenantSettingsDto settings)
        {
            container.Column(col =>
            {
                if (settings.UseLegacyStaticLetterhead && !string.IsNullOrEmpty(footerImagePath) && File.Exists(footerImagePath))
                {
                    col.Item().PaddingTop(2).Image(footerImagePath).FitWidth();
                }
                else if (!string.IsNullOrWhiteSpace(settings.LegalName) ||
                         !string.IsNullOrWhiteSpace(settings.HeadOfficeAddress) ||
                         !string.IsNullOrWhiteSpace(settings.NtnNumber) ||
                         !string.IsNullOrWhiteSpace(settings.StrnNumber) ||
                         !string.IsNullOrWhiteSpace(settings.Phone) ||
                         !string.IsNullOrWhiteSpace(settings.SupportEmail) ||
                         !string.IsNullOrWhiteSpace(settings.Website))
                {
                    // Top separator
                    col.Item().LineHorizontal(1f).LineColor(Brand);

                    col.Item().PaddingTop(4).PaddingBottom(2).Row(row =>
                    {
                        row.RelativeItem(2).Column(c =>
                        {
                            if (!string.IsNullOrWhiteSpace(settings.LegalName))
                            {
                                c.Item().Text(settings.LegalName)
                                    .Bold().FontSize(7f).FontColor(Brand);
                            }
                            if (!string.IsNullOrWhiteSpace(settings.HeadOfficeAddress))
                            {
                                c.Item().Text(settings.HeadOfficeAddress)
                                    .FontSize(6f).FontColor(TextMuted);
                            }
                            var taxParts = new List<string>();
                            var footProfile = CountryProfileHelper.Get(settings.CountryCode);
                            if (!string.IsNullOrWhiteSpace(settings.NtnNumber)) taxParts.Add($"{footProfile.PrimaryTaxIdShort}: {settings.NtnNumber}");
                            if (!string.IsNullOrWhiteSpace(settings.StrnNumber)) taxParts.Add($"{footProfile.SecondaryTaxIdShort}: {settings.StrnNumber}");
                            if (taxParts.Count > 0)
                            {
                                c.Item().Text(string.Join("  |  ", taxParts))
                                    .FontSize(6f).FontColor(TextMuted);
                            }
                        });

                        row.RelativeItem(2).AlignCenter().Column(c =>
                        {
                            var phoneParts = new List<string>();
                            if (!string.IsNullOrWhiteSpace(settings.Phone)) phoneParts.Add($"Phone: {settings.Phone}");
                            if (!string.IsNullOrWhiteSpace(settings.SecondaryPhone)) phoneParts.Add($"Alt: {settings.SecondaryPhone}");
                            if (phoneParts.Count > 0)
                            {
                                c.Item().AlignCenter().Text(string.Join("  |  ", phoneParts))
                                    .FontSize(6f).FontColor(TextMuted);
                            }

                            var webParts = new List<string>();
                            if (!string.IsNullOrWhiteSpace(settings.SupportEmail)) webParts.Add($"Email: {settings.SupportEmail}");
                            if (!string.IsNullOrWhiteSpace(settings.Website)) webParts.Add($"Web: {settings.Website}");
                            if (webParts.Count > 0)
                            {
                                c.Item().AlignCenter().Text(string.Join("  |  ", webParts))
                                    .FontSize(6f).FontColor(TextMuted);
                            }
                        });
                    });
                }

                // Bottom separator line
                col.Item().LineHorizontal(0.5f).LineColor(BorderGrey);

                // Page number — below the footer
                col.Item().PaddingTop(2).AlignCenter().Text(x =>
                {
                    x.Span("Page ").FontSize(7f).FontColor(TextMuted);
                    x.CurrentPageNumber().FontSize(7f).FontColor(TextMuted);
                    x.Span(" of ").FontSize(7f).FontColor(TextMuted);
                    x.TotalPages().FontSize(7f).FontColor(TextMuted);
                });
            });
        }

        // ─────────────────────────────────────────────────────────
        //  CELL STYLE HELPERS
        // ─────────────────────────────────────────────────────────
        static IContainer TH(IContainer c) =>
            c.Background(Brand)
             .Border(0.5f).BorderColor(Colors.White)
             .PaddingHorizontal(5).PaddingVertical(4)
             .DefaultTextStyle(x => x.Bold().FontColor(Colors.White).FontSize(7.5f));

        static IContainer TD(IContainer c, bool alt) =>
            c.Background(alt ? RowAlt : RowAlt2)
             .BorderBottom(0.4f).BorderColor(BorderGrey)
             .PaddingHorizontal(4).PaddingVertical(4)
             .DefaultTextStyle(x => x.FontSize(8f));

        // Note: STD style applied inline (no static factory — avoids Container() missing context)
    }
}