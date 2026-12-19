using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.DTOs.SalesInvoices;
using FieldZenPro.Application.Interfaces;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using System.Collections.Generic;
using System.IO;

namespace FieldZenPro.Infrastructure.Services
{
    public class SalesInvoicePdfService : ISalesInvoicePdfService
    {
        private const string BrandHex = "#0a509f";
        private const string BrandLightHex = "#eef4fa";
        private const string HeaderHex = "#d6e5f3";
        private static readonly Color Brand = Color.FromHex(BrandHex);
        private static readonly Color BrandLight = Color.FromHex(BrandLightHex);
        private static readonly Color HeaderBg = Color.FromHex(HeaderHex);
        private static readonly Color TextDark = Colors.Black;

        private readonly ITenantBrandingService? _branding;

        public SalesInvoicePdfService(ITenantBrandingService? branding = null)
        {
            _branding = branding;
        }

        public byte[] GeneratePdf(SalesInvoiceDto invoice, TenantSettingsDto? settings = null)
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
                    page.MarginHorizontal(35);
                    page.MarginTop(25);
                    page.MarginBottom(25);
                    page.DefaultTextStyle(x => x.FontFamily(Fonts.Arial).FontSize(9).FontColor(TextDark));

                    page.Header().Element(c => ComposeHeader(c, headerImagePath, settings));
                    page.Content().Element(c => ComposeContent(c, invoice, settings));
                    page.Footer().Element(c => ComposeFooter(c, footerImagePath, settings));
                });
            });

            return document.GeneratePdf();
        }

        private void ComposeHeader(IContainer container, string imagePath, TenantSettingsDto settings)
        {
            if (settings.UseLegacyStaticLetterhead && !string.IsNullOrEmpty(imagePath) && File.Exists(imagePath))
            {
                container.AlignCenter().Height(70).Image(imagePath).FitArea();
            }
            else if (!string.IsNullOrWhiteSpace(settings.LegalName) || !string.IsNullOrWhiteSpace(settings.DisplayName))
            {
                var companyTitle = !string.IsNullOrWhiteSpace(settings.LegalName) ? settings.LegalName : settings.DisplayName;
                container.Padding(8).Background(Brand).Column(c =>
                {
                    c.Item().Text(companyTitle).Bold().FontSize(14).FontColor(Colors.White);
                    if (!string.IsNullOrWhiteSpace(settings.Tagline))
                    {
                        c.Item().Text(settings.Tagline).FontSize(8).FontColor(Colors.White);
                    }
                });
            }
        }

        private void ComposeFooter(IContainer container, string imagePath, TenantSettingsDto settings)
        {
            if (settings.UseLegacyStaticLetterhead && !string.IsNullOrEmpty(imagePath) && File.Exists(imagePath))
            {
                container.AlignCenter().Height(60).Image(imagePath).FitArea();
            }
            else if (!string.IsNullOrWhiteSpace(settings.LegalName) ||
                     !string.IsNullOrWhiteSpace(settings.HeadOfficeAddress) ||
                     !string.IsNullOrWhiteSpace(settings.Phone) ||
                     !string.IsNullOrWhiteSpace(settings.SupportEmail) ||
                     !string.IsNullOrWhiteSpace(settings.Website))
            {
                container.Column(col =>
                {
                    col.Item().LineHorizontal(1f).LineColor(Brand);
                    col.Item().PaddingTop(3).Row(row =>
                    {
                        row.RelativeItem(2).Column(c =>
                        {
                            if (!string.IsNullOrWhiteSpace(settings.LegalName))
                                c.Item().Text(settings.LegalName).Bold().FontSize(7.5f).FontColor(Brand);
                            if (!string.IsNullOrWhiteSpace(settings.HeadOfficeAddress))
                                c.Item().Text(settings.HeadOfficeAddress).FontSize(6.5f);
                        });
                        row.RelativeItem(2).AlignRight().Column(c =>
                        {
                            var contact = new List<string>();
                            if (!string.IsNullOrWhiteSpace(settings.Phone)) contact.Add(settings.Phone);
                            if (!string.IsNullOrWhiteSpace(settings.SupportEmail)) contact.Add(settings.SupportEmail);
                            if (contact.Count > 0) c.Item().AlignRight().Text(string.Join(" | ", contact)).FontSize(6.5f);
                            if (!string.IsNullOrWhiteSpace(settings.Website))
                                c.Item().AlignRight().Text(settings.Website).FontSize(6.5f);
                        });
                    });
                });
            }
        }

        private void ComposeContent(IContainer container, SalesInvoiceDto invoice, TenantSettingsDto settings)
        {
            container.PaddingTop(15).Column(col =>
            {
                // Invoice Title
                col.Item().Border(1).BorderColor(Colors.Black).AlignCenter().Padding(4)
                    .Text(invoice.InvoiceType).Bold().FontSize(14);

                // Meta Info Box (Table)
                col.Item().Table(table =>
                {
                    table.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn(3); // Left Side
                        cd.RelativeColumn(2); // Right Side
                    });

                    void TCell(IContainer c, string text, bool bold = false)
                    {
                        var cell = c.Border(1).BorderColor(Colors.Black).PaddingHorizontal(4).PaddingVertical(2);
                        if (bold) cell.Text(text).Bold();
                        else cell.Text(text);
                    }

                    // Row 1
                    table.Cell().Element(c => TCell(c, "To,", true));
                    table.Cell().Element(c => TCell(c, $"Invoice Num: {invoice.InvoiceNumber}", true));
                    
                    // Row 2
                    table.Cell().Element(c => TCell(c, invoice.ContactPerson, true));
                    table.Cell().Element(c => TCell(c, "", true)); // blank right? Actually PO Ref is next

                    // Row 3
                    table.Cell().Element(c => TCell(c, invoice.CustomerName, true));
                    table.Cell().Element(c => TCell(c, $"PO Ref: {invoice.PoRef}", true));

                    // Row 4
                    var taxProfile = FieldZenPro.Application.Common.CountryProfileHelper.Get(settings.CountryCode);
                    string siteStr = invoice.SiteName;
                    if (!string.IsNullOrWhiteSpace(invoice.SiteNtn))
                        siteStr += $" {taxProfile.PrimaryTaxIdShort}: {invoice.SiteNtn}";
                    table.Cell().Element(c => TCell(c, siteStr));
                    table.Cell().Element(c => TCell(c, $"Company {taxProfile.PrimaryTaxIdShort} Ref: {invoice.CompanyNtnRef}", true));

                    // Row 5
                    table.Cell().Element(c => TCell(c, $"Project: {invoice.ProjectName}"));
                    table.Cell().Element(c => TCell(c, $"Dated: {invoice.InvoiceDate:d-M-yyyy}", true));

                    // Row 6
                    table.Cell().Element(c => TCell(c, $"Scope Of Work: {invoice.ScopeOfWork}"));
                    table.Cell().Element(c => TCell(c, $"SES Ref: {invoice.SesRef}", true));
                });

                // Items Table
                col.Item().PaddingTop(10).Table(table =>
                {
                    table.ColumnsDefinition(cd =>
                    {
                        cd.ConstantColumn(40);  // S.Num
                        cd.RelativeColumn();    // Item Description
                        cd.ConstantColumn(80);  // Item Reference Number
                        cd.ConstantColumn(40);  // QTY
                        cd.ConstantColumn(40);  // UNIT
                        cd.ConstantColumn(80);  // Rate
                        cd.ConstantColumn(90);  // Amount
                    });

                    void HCell(IContainer c, string text)
                    {
                        c.Border(1).BorderColor(Colors.Black).Background(HeaderBg).AlignCenter().PaddingVertical(2).Text(text).Bold().FontSize(8.5f);
                    }

                    table.Cell().Element(c => HCell(c, "S.Num"));
                    table.Cell().Element(c => HCell(c, "Item Description"));
                    table.Cell().Element(c => HCell(c, "Item Reference\nNumber"));
                    table.Cell().Element(c => HCell(c, "QTY"));
                    table.Cell().Element(c => HCell(c, "UNIT"));
                    table.Cell().Element(c => HCell(c, "Rate"));
                    table.Cell().Element(c => HCell(c, "Amount"));

                    foreach (var item in invoice.Items)
                    {
                        void DCell(IContainer c, string text, bool alignRight = false, bool alignCenter = false)
                        {
                            var cell = c.BorderVertical(1).BorderBottom(1).BorderColor(Colors.Black).PaddingHorizontal(4).PaddingVertical(3);
                            if (alignRight) cell.AlignRight().Text(text);
                            else if (alignCenter) cell.AlignCenter().Text(text);
                            else cell.Text(text);
                        }

                        table.Cell().Element(c => { DCell(c, item.SNo.ToString(), false, true); });
                        table.Cell().Element(c => { DCell(c, item.Description); });
                        table.Cell().Element(c => { DCell(c, item.ItemReferenceNumber, false, true); });
                        table.Cell().Element(c => { DCell(c, item.Quantity.ToString("0.##"), false, true); });
                        table.Cell().Element(c => { DCell(c, item.Unit, false, true); });
                        table.Cell().Element(c => { DCell(c, item.Rate.ToString("N2"), true); });
                        table.Cell().Element(c => { DCell(c, item.Amount.ToString("N2"), true); });
                    }

                    // Footer Totals
                    void FCell(IContainer c, string text, bool isValue = false, bool isGrand = false)
                    {
                        var cell = c.Border(1).BorderColor(Colors.Black).Background(isGrand ? "#bfbfbf" : "#d9d9d9").PaddingHorizontal(4).PaddingVertical(3);
                        if (isValue) cell.AlignRight().Text(text).Bold();
                        else cell.AlignCenter().Text(text).Bold();
                    }

                    table.Cell().ColumnSpan(5).Element(c => FCell(c, "Sub Total"));
                    table.Cell().ColumnSpan(2).Element(c => FCell(c, invoice.SubTotal.ToString("N2"), true));

                    var taxProfileForTotals = FieldZenPro.Application.Common.CountryProfileHelper.Get(settings.CountryCode);
                    string taxLabel = invoice.InvoiceType == "Service Tax Invoice" ? "Add SST" : $"Add {taxProfileForTotals.PrimaryTaxName}";
                    table.Cell().ColumnSpan(5).Element(c => FCell(c, $"{taxLabel} {invoice.GstPercentage:0.##}%"));
                    table.Cell().ColumnSpan(2).Element(c => FCell(c, invoice.GstAmount.ToString("N2"), true));

                    table.Cell().ColumnSpan(5).Element(c => FCell(c, "Grand Total", false, true));
                    table.Cell().ColumnSpan(2).Element(c => FCell(c, invoice.GrandTotal.ToString("N2"), true, true));
                });

                // Amount in Words
                col.Item().Border(1).BorderTop(0).BorderColor(Colors.Black).Padding(4)
                    .Text(t => 
                    {
                        t.Span("AMOUNT IN WORDS: ").Bold();
                        t.Span(invoice.AmountInWords + "/=").Bold();
                    });

                // Bank details & Signature
                bool hasPrimaryBank = !string.IsNullOrWhiteSpace(settings.PrimaryBankIban) ||
                                      !string.IsNullOrWhiteSpace(settings.PrimaryBankName);
                bool hasSecondaryBank = !string.IsNullOrWhiteSpace(settings.SecondaryBankIban) ||
                                        !string.IsNullOrWhiteSpace(settings.SecondaryBankName);

                col.Item().PaddingTop(20).Row(row =>
                {
                    row.RelativeItem().Column(c =>
                    {
                        if (hasPrimaryBank)
                        {
                            c.Item().Text("Account Details:").Bold().FontSize(8);
                            if (!string.IsNullOrWhiteSpace(settings.PrimaryBankIban))
                                c.Item().Text(t => { t.Span("IBAN: ").Bold().FontSize(8); t.Span(settings.PrimaryBankIban).Bold().FontSize(8).Underline(); });
                            var primaryTitle = !string.IsNullOrWhiteSpace(settings.PrimaryBankAccountTitle)
                                ? settings.PrimaryBankAccountTitle
                                : settings.LegalName;
                            if (!string.IsNullOrWhiteSpace(primaryTitle))
                                c.Item().Text(primaryTitle).Bold().FontSize(8);
                            if (!string.IsNullOrWhiteSpace(settings.PrimaryBankName))
                                c.Item().Text(settings.PrimaryBankName).Bold().FontSize(8);
                        }

                        c.Item().PaddingTop(hasPrimaryBank ? 25 : 5).Text("Issued By:").Bold().FontSize(8);
                        if (!string.IsNullOrWhiteSpace(settings.InvoiceIssuerName))
                        {
                            c.Item().Text(settings.InvoiceIssuerName).Bold().FontSize(8);
                        }
                        else
                        {
                            c.Item().PaddingTop(14).Width(150).LineHorizontal(0.5f).LineColor(Colors.Grey.Medium);
                        }
                        if (!string.IsNullOrWhiteSpace(settings.LegalName))
                            c.Item().Text(settings.LegalName).Bold().FontSize(8);
                        if (!string.IsNullOrWhiteSpace(settings.InvoiceIssuerEmail))
                            c.Item().Text(settings.InvoiceIssuerEmail).Bold().FontSize(8).Underline();
                    });

                    if (hasSecondaryBank)
                    {
                        row.RelativeItem().Column(c =>
                        {
                            c.Item().Text("Account Details:").Bold().FontSize(8);
                            if (!string.IsNullOrWhiteSpace(settings.SecondaryBankIban))
                                c.Item().Text(t => { t.Span("IBAN: ").Bold().FontSize(8); t.Span(settings.SecondaryBankIban).Bold().FontSize(8); });
                            var secondaryTitle = !string.IsNullOrWhiteSpace(settings.SecondaryBankAccountTitle)
                                ? settings.SecondaryBankAccountTitle
                                : settings.LegalName;
                            if (!string.IsNullOrWhiteSpace(secondaryTitle))
                                c.Item().Text(secondaryTitle).Bold().FontSize(8);
                            if (!string.IsNullOrWhiteSpace(settings.SecondaryBankName))
                                c.Item().Text(settings.SecondaryBankName).Bold().FontSize(8);
                        });
                    }
                    else
                    {
                        row.RelativeItem();
                    }
                });
            });
        }
    }
}
