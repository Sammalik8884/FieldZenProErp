using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs.AI;
using FieldZenPro.Application.DTOs.Quotations;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities.AI;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Roles;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Infrastructure.AI
{
    public class BoqQuoteCreationOptions
    {
        public int? CustomerId { get; set; }
        public string? CustomerName { get; set; }
        public int? SiteId { get; set; }
        public string? QuoteHeadline { get; set; }
        public string? BoqReferenceNumber { get; set; }
        public string? ProjectCode { get; set; }
        public decimal? GstPercentage { get; set; }
    }

    public class ZenQuoteLineInput
    {
        public string? ReferenceNumber { get; set; }
        public string Description { get; set; } = string.Empty;
        public string Unit { get; set; } = "Nos";
        public int Quantity { get; set; } = 1;
        public int? ProductId { get; set; }
        public decimal? ExplicitUnitPrice { get; set; }
        public string? RequestedItemType { get; set; }
    }

    public class ZenQuotePreviewResult
    {
        public string Currency { get; set; } = "PKR";
        public decimal ExchangeRate { get; set; } = 300m;
        public decimal GstPercentage { get; set; } = 18m;
        public int TotalLines { get; set; }
        public int HistoricalMatchedCount { get; set; }
        public int CatalogMatchedCount { get; set; }
        public int UnmatchedCount { get; set; }
        public List<string> UnmatchedItems { get; set; } = new();
        public List<BoqMatchedItemDto> Items { get; set; } = new();
    }

    public interface IBoqToQuoteService
    {
        Task<BoqToQuoteResultDto> GenerateFromFileAsync(
            byte[] fileBytes,
            string fileName,
            string? contentType,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default);

        Task<BoqToQuoteResultDto> GenerateFromTextAsync(
            string boqText,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default);

        Task<ZenQuotePreviewResult> PreviewStructuredLinesAsync(
            IReadOnlyList<ZenQuoteLineInput> lines,
            int? customerId,
            string? customerName,
            CancellationToken ct = default);

        Task<BoqToQuoteResultDto> GenerateFromStructuredLinesAsync(
            IReadOnlyList<ZenQuoteLineInput> lines,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default);
    }

    public class BoqToQuoteService : IBoqToQuoteService
    {
        public const string MissingItemRemarkTag = "[NOT IN DATABASE — ENTER PRICE]";

        private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
        {
            "the", "and", "for", "with", "from", "into", "that", "this", "supply",
            "installation", "testing", "commissioning", "complete", "all", "respect",
            "per", "including", "type", "make", "model", "approved", "equivalent",
            "brand", "by", "my", "tech", "mytech", "part", "no", "number", "item", "code",
            "nos", "pcs", "set", "sets", "lot", "mtr", "meters", "rft", "unit", "qty"
        };

        private static readonly (string GroupA, string GroupB)[] ConflictingTransducerPairs =
        {
            ("smoke", "heat"),
            ("smoke", "flame"),
            ("heat", "flame"),
            ("beam", "photoelectric"),
            ("siren", "bell"),
            ("gate", "butterfly"),
            ("gate", "check"),
            ("butterfly", "check"),
            ("co2", "dcp"),
            ("co2", "foam"),
            ("dcp", "foam")
        };

        private static readonly HashSet<string> KnownImportedBrands = new(StringComparer.OrdinalIgnoreCase)
        {
            "FIKE", "LIFECO", "NOTIFIER", "SIMPLEX", "HOCHIKI", "APOLLO", "SYSTEM SENSOR",
            "KIDDE", "ANSUL", "TYCO", "VIKING", "HONEYWELL", "SIEMENS", "BOSCH", "EATON",
            "COOPER", "ZETA", "C-TEC", "CTEC", "CONTEXT PLUS", "MORLEY", "GENT", "NAFFCO",
            "BRISTOL", "POTTER", "FENWAL", "JANUS", "CHEMETRON", "MIRCOM", "SECUTRON",
            "EDWARDS", "EST", "SHIELD", "TELETEK", "UNIPOS", "INIM", "DETNOV", "KILSEN",
            "ARITECH", "MAVILI", "MAXLOGIC", "GFE", "GLOBAL FIRE", "VESDA", "XTRALIS",
            "WHEELOCK", "FARADAY", "GAMEWELL", "PROTECTOWIRE", "FIRECLASS", "SENSITRON"
        };

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantPermissionService _permissions;
        private readonly ITenantBrandingService _branding;
        private readonly IQuotationService _quotationService;
        private readonly IChatModelProviderFactory _providerFactory;

        public BoqToQuoteService(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            ITenantPermissionService permissions,
            ITenantBrandingService branding,
            IQuotationService quotationService,
            IChatModelProviderFactory providerFactory)
        {
            _db = db;
            _currentUser = currentUser;
            _permissions = permissions;
            _branding = branding;
            _quotationService = quotationService;
            _providerFactory = providerFactory;
        }

        /// <summary>
        /// Exact C# mirror of frontend quotationMath.ts formatCatalogProductQuoteName(product)
        /// so auto-filled product names in Zen AI Draft Quotations match Custom Quote Generation 100%.
        /// </summary>
        public static string FormatCatalogProductQuoteName(string? name, string? brand, string? itemCode)
        {
            var cleanName = (name ?? string.Empty).Trim();
            var cleanBrand = (brand ?? string.Empty).Trim();
            var cleanCode = (itemCode ?? string.Empty).Trim();

            var brandSuffix = !string.IsNullOrEmpty(cleanBrand)
                ? $" Brand: {cleanBrand} (by MY TECH)"
                : string.Empty;
            var partLabel = string.Equals(cleanBrand, "FIKE", StringComparison.OrdinalIgnoreCase)
                ? "Part No"
                : "Model No";
            var partSuffix = !string.IsNullOrEmpty(cleanCode) &&
                             !cleanName.Contains(cleanCode, StringComparison.OrdinalIgnoreCase)
                ? $" ({partLabel}: {cleanCode})"
                : string.Empty;

            return cleanName + partSuffix + brandSuffix;
        }

        public static bool IsImportedBrandOrCategory(string? brand, string? categoryName, string? description = null)
        {
            if (!string.IsNullOrWhiteSpace(brand))
            {
                var cleanBrand = brand.Trim();
                if (KnownImportedBrands.Contains(cleanBrand))
                    return true;
                foreach (var kb in KnownImportedBrands)
                {
                    if (cleanBrand.Contains(kb, StringComparison.OrdinalIgnoreCase))
                        return true;
                }
            }

            if (!string.IsNullOrWhiteSpace(categoryName))
            {
                if (categoryName.Contains("imported", StringComparison.OrdinalIgnoreCase) ||
                    categoryName.Contains("foreign", StringComparison.OrdinalIgnoreCase) ||
                    categoryName.Contains("usd", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }

            if (!string.IsNullOrWhiteSpace(description) &&
                Regex.IsMatch(description, @"\b(imported|ex-uk|ex-usa|ul/fm|ul listed)\b", RegexOptions.IgnoreCase))
            {
                return true;
            }

            return false;
        }

        public async Task<BoqToQuoteResultDto> GenerateFromFileAsync(
            byte[] fileBytes,
            string fileName,
            string? contentType,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default)
        {
            var tenantId = await RequireQuotationAccessAsync();
            if (fileBytes == null || fileBytes.Length == 0)
                throw new ArgumentException("Uploaded BOQ file is empty.");

            var ext = (Path.GetExtension(fileName ?? string.Empty) ?? string.Empty).Trim().ToLowerInvariant();
            List<BoqExtractedLine> extractedLines;

            if (ext == ".xlsx")
            {
                extractedLines = ExtractFromExcel(fileBytes);
            }
            else if (ext == ".csv" || ext == ".txt")
            {
                var text = Encoding.UTF8.GetString(fileBytes);
                extractedLines = BoqTextParser.ParseTextLines(text);
            }
            else if (ext is ".pdf" or ".png" or ".jpg" or ".jpeg" or ".webp")
            {
                var aiOptions = _providerFactory.GetOptions();
                if (!aiOptions.IsConfigured)
                    throw new AiNotConfiguredException("Zen AI provider is not configured for PDF/image BOQ extraction. Upload an Excel (.xlsx) or CSV BOQ, or configure AI:ApiKey.");

                await CheckAndIncrementMediaQuotaAsync(tenantId, ct);

                var mime = ResolveMimeType(ext, contentType);
                var provider = _providerFactory.GetProvider();
                extractedLines = await provider.ExtractBoqLinesFromMediaAsync(fileBytes, mime, fileName ?? $"boq{ext}", ct);
            }
            else
            {
                throw new ArgumentException($"Unsupported BOQ file extension '{ext}'. Supported formats: .xlsx, .csv, .txt, .pdf, .png, .jpg, .jpeg, .webp.");
            }

            if (string.IsNullOrWhiteSpace(options.QuoteHeadline) && !string.IsNullOrWhiteSpace(fileName))
            {
                var stem = Path.GetFileNameWithoutExtension(fileName).Trim();
                if (!string.IsNullOrWhiteSpace(stem))
                    options.QuoteHeadline = $"BOQ Quotation — {stem}";
            }

            var structured = extractedLines.Select(l => new ZenQuoteLineInput
            {
                ReferenceNumber = l.ReferenceNumber,
                Description = l.Description,
                Unit = l.Unit,
                Quantity = l.Quantity,
                RequestedItemType = l.SectionItemTypeHint
            }).ToList();

            return await MatchAndCreateDraftQuoteInternalAsync(tenantId, structured, options, ct);
        }

        public async Task<BoqToQuoteResultDto> GenerateFromTextAsync(
            string boqText,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default)
        {
            var tenantId = await RequireQuotationAccessAsync();
            if (string.IsNullOrWhiteSpace(boqText))
                throw new ArgumentException("boqText is required.");

            var extractedLines = BoqTextParser.ParseTextLines(boqText);
            var structured = extractedLines.Select(l => new ZenQuoteLineInput
            {
                ReferenceNumber = l.ReferenceNumber,
                Description = l.Description,
                Unit = l.Unit,
                Quantity = l.Quantity,
                RequestedItemType = l.SectionItemTypeHint
            }).ToList();

            return await MatchAndCreateDraftQuoteInternalAsync(tenantId, structured, options, ct);
        }

        public async Task<ZenQuotePreviewResult> PreviewStructuredLinesAsync(
            IReadOnlyList<ZenQuoteLineInput> lines,
            int? customerId,
            string? customerName,
            CancellationToken ct = default)
        {
            var tenantId = await RequireQuotationAccessAsync();
            var validLines = (lines ?? Array.Empty<ZenQuoteLineInput>())
                .Where(l => !string.IsNullOrWhiteSpace(l.Description) && l.Quantity > 0)
                .ToList();

            var pricing = await LoadQuotationPricingDefaultsAsync(tenantId, null, ct);
            int? resolvedCustId = await TryFindExistingCustomerIdAsync(tenantId, customerId, customerName, ct);

            var plan = await BuildMatchingPlanAsync(tenantId, validLines, resolvedCustId, pricing, ct);

            var previewItems = new List<BoqMatchedItemDto>(plan.LineDecisions.Count);
            for (int i = 0; i < plan.LineDecisions.Count; i++)
            {
                var dec = plan.LineDecisions[i];
                var dto = plan.CreateItems[i];
                decimal unitPrice = dec.ExpectedUnitPrice;
                previewItems.Add(new BoqMatchedItemDto
                {
                    LineNumber = i + 1,
                    ReferenceNumber = dec.Input.ReferenceNumber,
                    Description = dec.Input.Description,
                    BoqDescription = dec.Input.Description,
                    MatchedDescription = dec.MatchedDescription,
                    Unit = string.IsNullOrWhiteSpace(dto.Unit) ? "Nos" : dto.Unit,
                    Quantity = dto.Quantity,
                    UnitPrice = unitPrice,
                    LineTotal = unitPrice * dto.Quantity,
                    MatchSource = dec.MatchSource,
                    Confidence = dec.Confidence,
                    ConfidencePercent = dec.ConfidencePercent,
                    ProductId = dec.ProductId,
                    ItemType = dec.ItemType,
                    SourceReference = dec.SourceReference,
                    Remarks = dec.Remarks,
                    IsMissingFromCatalog = dec.IsMissingFromCatalog
                });
            }

            return new ZenQuotePreviewResult
            {
                Currency = pricing.Currency,
                ExchangeRate = pricing.ExchangeRate,
                GstPercentage = pricing.GstPercentage,
                TotalLines = previewItems.Count,
                HistoricalMatchedCount = plan.HistoricalMatchedCount,
                CatalogMatchedCount = plan.CatalogMatchedCount,
                UnmatchedCount = plan.UnmatchedCount,
                UnmatchedItems = plan.UnmatchedItems,
                Items = previewItems
            };
        }

        public async Task<BoqToQuoteResultDto> GenerateFromStructuredLinesAsync(
            IReadOnlyList<ZenQuoteLineInput> lines,
            BoqQuoteCreationOptions options,
            CancellationToken ct = default)
        {
            var tenantId = await RequireQuotationAccessAsync();
            return await MatchAndCreateDraftQuoteInternalAsync(tenantId, lines, options ?? new BoqQuoteCreationOptions(), ct);
        }

        // ── 1. EXCEL (.XLSX) EXTRACTION VIA CLOSEDXML ────────────────────────────

        public static List<BoqExtractedLine> ExtractFromExcel(byte[] xlsxBytes)
        {
            var results = new List<BoqExtractedLine>();
            using var ms = new MemoryStream(xlsxBytes);
            using var workbook = new XLWorkbook(ms);

            foreach (var ws in workbook.Worksheets)
            {
                var used = ws.RangeUsed();
                if (used == null) continue;

                int firstRow = used.FirstRow().RowNumber();
                int lastRow = used.LastRow().RowNumber();
                int firstCol = used.FirstColumn().ColumnNumber();
                int lastCol = Math.Min(used.LastColumn().ColumnNumber(), firstCol + 30);

                int? detectedHeaderRow = null;
                int descColOffset = -1;
                int qtyColOffset = -1;
                int? refColOffset = null;
                int? unitColOffset = null;

                int maxHeaderScanRow = Math.Min(lastRow, firstRow + 25);
                for (int r = firstRow; r <= maxHeaderScanRow; r++)
                {
                    var rowCells = new List<string>(lastCol - firstCol + 1);
                    for (int c = firstCol; c <= lastCol; c++)
                    {
                        rowCells.Add(GetCellString(ws.Cell(r, c)));
                    }

                    if (BoqTextParser.TryDetectHeaderColumns(rowCells, out int dIdx, out int qIdx, out int? rIdx, out int? uIdx))
                    {
                        detectedHeaderRow = r;
                        descColOffset = dIdx;
                        qtyColOffset = qIdx;
                        refColOffset = rIdx;
                        unitColOffset = uIdx;
                        break;
                    }
                }

                if (detectedHeaderRow.HasValue)
                {
                    int descCol = firstCol + descColOffset;
                    int qtyCol = firstCol + qtyColOffset;
                    int? refCol = refColOffset.HasValue ? firstCol + refColOffset.Value : null;
                    int? unitCol = unitColOffset.HasValue ? firstCol + unitColOffset.Value : null;
                    string? currentSectionHint = null;

                    for (int r = detectedHeaderRow.Value + 1; r <= lastRow; r++)
                    {
                        var desc = GetCellString(ws.Cell(r, descCol)).Trim();
                        var secHint = BoqTextParser.TryDetectSectionHeaderHint(desc);
                        if (secHint == null && refCol.HasValue && string.IsNullOrWhiteSpace(desc))
                            secHint = BoqTextParser.TryDetectSectionHeaderHint(GetCellString(ws.Cell(r, refCol.Value)));

                        bool hasValidQty = TryReadExcelQuantity(ws.Cell(r, qtyCol), out int qty, out string? inlineUnit) && qty > 0;
                        if (secHint != null && !hasValidQty)
                        {
                            currentSectionHint = secHint;
                            continue;
                        }

                        if (string.IsNullOrWhiteSpace(desc) || BoqTextParser.IsSummaryRow(desc) || !hasValidQty)
                            continue;

                        string? refNo = refCol.HasValue ? NullIfEmpty(GetCellString(ws.Cell(r, refCol.Value))) : null;
                        string unit = unitCol.HasValue && !string.IsNullOrWhiteSpace(GetCellString(ws.Cell(r, unitCol.Value)))
                            ? BoqTextParser.NormalizeUnitDisplay(GetCellString(ws.Cell(r, unitCol.Value)))
                            : (inlineUnit ?? "Nos");

                        results.Add(new BoqExtractedLine
                        {
                            ReferenceNumber = refNo,
                            Description = desc,
                            Unit = unit,
                            Quantity = qty,
                            SectionItemTypeHint = currentSectionHint
                        });
                    }
                }
                else
                {
                    string? currentSectionHint = null;
                    for (int r = firstRow; r <= lastRow; r++)
                    {
                        var rowValues = new List<string>(lastCol - firstCol + 1);
                        for (int c = firstCol; c <= lastCol; c++)
                            rowValues.Add(GetCellString(ws.Cell(r, c)));

                        var nonEmpty = rowValues.Where(v => !string.IsNullOrWhiteSpace(v)).ToList();
                        if (nonEmpty.Count == 1)
                        {
                            var secOnly = BoqTextParser.TryDetectSectionHeaderHint(nonEmpty[0]);
                            if (secOnly != null)
                            {
                                currentSectionHint = secOnly;
                                continue;
                            }
                        }

                        var joinedPipe = string.Join(" | ", rowValues);
                        var parsedRow = BoqTextParser.ParseTextLines(joinedPipe).FirstOrDefault();
                        if (parsedRow != null && parsedRow.Quantity > 0 && !BoqTextParser.IsSummaryRow(parsedRow.Description))
                        {
                            parsedRow.SectionItemTypeHint ??= currentSectionHint;
                            results.Add(parsedRow);
                        }
                    }
                }
            }

            return results;
        }

        private static string GetCellString(IXLCell cell)
        {
            if (cell == null || cell.IsEmpty()) return string.Empty;
            try
            {
                return cell.GetFormattedString()?.Trim() ?? cell.Value.ToString().Trim();
            }
            catch
            {
                return cell.Value.ToString().Trim();
            }
        }

        private static bool TryReadExcelQuantity(IXLCell cell, out int quantity, out string? inlineUnit)
        {
            quantity = 0;
            inlineUnit = null;
            if (cell == null || cell.IsEmpty()) return false;

            if (cell.DataType == XLDataType.Number)
            {
                var d = cell.GetDouble();
                quantity = BoqTextParser.NormalizeQuantity(d);
                return quantity > 0;
            }

            var str = GetCellString(cell);
            return BoqTextParser.TryParseQuantityToken(str, out quantity, out inlineUnit);
        }

        // ── 2. CUSTOM-QUOTE PARITY PRICING & CATALOG/HISTORY MATCHING ENGINE ────

        private async Task<QuotationPricingDefaults> LoadQuotationPricingDefaultsAsync(
            int tenantId,
            decimal? gstOverride,
            CancellationToken ct)
        {
            var settings = await _branding.GetForTenantAsync(tenantId);
            var profile = CountryProfileHelper.Get(settings.CountryCode);
            var currency = string.IsNullOrWhiteSpace(settings.Currency)
                ? profile.DefaultCurrency
                : settings.Currency.Trim();

            var qs = await _db.QuotationSettings
                .AsNoTracking()
                .FirstOrDefaultAsync(x => x.TenantId == tenantId && !x.IsDeleted, ct);

            decimal exchangeRate;
            if (string.Equals(currency, "USD", StringComparison.OrdinalIgnoreCase))
            {
                exchangeRate = 1.0m;
            }
            else if (qs != null && qs.DefaultExchangeRate > 0)
            {
                exchangeRate = qs.DefaultExchangeRate;
            }
            else
            {
                exchangeRate = string.Equals(profile.Code, "PK", StringComparison.OrdinalIgnoreCase) ? 300m : 1.0m;
            }

            // Exact match with QuotationFormPage.tsx default GST percentage (e.g., 18% in PK)
            decimal gstPct = gstOverride.HasValue
                ? gstOverride.Value
                : (settings.DefaultGstPercent > 0 ? settings.DefaultGstPercent : profile.DefaultPrimaryTaxPercent);

            return new QuotationPricingDefaults
            {
                Currency = currency,
                CountryCode = profile.Code,
                ExchangeRate = exchangeRate,
                GstPercentage = gstPct,
                CostFactorPct = qs?.CostFactorPct ?? 60m,
                ImportationPct = qs?.ImportationPct ?? 13.75m,
                TransportationPct = qs?.TransportationPct ?? 2m,
                ProfitPct = qs?.ProfitPct ?? 15m,
                LocalTransportationPct = 2m,
                LocalProfitPct = 15m
            };
        }

        public static decimal ComputeCustomQuoteSellingPrice(
            decimal basePrice,
            string itemType,
            decimal exchangeRate,
            decimal costFactorPct = 60m,
            decimal importationPct = 13.75m,
            decimal transportationPct = 2m,
            decimal profitPct = 15m,
            decimal localTransportationPct = 2m,
            decimal localProfitPct = 15m)
        {
            if (basePrice <= 0) return 0m;

            if (string.Equals(itemType, "Service", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(itemType, "ImportedService", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(itemType, "LocalService", StringComparison.OrdinalIgnoreCase))
            {
                return basePrice;
            }

            if (string.Equals(itemType, "Imported", StringComparison.OrdinalIgnoreCase))
            {
                decimal costPriceLocal = basePrice * (exchangeRate <= 0 ? 1m : exchangeRate);
                decimal negotiatedCost = costPriceLocal * (costFactorPct / 100m);
                decimal impCharge = negotiatedCost * (importationPct / 100m);
                decimal transCharge = negotiatedCost * (transportationPct / 100m);
                decimal profCharge = negotiatedCost * (profitPct / 100m);
                return negotiatedCost + impCharge + transCharge + profCharge;
            }

            decimal localTrans = basePrice * (localTransportationPct / 100m);
            decimal localProf = basePrice * (localProfitPct / 100m);
            return basePrice + localTrans + localProf;
        }

        private static bool IsServiceItemType(ItemType t) =>
            t == ItemType.Service || t == ItemType.ImportedService || t == ItemType.LocalService;

        private static bool IsServiceTypeString(string? t) =>
            string.Equals(t, "Service", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(t, "ImportedService", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(t, "LocalService", StringComparison.OrdinalIgnoreCase);

        private static void TryExtractBreakdownPercentages(
            string? breakdownJson,
            ItemType itemType,
            out decimal? fx,
            out decimal? costFactor,
            out decimal? importPct,
            out decimal? transPct,
            out decimal? profitPct,
            out decimal? localTransPct,
            out decimal? localProfitPct)
        {
            fx = null;
            costFactor = null;
            importPct = null;
            transPct = null;
            profitPct = null;
            localTransPct = null;
            localProfitPct = null;

            if (string.IsNullOrWhiteSpace(breakdownJson)) return;
            try
            {
                using var doc = JsonDocument.Parse(breakdownJson);
                var root = doc.RootElement;
                if (root.ValueKind != JsonValueKind.Object) return;

                static decimal? ReadDec(JsonElement el, string prop)
                {
                    foreach (var p in el.EnumerateObject())
                    {
                        if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase) &&
                            p.Value.ValueKind == JsonValueKind.Number &&
                            p.Value.TryGetDecimal(out var d))
                        {
                            return d;
                        }
                    }
                    return null;
                }

                if (itemType == ItemType.Imported)
                {
                    var parsedFx = ReadDec(root, "exchangeRate");
                    if (parsedFx.HasValue && parsedFx.Value > 0m) fx = parsedFx;
                    costFactor = ReadDec(root, "costFactorPct");
                    importPct = ReadDec(root, "importationPct");
                    transPct = ReadDec(root, "transportationPct");
                    profitPct = ReadDec(root, "profitPct");
                }
                else if (itemType == ItemType.Local)
                {
                    localTransPct = ReadDec(root, "transportationPct");
                    localProfitPct = ReadDec(root, "profitPct");
                }
            }
            catch
            {
                // Ignore malformed breakdown JSON
            }
        }

        private async Task<MatchingPlan> BuildMatchingPlanAsync(
            int tenantId,
            List<ZenQuoteLineInput> validLines,
            int? targetCustomerId,
            QuotationPricingDefaults pricing,
            CancellationToken ct)
        {
            var userId = _currentUser.UserId ?? string.Empty;
            var userRoles = _currentUser.Roles?.ToList() ?? new List<string>();
            if (!string.IsNullOrWhiteSpace(_currentUser.Role) && !userRoles.Contains(_currentUser.Role))
                userRoles.Add(_currentUser.Role);

            bool canMatchAllCompanyHistory =
                userRoles.Any(ur => new[] { Roles.Admin, "Admin", Roles.Manager, "Manager", Roles.Estimation }
                    .Any(ar => string.Equals(ur?.Trim(), ar, StringComparison.OrdinalIgnoreCase))) ||
                await _permissions.HasCapabilityAsync(Capabilities.QuotationsApprove) ||
                await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            var histQuery = _db.QuotationsItem
                .AsNoTracking()
                .Where(qi => qi.TenantId == tenantId &&
                             !qi.IsDeleted &&
                             qi.UnitPrice > 0 &&
                             qi.Quotation != null &&
                             qi.Quotation.TenantId == tenantId &&
                             !qi.Quotation.IsDeleted);

            if (!canMatchAllCompanyHistory)
            {
                var myLeadQuoteIds = await _db.SalesLeads.AsNoTracking()
                    .Where(l => l.TenantId == tenantId && !l.IsDeleted && l.SalesmanUserId == userId && l.QuotationId != null)
                    .Select(l => l.QuotationId!.Value)
                    .ToListAsync(ct);

                histQuery = histQuery.Where(qi =>
                    qi.Quotation!.CreatedByUserId == userId || myLeadQuoteIds.Contains(qi.QuotationId));
            }

            var historicalRaw = await histQuery
                .OrderByDescending(qi => qi.Quotation!.CreatedAt)
                .ThenByDescending(qi => qi.QuotationId)
                .Take(3000)
                .Select(qi => new HistoricalItemCandidate
                {
                    QuotationId = qi.QuotationId,
                    QuoteNumber = qi.Quotation!.QuoteNumber,
                    CustomerId = qi.Quotation.CustomerId,
                    Status = qi.Quotation.Status,
                    CreatedAt = qi.Quotation.CreatedAt,
                    QuotationCurrency = qi.Quotation.Currency,
                    QuotationExchangeRate = qi.Quotation.ExchangeRate,
                    QuotationGstPct = qi.Quotation.GSTPercentage,
                    QuotationIncomeTaxPct = qi.Quotation.IncomeTaxPercentage,
                    QuotationProvincialTaxType = qi.Quotation.ProvincialTaxType,
                    QuotationProvincialTaxPct = qi.Quotation.ProvincialTaxPercentage,
                    QuotationGlobalCommissionPct = qi.Quotation.GlobalCommissionPct,
                    Description = qi.Description ?? string.Empty,
                    ServiceName = qi.ServiceName,
                    CalculationBreakdown = qi.CalculationBreakdown,
                    UnitPrice = qi.UnitPrice,
                    OriginalPrice = qi.OriginalPrice,
                    ProductId = qi.ProductId,
                    ItemType = qi.ItemType,
                    Unit = qi.Unit,
                    UnitQty = qi.UnitQty
                })
                .ToListAsync(ct);

            // Track if any catalog ProductId has a known historical ItemType (Imported vs Local)
            var historicalProductTypeMap = new Dictionary<int, ItemType>();
            foreach (var h in historicalRaw)
            {
                if (h.ProductId.HasValue && h.ProductId.Value > 0 && !historicalProductTypeMap.ContainsKey(h.ProductId.Value))
                {
                    if (h.ItemType == ItemType.Imported || h.ItemType == ItemType.Local)
                        historicalProductTypeMap[h.ProductId.Value] = h.ItemType;
                }
            }

            // Load ALL active catalog products in the database (Local & Imported!)
            var catalogRaw = await _db.Products
                .AsNoTracking()
                .Where(p => p.TenantId == tenantId && !p.IsDeleted)
                .Select(p => new CatalogProductCandidate
                {
                    Id = p.Id,
                    Name = p.Name ?? string.Empty,
                    ItemCode = p.ItemCode,
                    SupplierItemCode = p.SupplierItemCode,
                    Brand = p.Brand,
                    CategoryName = p.Category != null ? p.Category.Name : null,
                    Description = p.Description,
                    Price = p.Price,
                    CostPrice = p.CostPrice,
                    PriceAED = p.PriceAED,
                    Type = p.Type
                })
                .ToListAsync(ct);

            var catalogById = catalogRaw.ToDictionary(p => p.Id);
            var activeProductIds = catalogById.Keys.ToHashSet();

            var pricedCatalog = catalogRaw
                .Where(p => p.Price > 0 || p.CostPrice > 0 || (p.PriceAED.HasValue && p.PriceAED.Value > 0))
                .ToList();

            foreach (var h in historicalRaw)
            {
                h.Tokens = Tokenize($"{h.Description} {h.ServiceName}");
            }

            foreach (var p in pricedCatalog)
            {
                p.PrimaryTokens = Tokenize($"{p.ItemCode} {p.SupplierItemCode} {p.Name}");
                p.FullTokens = Tokenize($"{p.ItemCode} {p.SupplierItemCode} {p.Brand} {p.CategoryName} {p.Name} {p.Description}");
            }

            var plan = new MatchingPlan();
            var now = DateTime.UtcNow;

            foreach (var line in validLines)
            {
                var unit = string.IsNullOrWhiteSpace(line.Unit) ? "Nos" : line.Unit.Trim();
                var qty = Math.Max(1, line.Quantity);

                // 0. Direct ProductId lookup (e.g. from Zen AI tool call after searching catalog)
                if (line.ProductId.HasValue &&
                    line.ProductId.Value > 0 &&
                    catalogById.TryGetValue(line.ProductId.Value, out var explicitProd) &&
                    (explicitProd.Price > 0 || explicitProd.CostPrice > 0 || (explicitProd.PriceAED.HasValue && explicitProd.PriceAED.Value > 0)))
                {
                    AddCatalogProductMatch(plan, line, explicitProd, 0.99, qty, unit, pricing, historicalProductTypeMap);
                    continue;
                }

                // 1. Score BOTH historical quotation items AND database product catalog so strong catalog matches beat weak fuzzy history!
                var queryTokens = Tokenize(line.Description);
                var queryLower = line.Description.Trim().ToLowerInvariant();
                bool requestedServiceHint = IsServiceTypeString(line.RequestedItemType) ||
                                            Regex.IsMatch(queryLower, @"^(?:service\s*[:\-]|installation\s*(?:,|&|and)\s*(?:testing|commissioning)\s+charges?\b)");
                bool requestedSupplyHint = string.Equals(line.RequestedItemType, "Imported", StringComparison.OrdinalIgnoreCase) ||
                                           string.Equals(line.RequestedItemType, "Local", StringComparison.OrdinalIgnoreCase);

                HistoricalItemCandidate? bestHist = null;
                double bestHistScore = 0.0;
                double bestHistBaseSim = 0.0;

                CatalogProductCandidate? bestProd = null;
                double bestProdScore = 0.0;

                if (!line.ExplicitUnitPrice.HasValue || line.ExplicitUnitPrice.Value <= 0)
                {
                    foreach (var h in historicalRaw)
                    {
                        bool histIsService = IsServiceItemType(h.ItemType);
                        if (requestedServiceHint && !histIsService) continue;
                        if (requestedSupplyHint && histIsService) continue;

                        double baseSim = ComputeSimilarity(queryTokens, h.Tokens);
                        var histDescLower = (h.Description ?? string.Empty).Trim().ToLowerInvariant();
                        var histSrvLower = (h.ServiceName ?? string.Empty).Trim().ToLowerInvariant();
                        bool exactTextMatch = (!string.IsNullOrEmpty(histDescLower) && histDescLower == queryLower) ||
                                              (!string.IsNullOrEmpty(histSrvLower) && histSrvLower == queryLower);
                        if (exactTextMatch)
                            baseSim = Math.Max(baseSim, 0.96);

                        // Require solid content overlap (>= 0.50) so shared generic words like "Addressable Detector" or "Brand: FIKE" never false-match!
                        if (baseSim < 0.50) continue;

                        double score = baseSim;
                        if (targetCustomerId.HasValue && h.CustomerId == targetCustomerId.Value)
                            score += 0.16;
                        if (h.Status == QuotationStatus.Approved)
                            score += 0.07;

                        // Slight tie-breaker preference for supply over service when no explicit service section hint was given
                        if (!requestedServiceHint && !histIsService)
                            score += 0.015;

                        double ageDays = Math.Max(0, (now - h.CreatedAt).TotalDays);
                        double recency = Math.Clamp(1.0 - (ageDays / 730.0), 0.0, 1.0) * 0.03;
                        score += recency;

                        if (score > bestHistScore)
                        {
                            bestHistScore = score;
                            bestHistBaseSim = baseSim;
                            bestHist = h;
                        }
                    }

                    if (!requestedServiceHint)
                    {
                        foreach (var p in pricedCatalog)
                        {
                            double s1 = ComputeSimilarity(queryTokens, p.PrimaryTokens);
                            double s2 = ComputeSimilarity(queryTokens, p.FullTokens);
                            double score = Math.Max(s1, s2);

                            // Exact or direct part/model code match boost
                            if (!string.IsNullOrWhiteSpace(p.ItemCode) &&
                                queryLower.Contains(p.ItemCode.Trim().ToLowerInvariant(), StringComparison.Ordinal))
                            {
                                score = Math.Max(score, 0.88);
                            }
                            else if (!string.IsNullOrWhiteSpace(p.SupplierItemCode) &&
                                     queryLower.Contains(p.SupplierItemCode.Trim().ToLowerInvariant(), StringComparison.Ordinal))
                            {
                                score = Math.Max(score, 0.85);
                            }
                            else if (!string.IsNullOrWhiteSpace(p.Name) && p.Name.Length >= 5 &&
                                     (queryLower.Contains(p.Name.Trim().ToLowerInvariant(), StringComparison.Ordinal) ||
                                      p.Name.Trim().ToLowerInvariant().Contains(queryLower, StringComparison.Ordinal)))
                            {
                                score += 0.16;
                            }

                            if (score > bestProdScore)
                            {
                                bestProdScore = score;
                                bestProd = p;
                            }
                        }
                    }
                }

                // Prefer Historical match when content match is strong AND not beaten by a much more specific Catalog product match
                bool catalogClearlyMoreSpecific = bestProd != null && bestProdScore >= 0.80 && (bestProdScore - bestHistBaseSim) >= 0.22;
                if (bestHist != null && bestHistScore >= 0.56 && !catalogClearlyMoreSpecific)
                {
                    plan.HistoricalMatchedCount++;
                    plan.MatchedHistoricalCandidates.Add(bestHist);
                    var matchSource = (targetCustomerId.HasValue && bestHist.CustomerId == targetCustomerId.Value)
                        ? "HistoricalCustomerQuote"
                        : "HistoricalCompanyQuote";

                    double clampedConf = Math.Round(Math.Min(0.99, bestHistScore), 2);
                    int confPct = (int)Math.Round(Math.Min(0.99, bestHistScore) * 100);
                    bool isServiceHist = IsServiceItemType(bestHist.ItemType);
                    int? safeProdId = !isServiceHist && bestHist.ProductId.HasValue && activeProductIds.Contains(bestHist.ProductId.Value)
                        ? bestHist.ProductId
                        : null;
                    string itemType = bestHist.ItemType.ToString();

                    // Preserve exact historical display name when closely matching, or canonical catalog display name
                    string displayServiceName;
                    if (isServiceHist)
                    {
                        displayServiceName = !string.IsNullOrWhiteSpace(bestHist.ServiceName)
                            ? bestHist.ServiceName!
                            : (!string.IsNullOrWhiteSpace(bestHist.Description) ? bestHist.Description : line.Description);
                    }
                    else if (!string.IsNullOrWhiteSpace(bestHist.ServiceName) && bestHistBaseSim >= 0.80)
                    {
                        displayServiceName = bestHist.ServiceName!;
                    }
                    else if (safeProdId.HasValue && catalogById.TryGetValue(safeProdId.Value, out var linkedProd))
                    {
                        displayServiceName = FormatCatalogProductQuoteName(linkedProd.Name, linkedProd.Brand, linkedProd.ItemCode);
                    }
                    else
                    {
                        displayServiceName = bestHistBaseSim >= 0.85 && !string.IsNullOrWhiteSpace(bestHist.Description)
                            ? bestHist.Description
                            : line.Description;
                    }

                    var createItemDto = new CreateQuotationItemDto
                    {
                        ProductId = safeProdId,
                        Quantity = qty,
                        ItemType = itemType,
                        ServiceName = displayServiceName,
                        ReferenceNumber = !string.IsNullOrWhiteSpace(line.ReferenceNumber) ? line.ReferenceNumber : null,
                        Unit = string.IsNullOrWhiteSpace(line.Unit) ? (bestHist.Unit ?? "Nos") : unit,
                        UnitQty = bestHist.UnitQty,
                        ServicePrice = isServiceHist ? bestHist.UnitPrice : null,
                        OverridePrice = isServiceHist ? null : (bestHist.OriginalPrice > 0 ? bestHist.OriginalPrice : (bestHist.ItemType == ItemType.Local ? bestHist.UnitPrice : 0m)),
                        FinalPriceOverride = isServiceHist ? null : bestHist.UnitPrice,
                        Remarks = null
                    };

                    plan.CreateItems.Add(createItemDto);
                    plan.HistoricalItemLinks.Add((createItemDto, bestHist));

                    plan.LineDecisions.Add(new LineMatchDecision
                    {
                        Input = line,
                        MatchedDescription = bestHist.Description,
                        MatchSource = matchSource,
                        Confidence = clampedConf,
                        ConfidencePercent = confPct,
                        ProductId = safeProdId,
                        ItemType = itemType,
                        SourceReference = bestHist.QuoteNumber,
                        ExpectedUnitPrice = bestHist.UnitPrice,
                        Remarks = null,
                        IsMissingFromCatalog = false
                    });
                    continue;
                }

                // 2. Database Product Catalog match (Local & Imported items — works with ZERO historical quotes!)
                if (bestProd != null && bestProdScore >= 0.36)
                {
                    AddCatalogProductMatch(plan, line, bestProd, bestProdScore, qty, unit, pricing, historicalProductTypeMap);
                    continue;
                }

                // 3. Explicit manual price provided by user in chat (custom priced item)
                if (line.ExplicitUnitPrice.HasValue && line.ExplicitUnitPrice.Value > 0)
                {
                    string explicitType = ResolveFallbackItemType(line.RequestedItemType, line.Description);
                    decimal explicitPrice = line.ExplicitUnitPrice.Value;
                    plan.CreateItems.Add(new CreateQuotationItemDto
                    {
                        ProductId = null,
                        Quantity = qty,
                        ItemType = explicitType,
                        ServiceName = line.Description,
                        ReferenceNumber = line.ReferenceNumber,
                        Unit = unit,
                        OverridePrice = explicitPrice,
                        FinalPriceOverride = explicitPrice
                    });

                    plan.LineDecisions.Add(new LineMatchDecision
                    {
                        Input = line,
                        MatchedDescription = line.Description,
                        MatchSource = "ExplicitUserPrice",
                        Confidence = 1.0,
                        ConfidencePercent = 100,
                        ProductId = null,
                        ItemType = explicitType,
                        SourceReference = "Manual Price",
                        ExpectedUnitPrice = explicitPrice,
                        IsMissingFromCatalog = false
                    });
                    continue;
                }

                // 4. Item NOT available in database or history -> include in Draft Quotation & highlight for review/pricing!
                plan.UnmatchedCount++;
                plan.UnmatchedItems.Add(line.Description.Trim());
                string fallbackType = ResolveFallbackItemType(line.RequestedItemType, line.Description);

                plan.CreateItems.Add(new CreateQuotationItemDto
                {
                    ProductId = null,
                    Quantity = qty,
                    ItemType = fallbackType,
                    ServiceName = line.Description.Trim(),
                    ReferenceNumber = line.ReferenceNumber,
                    Unit = unit,
                    FinalPriceOverride = 0m,
                    Remarks = MissingItemRemarkTag
                });

                plan.LineDecisions.Add(new LineMatchDecision
                {
                    Input = line,
                    MatchSource = "UnmatchedReviewRequired",
                    Confidence = 0.0,
                    ConfidencePercent = 0,
                    ProductId = null,
                    ItemType = fallbackType,
                    SourceReference = null,
                    ExpectedUnitPrice = 0m,
                    Remarks = MissingItemRemarkTag,
                    IsMissingFromCatalog = true
                });
            }

            return plan;
        }

        private static void AddCatalogProductMatch(
            MatchingPlan plan,
            ZenQuoteLineInput line,
            CatalogProductCandidate prod,
            double rawScore,
            int qty,
            string unit,
            QuotationPricingDefaults pricing,
            Dictionary<int, ItemType> historicalProductTypeMap)
        {
            plan.CatalogMatchedCount++;
            double clampedConf = Math.Round(Math.Min(0.99, rawScore), 2);
            int confPct = (int)Math.Round(Math.Min(0.99, rawScore) * 100);

            string itemType = ClassifyCatalogProductType(prod, line.RequestedItemType, line.Description, historicalProductTypeMap);
            decimal basePrice = ResolveCatalogBasePrice(prod, itemType);
            decimal expectedSelling = ComputeCustomQuoteSellingPrice(
                basePrice,
                itemType,
                pricing.ExchangeRate,
                pricing.CostFactorPct,
                pricing.ImportationPct,
                pricing.TransportationPct,
                pricing.ProfitPct,
                pricing.LocalTransportationPct,
                pricing.LocalProfitPct);

            // Auto-fill the exact same formatted product name as clicking a product in QuotationFormPage.tsx!
            string formattedName = FormatCatalogProductQuoteName(prod.Name, prod.Brand, prod.ItemCode);
            string sourceRef = !string.IsNullOrWhiteSpace(prod.ItemCode)
                ? prod.ItemCode!
                : $"PRD-{prod.Id}";

            plan.CreateItems.Add(new CreateQuotationItemDto
            {
                ProductId = prod.Id,
                Quantity = qty,
                ItemType = itemType,
                ServiceName = formattedName,
                ReferenceNumber = line.ReferenceNumber,
                Unit = unit,
                OverridePrice = basePrice,
                FinalPriceOverride = null, // QuotationService computes identical Local / Imported breakdown & final price
                Remarks = null
            });

            plan.LineDecisions.Add(new LineMatchDecision
            {
                Input = line,
                MatchedDescription = formattedName,
                MatchSource = "ProductCatalog",
                Confidence = clampedConf,
                ConfidencePercent = confPct,
                ProductId = prod.Id,
                ItemType = itemType,
                SourceReference = sourceRef,
                ExpectedUnitPrice = expectedSelling,
                Remarks = null,
                IsMissingFromCatalog = false
            });
        }

        private static string ClassifyCatalogProductType(
            CatalogProductCandidate prod,
            string? requestedItemType,
            string? lineDescription,
            Dictionary<int, ItemType> historicalProductTypeMap)
        {
            if (!string.IsNullOrWhiteSpace(requestedItemType))
            {
                if (requestedItemType.Contains("import", StringComparison.OrdinalIgnoreCase))
                    return "Imported";
                if (requestedItemType.Contains("local", StringComparison.OrdinalIgnoreCase))
                    return "Local";
            }

            if (prod.Type == ProductType.Imported)
                return "Imported";

            if (historicalProductTypeMap.TryGetValue(prod.Id, out var histType))
                return histType == ItemType.Imported ? "Imported" : "Local";

            if (prod.PriceAED.HasValue && prod.PriceAED.Value > 0)
                return "Imported";

            if (IsImportedBrandOrCategory(prod.Brand, prod.CategoryName, prod.Description))
                return "Imported";

            if (!string.IsNullOrWhiteSpace(lineDescription) &&
                lineDescription.Contains("imported", StringComparison.OrdinalIgnoreCase) &&
                !lineDescription.Contains("local", StringComparison.OrdinalIgnoreCase))
            {
                return "Imported";
            }

            return "Local";
        }

        private static decimal ResolveCatalogBasePrice(CatalogProductCandidate prod, string itemType)
        {
            if (string.Equals(itemType, "Imported", StringComparison.OrdinalIgnoreCase))
            {
                if (prod.Price > 0) return prod.Price;
                if (prod.PriceAED.HasValue && prod.PriceAED.Value > 0) return prod.PriceAED.Value;
                return prod.CostPrice;
            }

            return prod.Price > 0 ? prod.Price : prod.CostPrice;
        }

        private static string ResolveFallbackItemType(string? requestedType, string? description)
        {
            if (!string.IsNullOrWhiteSpace(requestedType))
            {
                if (string.Equals(requestedType, "ImportedService", StringComparison.OrdinalIgnoreCase))
                    return "ImportedService";
                if (string.Equals(requestedType, "LocalService", StringComparison.OrdinalIgnoreCase))
                    return "LocalService";
                if (string.Equals(requestedType, "Service", StringComparison.OrdinalIgnoreCase))
                    return "Service";
                if (requestedType.Contains("import", StringComparison.OrdinalIgnoreCase))
                    return "Imported";
            }

            if (!string.IsNullOrWhiteSpace(description) &&
                description.Contains("imported", StringComparison.OrdinalIgnoreCase) &&
                !description.Contains("local", StringComparison.OrdinalIgnoreCase))
            {
                return "Imported";
            }

            return "Local";
        }

        private static void HarmonizeHistoricalBreakdownAndPricing(
            MatchingPlan plan,
            QuotationPricingDefaults defaults,
            decimal? explicitGstOverride,
            out string currency,
            out decimal exchangeRate,
            out decimal costFactorPct,
            out decimal importationPct,
            out decimal transportationPct,
            out decimal profitPct,
            out decimal localTransportationPct,
            out decimal localProfitPct,
            out decimal gstPct,
            out decimal incomeTaxPct,
            out string provincialTaxType,
            out decimal provincialTaxPct,
            out decimal globalCommissionPct)
        {
            currency = defaults.Currency;
            exchangeRate = defaults.ExchangeRate;
            costFactorPct = defaults.CostFactorPct;
            importationPct = defaults.ImportationPct;
            transportationPct = defaults.TransportationPct;
            profitPct = defaults.ProfitPct;
            localTransportationPct = defaults.LocalTransportationPct;
            localProfitPct = defaults.LocalProfitPct;
            gstPct = defaults.GstPercentage;
            incomeTaxPct = 0m;
            provincialTaxType = string.Empty;
            provincialTaxPct = 0m;
            globalCommissionPct = 0m;

            // If we have historical matches and NO catalog-formula items (so altering percentages won't distort fresh catalog items),
            // inherit the dominant historical quotation's exact calculation breakdown & tax structure!
            if (plan.MatchedHistoricalCandidates.Count > 0 && plan.CatalogMatchedCount == 0)
            {
                var dominantGroup = plan.MatchedHistoricalCandidates
                    .GroupBy(h => h.QuotationId)
                    .OrderByDescending(g => g.Count())
                    .ThenByDescending(g => g.First().CreatedAt)
                    .First();

                var domFirst = dominantGroup.First();
                if (!string.IsNullOrWhiteSpace(domFirst.QuotationCurrency))
                    currency = domFirst.QuotationCurrency!.Trim();
                if (domFirst.QuotationExchangeRate > 0m)
                    exchangeRate = domFirst.QuotationExchangeRate;

                if (!explicitGstOverride.HasValue)
                    gstPct = domFirst.QuotationGstPct;
                incomeTaxPct = domFirst.QuotationIncomeTaxPct;
                provincialTaxType = domFirst.QuotationProvincialTaxType ?? string.Empty;
                provincialTaxPct = domFirst.QuotationProvincialTaxPct;
                globalCommissionPct = domFirst.QuotationGlobalCommissionPct;

                foreach (var h in dominantGroup)
                {
                    TryExtractBreakdownPercentages(
                        h.CalculationBreakdown,
                        h.ItemType,
                        out var fx,
                        out var cf,
                        out var imp,
                        out var tr,
                        out var pr,
                        out var lTr,
                        out var lPr);

                    if (h.ItemType == ItemType.Imported)
                    {
                        if (fx.HasValue && fx.Value > 0m) exchangeRate = fx.Value;
                        if (cf.HasValue) costFactorPct = cf.Value;
                        if (imp.HasValue) importationPct = imp.Value;
                        if (tr.HasValue) transportationPct = tr.Value;
                        if (pr.HasValue) profitPct = pr.Value;
                    }
                    else if (h.ItemType == ItemType.Local)
                    {
                        if (lTr.HasValue) localTransportationPct = lTr.Value;
                        if (lPr.HasValue) localProfitPct = lPr.Value;
                    }
                }
            }

            // Guarantee QuotationFormPage.tsx reload parity (0.00 PKR drift!) on every matched Imported item:
            // QuotationFormPage.tsx recalculates Imported items whenever OriginalPrice > 0 using the quotation's breakdown config.
            // If an Imported historical item had a manual FinalPriceOverride or came from a different FX/factor quote,
            // prevent QuotationFormPage.tsx from overwriting bestHist.UnitPrice!
            foreach (var (dto, hist) in plan.HistoricalItemLinks)
            {
                if (hist.ItemType == ItemType.Imported)
                {
                    if (hist.OriginalPrice > 0m)
                    {
                        decimal formulaSelling = ComputeCustomQuoteSellingPrice(
                            hist.OriginalPrice,
                            "Imported",
                            exchangeRate,
                            costFactorPct,
                            importationPct,
                            transportationPct,
                            profitPct,
                            localTransportationPct,
                            localProfitPct);

                        if (Math.Abs(formulaSelling - hist.UnitPrice) <= 0.05m)
                        {
                            dto.OverridePrice = hist.OriginalPrice;
                            dto.FinalPriceOverride = null; // Exact formula parity!
                        }
                        else
                        {
                            decimal mult = (exchangeRate <= 0m ? 1m : exchangeRate)
                                           * (costFactorPct / 100m)
                                           * (1m + ((importationPct + transportationPct + profitPct) / 100m));
                            decimal sqlStoredOrig = mult > 0m ? Math.Round(hist.UnitPrice / mult, 2, MidpointRounding.AwayFromZero) : 0m;
                            if (mult > 0m && Math.Abs((sqlStoredOrig * mult) - hist.UnitPrice) <= 0.005m)
                            {
                                dto.OverridePrice = sqlStoredOrig;
                                dto.FinalPriceOverride = hist.UnitPrice;
                            }
                            else
                            {
                                // SQL OriginalPrice is decimal(18,2); zeroing OriginalPrice prevents QuotationFormPage.tsx from drifting off a manual FinalPriceOverride!
                                dto.ProductId = null;
                                dto.OverridePrice = 0m;
                                dto.FinalPriceOverride = hist.UnitPrice;
                            }
                        }
                    }
                    else
                    {
                        dto.ProductId = null;
                        dto.OverridePrice = 0m;
                        dto.FinalPriceOverride = hist.UnitPrice;
                    }
                }
            }
        }

        private async Task<BoqToQuoteResultDto> MatchAndCreateDraftQuoteInternalAsync(
            int tenantId,
            IReadOnlyList<ZenQuoteLineInput> inputLines,
            BoqQuoteCreationOptions options,
            CancellationToken ct)
        {
            var validLines = (inputLines ?? Array.Empty<ZenQuoteLineInput>())
                .Where(l => !string.IsNullOrWhiteSpace(l.Description) && l.Quantity > 0)
                .ToList();

            if (validLines.Count == 0)
                throw new ArgumentException("No valid quotation items with positive quantities were found.");

            var customer = await ResolveCustomerAsync(tenantId, options.CustomerId, options.CustomerName, ct);
            var customerDisplayName = !string.IsNullOrWhiteSpace(customer.CompanyName)
                ? customer.CompanyName!.Trim()
                : customer.Name.Trim();

            int? validSiteId = null;
            if (options.SiteId.HasValue && options.SiteId.Value > 0)
            {
                bool siteExists = await _db.Sites.AsNoTracking()
                    .AnyAsync(s => s.Id == options.SiteId.Value && s.TenantId == tenantId && !s.IsDeleted, ct);
                if (siteExists) validSiteId = options.SiteId.Value;
            }

            var pricing = await LoadQuotationPricingDefaultsAsync(tenantId, options.GstPercentage, ct);
            var plan = await BuildMatchingPlanAsync(tenantId, validLines, customer.Id, pricing, ct);

            HarmonizeHistoricalBreakdownAndPricing(
                plan,
                pricing,
                options.GstPercentage,
                out string effCurrency,
                out decimal effExchangeRate,
                out decimal effCostFactorPct,
                out decimal effImportationPct,
                out decimal effTransportationPct,
                out decimal effProfitPct,
                out decimal effLocalTransportationPct,
                out decimal effLocalProfitPct,
                out decimal effGstPct,
                out decimal effIncomeTaxPct,
                out string effProvincialTaxType,
                out decimal effProvincialTaxPct,
                out decimal effGlobalCommissionPct);

            bool hasImported = plan.CreateItems.Any(i => i.ItemType == "Imported");
            bool hasLocal = plan.CreateItems.Any(i => i.ItemType == "Local");
            bool hasServices = plan.CreateItems.Any(i => IsServiceTypeString(i.ItemType));

            var modeParts = new List<string>();
            if (hasImported) modeParts.Add("Imported");
            if (hasLocal) modeParts.Add("Local");
            if (hasServices) modeParts.Add("Services");
            if (modeParts.Count == 0) modeParts.Add("Local");
            string quoteMode = string.Join(",", modeParts);

            var createDto = new CreateQuotationDto
            {
                CustomerId = customer.Id,
                SiteId = validSiteId,
                Currency = effCurrency,
                ExchangeRate = effExchangeRate,
                GlobalCommissionPct = effGlobalCommissionPct,
                GSTPercentage = effGstPct,
                IncomeTaxPercentage = effIncomeTaxPct,
                ProvincialTaxType = effProvincialTaxType,
                ProvincialTaxPercentage = effProvincialTaxPct,
                Adjustment = 0m,
                QuoteMode = quoteMode,
                SupplyColumnMode = "Both",
                CostFactorPct = effCostFactorPct,
                ImportationPct = effImportationPct,
                TransportationPct = effTransportationPct,
                ProfitPct = effProfitPct,
                LocalTransportationPct = effLocalTransportationPct,
                LocalProfitPct = effLocalProfitPct,
                ProjectCode = string.IsNullOrWhiteSpace(options.ProjectCode) ? "FPS" : options.ProjectCode.Trim(),
                QuoteHeadline = string.IsNullOrWhiteSpace(options.QuoteHeadline)
                    ? string.Empty
                    : options.QuoteHeadline.Trim(),
                BoqReferenceNumber = options.BoqReferenceNumber,
                Items = plan.CreateItems
            };

            var createdQuote = await _quotationService.CreateQuoteAsync(createDto);

            var responseItems = new List<BoqMatchedItemDto>(plan.LineDecisions.Count);
            for (int i = 0; i < plan.LineDecisions.Count; i++)
            {
                var dec = plan.LineDecisions[i];
                var createdItem = i < createdQuote.Items.Count ? createdQuote.Items[i] : null;
                decimal unitPrice = createdItem?.UnitPrice ?? dec.ExpectedUnitPrice;
                decimal lineTotal = createdItem?.LineTotal ?? (unitPrice * Math.Max(1, dec.Input.Quantity));

                responseItems.Add(new BoqMatchedItemDto
                {
                    LineNumber = i + 1,
                    ReferenceNumber = dec.Input.ReferenceNumber,
                    Description = dec.Input.Description,
                    BoqDescription = dec.Input.Description,
                    MatchedDescription = dec.MatchedDescription,
                    Unit = string.IsNullOrWhiteSpace(dec.Input.Unit) ? "Nos" : dec.Input.Unit,
                    Quantity = Math.Max(1, dec.Input.Quantity),
                    UnitPrice = unitPrice,
                    LineTotal = lineTotal,
                    MatchSource = dec.MatchSource,
                    Confidence = dec.Confidence,
                    ConfidencePercent = dec.ConfidencePercent,
                    ProductId = dec.ProductId,
                    ItemType = dec.ItemType,
                    SourceReference = dec.SourceReference,
                    Remarks = dec.Remarks,
                    IsMissingFromCatalog = dec.IsMissingFromCatalog
                });
            }

            return new BoqToQuoteResultDto
            {
                QuotationId = createdQuote.Id,
                QuoteNumber = createdQuote.QuoteNumber,
                CustomerId = customer.Id,
                CustomerName = customerDisplayName,
                EditPath = $"/quotations/edit/{createdQuote.Id}",
                TotalLines = responseItems.Count,
                HistoricalMatchedCount = plan.HistoricalMatchedCount,
                CatalogMatchedCount = plan.CatalogMatchedCount,
                UnmatchedCount = plan.UnmatchedCount,
                UnmatchedItems = plan.UnmatchedItems,
                GstPercentage = createdQuote.GSTPercentage,
                ExchangeRate = effExchangeRate,
                SubTotal = createdQuote.SubTotal,
                GstAmount = createdQuote.GSTAmount,
                GrandTotal = createdQuote.GrandTotal,
                Currency = createdQuote.Currency,
                Items = responseItems
            };
        }

        private async Task<int?> TryFindExistingCustomerIdAsync(
            int tenantId,
            int? customerId,
            string? customerName,
            CancellationToken ct)
        {
            if (customerId.HasValue && customerId.Value > 0)
            {
                bool exists = await _db.Customers.AsNoTracking()
                    .AnyAsync(c => c.Id == customerId.Value && c.TenantId == tenantId && !c.IsDeleted, ct);
                if (exists) return customerId.Value;
            }

            if (!string.IsNullOrWhiteSpace(customerName))
            {
                var lower = customerName.Trim().ToLowerInvariant();
                var match = await _db.Customers.AsNoTracking()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted &&
                                ((c.CompanyName != null && c.CompanyName.ToLower() == lower) ||
                                 (c.Name != null && c.Name.ToLower() == lower)))
                    .Select(c => (int?)c.Id)
                    .FirstOrDefaultAsync(ct);
                if (match.HasValue) return match.Value;
            }

            return null;
        }

        private async Task<Customer> ResolveCustomerAsync(int tenantId, int? customerId, string? customerName, CancellationToken ct)
        {
            if (customerId.HasValue && customerId.Value > 0)
            {
                var byId = await _db.Customers
                    .FirstOrDefaultAsync(c => c.Id == customerId.Value && c.TenantId == tenantId && !c.IsDeleted, ct);
                if (byId == null)
                    throw new KeyNotFoundException($"Customer ID {customerId.Value} was not found in your company.");
                return byId;
            }

            if (!string.IsNullOrWhiteSpace(customerName))
            {
                var trimmed = customerName.Trim();
                var lower = trimmed.ToLowerInvariant();
                var existing = await _db.Customers
                    .FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted &&
                        ((c.CompanyName != null && c.CompanyName.ToLower() == lower) ||
                         (c.Name != null && c.Name.ToLower() == lower)), ct);

                if (existing != null)
                    return existing;

                var created = new Customer
                {
                    TenantId = tenantId,
                    CompanyName = trimmed,
                    Name = trimmed,
                    IsProspect = false,
                    UpdatedAt = DateTime.UtcNow
                };
                _db.Customers.Add(created);
                await _db.SaveChangesAsync(ct);
                return created;
            }

            var first = await _db.Customers
                .Where(c => c.TenantId == tenantId && !c.IsDeleted)
                .OrderBy(c => c.Id)
                .FirstOrDefaultAsync(ct);

            if (first != null)
                return first;

            var fallback = new Customer
            {
                TenantId = tenantId,
                CompanyName = "Walk-In / Draft Client",
                Name = "Walk-In / Draft Client",
                IsProspect = true,
                UpdatedAt = DateTime.UtcNow
            };
            _db.Customers.Add(fallback);
            await _db.SaveChangesAsync(ct);
            return fallback;
        }

        private async Task<int> RequireQuotationAccessAsync()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var userId = _currentUser.UserId ?? string.Empty;
            if (tenantId <= 0 || string.IsNullOrWhiteSpace(userId))
                throw new UnauthorizedAccessException("Authenticated tenant context is required.");

            var roles = _currentUser.Roles?.ToList() ?? new List<string>();
            if (!string.IsNullOrWhiteSpace(_currentUser.Role) && !roles.Contains(_currentUser.Role))
                roles.Add(_currentUser.Role);

            string[] allowedRoles = { Roles.Admin, "Admin", Roles.Manager, "Manager", Roles.Estimation, Roles.Engineer, Roles.Salesman };
            bool allowed = roles.Any(ur => allowedRoles.Any(ar => string.Equals(ur?.Trim(), ar, StringComparison.OrdinalIgnoreCase))) ||
                           await _permissions.HasCapabilityAsync(Capabilities.QuotationsApprove) ||
                           await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            if (!allowed)
                throw new UnauthorizedAccessException("You do not have permission to generate quotations.");

            return tenantId;
        }

        private async Task CheckAndIncrementMediaQuotaAsync(int tenantId, CancellationToken ct)
        {
            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            var usage = await _db.TenantAiUsages
                .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.YearMonth == ym, ct);

            int currentUsed = usage?.RequestCount ?? 0;
            if (currentUsed >= quota)
                throw new AiQuotaExceededException(quota, currentUsed);

            var settings = await _branding.GetCurrentAsync();
            var gov = settings.WorkflowRules?.AiGovernance ?? new FieldZenPro.Application.DTOs.Company.TenantAiGovernanceDto();
            if (!gov.AiEnabled)
            {
                throw new AiQuotaExceededException(quota, currentUsed, "ai_paused_by_ceo", "Zen AI Copilot is currently paused by your CEO.");
            }

            var userRoles = _currentUser.Roles?.ToList() ?? new List<string>();
            if (!string.IsNullOrWhiteSpace(_currentUser.Role) && !userRoles.Contains(_currentUser.Role))
                userRoles.Add(_currentUser.Role);

            bool isCeo = userRoles.Any(r => string.Equals(r?.Trim(), Roles.Admin, StringComparison.OrdinalIgnoreCase) ||
                                            string.Equals(r?.Trim(), "Admin", StringComparison.OrdinalIgnoreCase)) ||
                         await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            if (!isCeo && !string.IsNullOrWhiteSpace(_currentUser.UserId))
            {
                int roleCap = ResolveNonCeoRoleMonthlyLimit(userRoles, gov);
                var now = DateTime.UtcNow;
                var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
                int userUsed = await _db.AiMessages.AsNoTracking()
                    .Where(m => m.TenantId == tenantId &&
                                m.Role == "assistant" &&
                                m.CreatedAt >= monthStart &&
                                m.Conversation != null &&
                                m.Conversation.UserId == _currentUser.UserId)
                    .CountAsync(ct);

                if (userUsed >= roleCap)
                {
                    throw new AiQuotaExceededException(
                        roleCap,
                        userUsed,
                        "ai_role_limit_exceeded",
                        $"Monthly AI usage limit ({roleCap}) for your role has been reached. Contact your CEO to increase your AI limit.");
                }
            }

            if (usage == null)
            {
                usage = new TenantAiUsage
                {
                    TenantId = tenantId,
                    YearMonth = ym,
                    RequestCount = 1,
                    UpdatedAt = DateTime.UtcNow
                };
                _db.TenantAiUsages.Add(usage);
            }
            else
            {
                usage.RequestCount += 1;
                usage.UpdatedAt = DateTime.UtcNow;
            }

            await _db.SaveChangesAsync(ct);
        }

        private static int ResolveNonCeoRoleMonthlyLimit(
            IReadOnlyCollection<string> roles,
            FieldZenPro.Application.DTOs.Company.TenantAiGovernanceDto gov)
        {
            bool hasEst = roles.Any(r =>
                string.Equals(r?.Trim(), Roles.Estimation, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r?.Trim(), Roles.Engineer, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r?.Trim(), Roles.Manager, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r?.Trim(), "Manager", StringComparison.OrdinalIgnoreCase));
            bool hasSales = roles.Any(r => string.Equals(r?.Trim(), Roles.Salesman, StringComparison.OrdinalIgnoreCase));

            var caps = new List<int>();
            if (hasEst) caps.Add(Math.Max(0, gov.EstimationMonthlyLimit));
            if (hasSales) caps.Add(Math.Max(0, gov.SalesmanMonthlyLimit));
            if (!hasEst && !hasSales) caps.Add(Math.Max(0, gov.OtherStaffMonthlyLimit));
            return caps.Count > 0 ? caps.Max() : Math.Max(0, gov.OtherStaffMonthlyLimit);
        }

        // ── TEXT TOKENIZATION & SIMILARITY SCORING ───────────────────────────────

        private sealed class TokenizedText
        {
            public HashSet<string> Words { get; init; } = new(StringComparer.OrdinalIgnoreCase);
            public HashSet<string> ModelTokens { get; init; } = new(StringComparer.OrdinalIgnoreCase);
        }

        private static TokenizedText Tokenize(string? raw)
        {
            var words = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var models = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            if (string.IsNullOrWhiteSpace(raw))
                return new TokenizedText { Words = words, ModelTokens = models };

            var lower = raw.ToLowerInvariant();

            foreach (Match m in Regex.Matches(lower, @"\b([a-z0-9]+(?:[-/][a-z0-9]+)*)\b"))
            {
                var tok = m.Groups[1].Value;
                if (tok.Length >= 4 && tok.Any(char.IsDigit) && (tok.Any(char.IsLetter) || tok.Contains('-')))
                {
                    if (!Regex.IsMatch(tok, @"^\d+(v|vac|vdc|hz|mm|cm|kg|mtr|ft|amp|a|w|kw)$"))
                    {
                        models.Add(tok);
                    }
                }
            }

            foreach (var part in Regex.Split(lower, @"[^a-z0-9]+"))
            {
                if (part.Length < 2) continue;
                if (StopWords.Contains(part)) continue;
                words.Add(part);
            }

            return new TokenizedText { Words = words, ModelTokens = models };
        }

        private static double ComputeSimilarity(TokenizedText query, TokenizedText candidate)
        {
            if (query.Words.Count == 0 && query.ModelTokens.Count == 0)
                return 0.0;
            if (candidate.Words.Count == 0 && candidate.ModelTokens.Count == 0)
                return 0.0;

            int intersection = 0;
            foreach (var w in query.Words)
            {
                if (candidate.Words.Contains(w))
                    intersection++;
            }

            int union = query.Words.Count + candidate.Words.Count - intersection;
            double jaccard = union > 0 ? (double)intersection / union : 0.0;

            int minLen = Math.Min(query.Words.Count, candidate.Words.Count);
            double containment = minLen > 0 ? (double)intersection / minLen : 0.0;

            double score = (0.60 * jaccard) + (0.40 * containment);

            if (query.ModelTokens.Count > 0 && candidate.ModelTokens.Count > 0)
            {
                if (query.ModelTokens.Overlaps(candidate.ModelTokens))
                {
                    score += 0.38;
                }
                else
                {
                    // Different explicit part/model codes (e.g., 63-1052 vs 63-1054) must NOT false-match!
                    score *= 0.25;
                }
            }

            foreach (var (groupA, groupB) in ConflictingTransducerPairs)
            {
                bool qHasA = query.Words.Contains(groupA);
                bool qHasB = query.Words.Contains(groupB);
                bool cHasA = candidate.Words.Contains(groupA);
                bool cHasB = candidate.Words.Contains(groupB);
                if ((qHasA && !qHasB && cHasB && !cHasA) || (qHasB && !qHasA && cHasA && !cHasB))
                {
                    score *= 0.40;
                }
            }

            return score;
        }

        private static string ResolveMimeType(string ext, string? contentType)
        {
            if (!string.IsNullOrWhiteSpace(contentType) && contentType != "application/octet-stream")
                return contentType;

            return ext switch
            {
                ".pdf" => "application/pdf",
                ".png" => "image/png",
                ".jpg" or ".jpeg" => "image/jpeg",
                ".webp" => "image/webp",
                _ => "application/octet-stream"
            };
        }

        private static string? NullIfEmpty(string? s) =>
            string.IsNullOrWhiteSpace(s) ? null : s.Trim();

        private sealed class QuotationPricingDefaults
        {
            public string Currency { get; init; } = "PKR";
            public string CountryCode { get; init; } = "PK";
            public decimal ExchangeRate { get; init; } = 300m;
            public decimal GstPercentage { get; init; } = 18m;
            public decimal CostFactorPct { get; init; } = 60m;
            public decimal ImportationPct { get; init; } = 13.75m;
            public decimal TransportationPct { get; init; } = 2m;
            public decimal ProfitPct { get; init; } = 15m;
            public decimal LocalTransportationPct { get; init; } = 2m;
            public decimal LocalProfitPct { get; init; } = 15m;
        }

        private sealed class MatchingPlan
        {
            public List<CreateQuotationItemDto> CreateItems { get; } = new();
            public List<LineMatchDecision> LineDecisions { get; } = new();
            public List<HistoricalItemCandidate> MatchedHistoricalCandidates { get; } = new();
            public List<(CreateQuotationItemDto Dto, HistoricalItemCandidate Hist)> HistoricalItemLinks { get; } = new();
            public List<string> UnmatchedItems { get; } = new();
            public int HistoricalMatchedCount { get; set; }
            public int CatalogMatchedCount { get; set; }
            public int UnmatchedCount { get; set; }
        }

        private sealed class HistoricalItemCandidate
        {
            public int QuotationId { get; set; }
            public string QuoteNumber { get; set; } = string.Empty;
            public int CustomerId { get; set; }
            public QuotationStatus Status { get; set; }
            public DateTime CreatedAt { get; set; }
            public string? QuotationCurrency { get; set; }
            public decimal QuotationExchangeRate { get; set; }
            public decimal QuotationGstPct { get; set; }
            public decimal QuotationIncomeTaxPct { get; set; }
            public string? QuotationProvincialTaxType { get; set; }
            public decimal QuotationProvincialTaxPct { get; set; }
            public decimal QuotationGlobalCommissionPct { get; set; }
            public string Description { get; set; } = string.Empty;
            public string? ServiceName { get; set; }
            public string? CalculationBreakdown { get; set; }
            public decimal UnitPrice { get; set; }
            public decimal OriginalPrice { get; set; }
            public int? ProductId { get; set; }
            public ItemType ItemType { get; set; }
            public string? Unit { get; set; }
            public decimal UnitQty { get; set; }
            public TokenizedText Tokens { get; set; } = new();
        }

        private sealed class CatalogProductCandidate
        {
            public int Id { get; set; }
            public string Name { get; set; } = string.Empty;
            public string? ItemCode { get; set; }
            public string? SupplierItemCode { get; set; }
            public string? Brand { get; set; }
            public string? CategoryName { get; set; }
            public string? Description { get; set; }
            public decimal Price { get; set; }
            public decimal CostPrice { get; set; }
            public decimal? PriceAED { get; set; }
            public ProductType Type { get; set; }
            public TokenizedText PrimaryTokens { get; set; } = new();
            public TokenizedText FullTokens { get; set; } = new();
        }

        private sealed class LineMatchDecision
        {
            public ZenQuoteLineInput Input { get; set; } = new();
            public string? MatchedDescription { get; set; }
            public string MatchSource { get; set; } = "UnmatchedReviewRequired";
            public double Confidence { get; set; }
            public int ConfidencePercent { get; set; }
            public int? ProductId { get; set; }
            public string ItemType { get; set; } = "Local";
            public string? SourceReference { get; set; }
            public decimal ExpectedUnitPrice { get; set; }
            public string? Remarks { get; set; }
            public bool IsMissingFromCatalog { get; set; }
        }
    }
}
