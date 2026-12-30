using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using ClosedXML.Excel;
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
    }

    public class BoqToQuoteService : IBoqToQuoteService
    {
        private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
        {
            "the", "and", "for", "with", "from", "into", "that", "this", "supply",
            "installation", "testing", "commissioning", "complete", "all", "respect",
            "per", "including", "type", "make", "model", "approved", "equivalent"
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

            return await MatchAndCreateDraftQuoteAsync(tenantId, extractedLines, options, ct);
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
            return await MatchAndCreateDraftQuoteAsync(tenantId, extractedLines, options, ct);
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

                    for (int r = detectedHeaderRow.Value + 1; r <= lastRow; r++)
                    {
                        var desc = GetCellString(ws.Cell(r, descCol)).Trim();
                        if (string.IsNullOrWhiteSpace(desc) || BoqTextParser.IsSummaryRow(desc))
                            continue;

                        if (!TryReadExcelQuantity(ws.Cell(r, qtyCol), out int qty, out string? inlineUnit) || qty <= 0)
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
                            Quantity = qty
                        });
                    }
                }
                else
                {
                    // Smart-infer columns row-by-row when worksheet lacks an explicit header row
                    for (int r = firstRow; r <= lastRow; r++)
                    {
                        string? inferredDesc = null;
                        int inferredDescCol = -1;
                        int inferredQty = 0;
                        int inferredQtyCol = -1;
                        string? inferredUnit = null;
                        int inferredUnitCol = -1;

                        for (int c = firstCol; c <= lastCol; c++)
                        {
                            var val = GetCellString(ws.Cell(r, c)).Trim();
                            if (string.IsNullOrEmpty(val)) continue;

                            if (inferredUnit == null && BoqTextParser.IsKnownUnit(val))
                            {
                                inferredUnit = BoqTextParser.NormalizeUnitDisplay(val);
                                inferredUnitCol = c;
                                continue;
                            }

                            if (val.Length > 4 && val.Any(char.IsLetter) && (inferredDesc == null || val.Length > inferredDesc.Length))
                            {
                                inferredDesc = val;
                                inferredDescCol = c;
                            }
                        }

                        if (string.IsNullOrWhiteSpace(inferredDesc) || BoqTextParser.IsSummaryRow(inferredDesc))
                            continue;

                        // Prefer numeric quantity cell to the right of description first, then anywhere not index-0 serial if possible
                        for (int c = lastCol; c >= firstCol; c--)
                        {
                            if (c == inferredDescCol || c == inferredUnitCol) continue;
                            if (c == firstCol && inferredDescCol > firstCol && (lastCol - firstCol) >= 2)
                                continue; // first col is likely serial/ref number when >= 3 cols exist

                            if (TryReadExcelQuantity(ws.Cell(r, c), out int q, out string? inlineU) && q > 0)
                            {
                                inferredQty = q;
                                inferredQtyCol = c;
                                inferredUnit ??= inlineU;
                                break;
                            }
                        }

                        if (inferredQty <= 0 && firstCol != inferredDescCol && firstCol != inferredUnitCol)
                        {
                            if (TryReadExcelQuantity(ws.Cell(r, firstCol), out int qFirst, out string? uFirst) && qFirst > 0)
                            {
                                inferredQty = qFirst;
                                inferredQtyCol = firstCol;
                                inferredUnit ??= uFirst;
                            }
                        }

                        if (inferredQty <= 0) continue;

                        string? refNo = null;
                        if (inferredDescCol > firstCol && inferredQtyCol != firstCol && inferredUnitCol != firstCol)
                        {
                            var rawRef = GetCellString(ws.Cell(r, firstCol)).Trim();
                            if (!string.IsNullOrWhiteSpace(rawRef) && rawRef.Length <= 24)
                                refNo = rawRef;
                        }

                        results.Add(new BoqExtractedLine
                        {
                            ReferenceNumber = refNo,
                            Description = inferredDesc,
                            Unit = inferredUnit ?? "Nos",
                            Quantity = inferredQty
                        });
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

        // ── 2. TENANT-ISOLATED HISTORICAL & CATALOG MATCHING + QUOTE CREATION ────

        private async Task<BoqToQuoteResultDto> MatchAndCreateDraftQuoteAsync(
            int tenantId,
            List<BoqExtractedLine> extractedLines,
            BoqQuoteCreationOptions options,
            CancellationToken ct)
        {
            var validLines = extractedLines
                .Where(l => !string.IsNullOrWhiteSpace(l.Description) && l.Quantity > 0)
                .ToList();

            if (validLines.Count == 0)
                throw new ArgumentException("No valid BOQ items with positive quantities were found.");

            // Resolve Customer strictly inside current tenant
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

            var settings = await _branding.GetCurrentAsync();
            var currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency.Trim();
            var gstPercent = options.GstPercentage ?? settings.DefaultGstPercent;

            // Load ONLY current tenant's historical quotation items (and scope strictly to own quotes/leads for Salesman role!)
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
                .Take(3000)
                .Select(qi => new HistoricalItemCandidate
                {
                    QuoteNumber = qi.Quotation!.QuoteNumber,
                    CustomerId = qi.Quotation.CustomerId,
                    Status = qi.Quotation.Status,
                    CreatedAt = qi.Quotation.CreatedAt,
                    Description = qi.Description ?? string.Empty,
                    UnitPrice = qi.UnitPrice,
                    OriginalPrice = qi.OriginalPrice,
                    ProductId = qi.ProductId,
                    ItemType = qi.ItemType,
                    Unit = qi.Unit
                })
                .ToListAsync(ct);

            // Load ONLY current tenant's active catalog products
            var catalogRaw = await _db.Products
                .AsNoTracking()
                .Where(p => p.TenantId == tenantId && !p.IsDeleted)
                .Select(p => new CatalogProductCandidate
                {
                    Id = p.Id,
                    Name = p.Name ?? string.Empty,
                    ItemCode = p.ItemCode,
                    Brand = p.Brand,
                    Description = p.Description,
                    Price = p.Price,
                    PriceAED = p.PriceAED
                })
                .ToListAsync(ct);

            var activeProductIds = catalogRaw.Select(p => p.Id).ToHashSet();
            var pricedCatalog = catalogRaw
                .Where(p => p.Price > 0 || (p.PriceAED.HasValue && p.PriceAED.Value > 0))
                .ToList();

            foreach (var h in historicalRaw)
            {
                h.Tokens = Tokenize(h.Description);
            }

            foreach (var p in pricedCatalog)
            {
                p.PrimaryTokens = Tokenize($"{p.ItemCode} {p.Name}");
                p.FullTokens = Tokenize($"{p.ItemCode} {p.Brand} {p.Name} {p.Description}");
            }

            var createItems = new List<CreateQuotationItemDto>(validLines.Count);
            var lineDecisions = new List<LineMatchDecision>(validLines.Count);

            int historicalMatchedCount = 0;
            int catalogMatchedCount = 0;
            int unmatchedCount = 0;
            var now = DateTime.UtcNow;

            for (int idx = 0; idx < validLines.Count; idx++)
            {
                var line = validLines[idx];
                var queryTokens = Tokenize(line.Description);

                // Score historical quotation items
                HistoricalItemCandidate? bestHist = null;
                double bestHistScore = 0.0;

                foreach (var h in historicalRaw)
                {
                    double baseSim = ComputeSimilarity(queryTokens, h.Tokens);
                    if (baseSim < 0.25) continue;

                    double score = baseSim;
                    if (h.CustomerId == customer.Id)
                        score += 0.18; // Customer historical rate affinity!
                    if (h.Status == QuotationStatus.Approved)
                        score += 0.08;

                    double ageDays = Math.Max(0, (now - h.CreatedAt).TotalDays);
                    double recency = Math.Clamp(1.0 - (ageDays / 730.0), 0.0, 1.0) * 0.02;
                    score += recency;

                    if (score > bestHistScore)
                    {
                        bestHistScore = score;
                        bestHist = h;
                    }
                }

                if (bestHist != null && bestHistScore >= 0.44)
                {
                    historicalMatchedCount++;
                    var matchSource = bestHist.CustomerId == customer.Id
                        ? "HistoricalCustomerQuote"
                        : "HistoricalCompanyQuote";

                    double clampedConf = Math.Round(Math.Min(0.99, bestHistScore), 2);
                    int confPct = (int)Math.Round(Math.Min(0.99, bestHistScore) * 100);
                    int? safeProdId = bestHist.ProductId.HasValue && activeProductIds.Contains(bestHist.ProductId.Value)
                        ? bestHist.ProductId
                        : null;
                    string itemType = bestHist.ItemType == ItemType.Imported ? "Imported" : "Local";
                    string remarks = $"Matched {bestHist.QuoteNumber} @ {currency} {bestHist.UnitPrice:N2} ({confPct}%)";

                    createItems.Add(new CreateQuotationItemDto
                    {
                        ProductId = safeProdId,
                        Quantity = Math.Max(1, line.Quantity),
                        ItemType = itemType,
                        ServiceName = line.Description,
                        ReferenceNumber = line.ReferenceNumber,
                        Unit = string.IsNullOrWhiteSpace(line.Unit) ? (bestHist.Unit ?? "Nos") : line.Unit,
                        OverridePrice = bestHist.OriginalPrice > 0 ? bestHist.OriginalPrice : bestHist.UnitPrice,
                        FinalPriceOverride = bestHist.UnitPrice,
                        Remarks = remarks
                    });

                    lineDecisions.Add(new LineMatchDecision
                    {
                        Line = line,
                        MatchedDescription = bestHist.Description,
                        MatchSource = matchSource,
                        Confidence = clampedConf,
                        ConfidencePercent = confPct,
                        ProductId = safeProdId,
                        ItemType = itemType,
                        SourceReference = bestHist.QuoteNumber,
                        Remarks = remarks
                    });
                    continue;
                }

                // Score catalog products
                CatalogProductCandidate? bestProd = null;
                double bestProdScore = 0.0;

                foreach (var p in pricedCatalog)
                {
                    double s1 = ComputeSimilarity(queryTokens, p.PrimaryTokens);
                    double s2 = ComputeSimilarity(queryTokens, p.FullTokens);
                    double score = Math.Max(s1, s2);
                    if (score > bestProdScore)
                    {
                        bestProdScore = score;
                        bestProd = p;
                    }
                }

                if (bestProd != null && bestProdScore >= 0.40)
                {
                    catalogMatchedCount++;
                    double clampedConf = Math.Round(Math.Min(0.99, bestProdScore), 2);
                    int confPct = (int)Math.Round(Math.Min(0.99, bestProdScore) * 100);
                    string itemType = (bestProd.PriceAED.HasValue && bestProd.PriceAED.Value > 0 && bestProd.Price <= 0)
                        ? "Imported"
                        : "Local";
                    string sourceRef = !string.IsNullOrWhiteSpace(bestProd.ItemCode)
                        ? bestProd.ItemCode!
                        : $"PRD-{bestProd.Id}";
                    string remarks = $"Matched catalog {bestProd.Name} ({confPct}%)";

                    createItems.Add(new CreateQuotationItemDto
                    {
                        ProductId = bestProd.Id,
                        Quantity = Math.Max(1, line.Quantity),
                        ItemType = itemType,
                        ServiceName = line.Description,
                        ReferenceNumber = line.ReferenceNumber,
                        Unit = string.IsNullOrWhiteSpace(line.Unit) ? "Nos" : line.Unit,
                        FinalPriceOverride = null, // QuotationService computes marked-up selling price
                        Remarks = remarks
                    });

                    lineDecisions.Add(new LineMatchDecision
                    {
                        Line = line,
                        MatchedDescription = bestProd.Name,
                        MatchSource = "ProductCatalog",
                        Confidence = clampedConf,
                        ConfidencePercent = confPct,
                        ProductId = bestProd.Id,
                        ItemType = itemType,
                        SourceReference = sourceRef,
                        Remarks = remarks
                    });
                    continue;
                }

                // Unmatched -> flag for estimator review at PKR 0
                unmatchedCount++;
                const string unmatchedRemarks = "[Review Pricing] Unmatched BOQ item";
                createItems.Add(new CreateQuotationItemDto
                {
                    ProductId = null,
                    Quantity = Math.Max(1, line.Quantity),
                    ItemType = "Local",
                    ServiceName = line.Description,
                    ReferenceNumber = line.ReferenceNumber,
                    Unit = string.IsNullOrWhiteSpace(line.Unit) ? "Nos" : line.Unit,
                    FinalPriceOverride = 0m,
                    Remarks = unmatchedRemarks
                });

                lineDecisions.Add(new LineMatchDecision
                {
                    Line = line,
                    MatchSource = "UnmatchedReviewRequired",
                    Confidence = 0.0,
                    ConfidencePercent = 0,
                    ProductId = null,
                    ItemType = "Local",
                    SourceReference = null,
                    Remarks = unmatchedRemarks
                });
            }

            bool hasImported = createItems.Any(i => i.ItemType == "Imported");
            bool hasLocal = createItems.Any(i => i.ItemType == "Local");
            string quoteMode = hasImported && hasLocal ? "Imported,Local" : (hasImported ? "Imported" : "Local");

            var createDto = new CreateQuotationDto
            {
                CustomerId = customer.Id,
                SiteId = validSiteId,
                Currency = currency,
                ExchangeRate = 1.0m,
                GSTPercentage = gstPercent,
                QuoteMode = quoteMode,
                ProjectCode = string.IsNullOrWhiteSpace(options.ProjectCode) ? "FPS" : options.ProjectCode.Trim(),
                QuoteHeadline = string.IsNullOrWhiteSpace(options.QuoteHeadline)
                    ? $"BOQ Draft Quotation — {customerDisplayName}"
                    : options.QuoteHeadline.Trim(),
                BoqReferenceNumber = options.BoqReferenceNumber,
                Items = createItems
            };

            var createdQuote = await _quotationService.CreateQuoteAsync(createDto);

            var responseItems = new List<BoqMatchedItemDto>(lineDecisions.Count);
            for (int i = 0; i < lineDecisions.Count; i++)
            {
                var dec = lineDecisions[i];
                var createdItem = i < createdQuote.Items.Count ? createdQuote.Items[i] : null;
                decimal unitPrice = createdItem?.UnitPrice ?? 0m;
                decimal lineTotal = createdItem?.LineTotal ?? (unitPrice * dec.Line.Quantity);

                responseItems.Add(new BoqMatchedItemDto
                {
                    LineNumber = i + 1,
                    ReferenceNumber = dec.Line.ReferenceNumber,
                    Description = dec.Line.Description,
                    BoqDescription = dec.Line.Description,
                    MatchedDescription = dec.MatchedDescription,
                    Unit = string.IsNullOrWhiteSpace(dec.Line.Unit) ? "Nos" : dec.Line.Unit,
                    Quantity = dec.Line.Quantity,
                    UnitPrice = unitPrice,
                    LineTotal = lineTotal,
                    MatchSource = dec.MatchSource,
                    Confidence = dec.Confidence,
                    ConfidencePercent = dec.ConfidencePercent,
                    ProductId = dec.ProductId,
                    ItemType = dec.ItemType,
                    SourceReference = dec.SourceReference,
                    Remarks = dec.Remarks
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
                HistoricalMatchedCount = historicalMatchedCount,
                CatalogMatchedCount = catalogMatchedCount,
                UnmatchedCount = unmatchedCount,
                SubTotal = createdQuote.SubTotal,
                GstAmount = createdQuote.GSTAmount,
                GrandTotal = createdQuote.GrandTotal,
                Currency = createdQuote.Currency,
                Items = responseItems
            };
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
                CompanyName = "Draft BOQ Client",
                Name = "Draft BOQ Client",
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
                throw new UnauthorizedAccessException("You do not have permission to generate quotations from BOQs.");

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

            // Extract model/part numbers containing digits (e.g. "63-1052", "fk102", "fsp-851")
            foreach (Match m in Regex.Matches(lower, @"\b([a-z0-9]+(?:[-/][a-z0-9]+)*)\b"))
            {
                var tok = m.Groups[1].Value;
                if (tok.Length >= 4 && tok.Any(char.IsDigit) && (tok.Any(char.IsLetter) || tok.Contains('-')))
                {
                    // Skip common voltage/frequency tokens so "220v" doesn't act as a unique part number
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

            if (query.ModelTokens.Count > 0 && candidate.ModelTokens.Count > 0 && query.ModelTokens.Overlaps(candidate.ModelTokens))
            {
                score += 0.35;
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

        private sealed class HistoricalItemCandidate
        {
            public string QuoteNumber { get; set; } = string.Empty;
            public int CustomerId { get; set; }
            public QuotationStatus Status { get; set; }
            public DateTime CreatedAt { get; set; }
            public string Description { get; set; } = string.Empty;
            public decimal UnitPrice { get; set; }
            public decimal OriginalPrice { get; set; }
            public int? ProductId { get; set; }
            public ItemType ItemType { get; set; }
            public string? Unit { get; set; }
            public TokenizedText Tokens { get; set; } = new();
        }

        private sealed class CatalogProductCandidate
        {
            public int Id { get; set; }
            public string Name { get; set; } = string.Empty;
            public string? ItemCode { get; set; }
            public string? Brand { get; set; }
            public string? Description { get; set; }
            public decimal Price { get; set; }
            public decimal? PriceAED { get; set; }
            public TokenizedText PrimaryTokens { get; set; } = new();
            public TokenizedText FullTokens { get; set; } = new();
        }

        private sealed class LineMatchDecision
        {
            public BoqExtractedLine Line { get; set; } = new();
            public string? MatchedDescription { get; set; }
            public string MatchSource { get; set; } = "UnmatchedReviewRequired";
            public double Confidence { get; set; }
            public int ConfidencePercent { get; set; }
            public int? ProductId { get; set; }
            public string ItemType { get; set; } = "Local";
            public string? SourceReference { get; set; }
            public string? Remarks { get; set; }
        }
    }
}
