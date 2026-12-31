using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using FieldZenPro.Application.DTOs.AI;

namespace FieldZenPro.Infrastructure.AI
{
    public static class BoqTextParser
    {
        private static readonly HashSet<string> KnownUnits = new(StringComparer.OrdinalIgnoreCase)
        {
            "nos", "no", "no.", "nos.", "pcs", "pc", "ea", "each", "unit", "units",
            "set", "sets", "lot", "lots", "job", "jobs", "ls", "l.s", "lumpsum",
            "m", "mtr", "mtrs", "meter", "meters", "rm", "rft", "ft", "feet", "sqft", "sqm",
            "kg", "kgs", "ltr", "liter", "liters", "roll", "rolls", "box", "boxes", "pkt", "pair", "pairs", "bag", "bags"
        };

        private static readonly HashSet<string> IgnoredSummaryRows = new(StringComparer.OrdinalIgnoreCase)
        {
            "total", "sub total", "subtotal", "sub-total", "grand total", "gst", "tax", "net total", "amount",
            "total amount", "net payable", "total payable", "sales tax", "income tax", "provincial tax",
            "withholding tax", "wht", "discount", "adjustment", "rounding", "terms & conditions",
            "terms and conditions", "payment terms", "validity", "delivery", "note", "notes", "remarks"
        };

        public static string? TryDetectSectionHeaderHint(string? rawText)
        {
            if (string.IsNullOrWhiteSpace(rawText)) return null;
            var t = rawText.Trim().Trim(':', '-', '*', '#', ' ').ToLowerInvariant();
            if (t.Length < 4 || t.Length > 90) return null;

            if (Regex.IsMatch(t, @"^(?:section\s+[a-z0-9]+\s*[:\-–]\s*)?(?:imported\s+services?|services?\s*\(\s*imported\s*\))$"))
                return "ImportedService";
            if (Regex.IsMatch(t, @"^(?:section\s+[a-z0-9]+\s*[:\-–]\s*)?(?:local\s+services?|services?\s*\(\s*local\s*\))$"))
                return "LocalService";
            if (Regex.IsMatch(t, @"^(?:section\s+[a-z0-9]+\s*[:\-–]\s*)?(?:services?|installation\s*(?:,|&|and)\s*commissioning(?:\s+services?)?|testing\s*(?:,|&|and)\s*commissioning)$"))
                return "Service";
            if (Regex.IsMatch(t, @"^(?:section\s+[a-z0-9]+\s*[:\-–]\s*)?(?:supply\s+of\s+imported\s+items?|imported\s+items?|imported\s+supply|supply\s*\(\s*imported\s*\))$"))
                return "Imported";
            if (Regex.IsMatch(t, @"^(?:section\s+[a-z0-9]+\s*[:\-–]\s*)?(?:supply\s+of\s+local\s+items?|local\s+items?|local\s+supply|supply\s*\(\s*local\s*\))$"))
                return "Local";

            return null;
        }

        public static bool IsKnownUnit(string? candidate)
        {
            if (string.IsNullOrWhiteSpace(candidate)) return false;
            var cleaned = candidate.Trim().TrimEnd('.', ':');
            return KnownUnits.Contains(cleaned);
        }

        public static int NormalizeQuantity(double rawQty)
        {
            if (double.IsNaN(rawQty) || double.IsInfinity(rawQty) || rawQty <= 0)
                return 0;
            if (rawQty < 1.0)
                return 1;
            return Math.Max(1, (int)Math.Round(rawQty, MidpointRounding.AwayFromZero));
        }

        public static bool TryParseQuantityToken(string? raw, out int quantity, out string? inlineUnit)
        {
            quantity = 0;
            inlineUnit = null;
            if (string.IsNullOrWhiteSpace(raw)) return false;

            var trimmed = raw.Trim().Replace(",", "");
            if (double.TryParse(trimmed, NumberStyles.Float, CultureInfo.InvariantCulture, out var exact))
            {
                quantity = NormalizeQuantity(exact);
                return quantity > 0;
            }

            // E.g. "12 Nos" or "5 Sets" or "Qty: 10"
            var m = Regex.Match(trimmed, @"^(?:qty\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*([a-zA-Z\.]{1,10})?$", RegexOptions.IgnoreCase);
            if (m.Success && double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed))
            {
                var unitPart = m.Groups[2].Value.Trim();
                if (string.IsNullOrEmpty(unitPart) || IsKnownUnit(unitPart) || unitPart.Equals("x", StringComparison.OrdinalIgnoreCase))
                {
                    quantity = NormalizeQuantity(parsed);
                    if (IsKnownUnit(unitPart)) inlineUnit = NormalizeUnitDisplay(unitPart);
                    return quantity > 0;
                }
            }

            return false;
        }

        public static string NormalizeUnitDisplay(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "Nos";
            var t = raw.Trim();
            return t.Length <= 12 ? t : "Nos";
        }

        public static List<BoqExtractedLine> ParseJsonArrayOrText(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw))
                return new List<BoqExtractedLine>();

            var cleaned = StripMarkdownCodeFences(raw.Trim());

            int arrStart = cleaned.IndexOf('[');
            int arrEnd = cleaned.LastIndexOf(']');
            if (arrStart >= 0 && arrEnd > arrStart)
            {
                var jsonSlice = cleaned.Substring(arrStart, arrEnd - arrStart + 1);
                try
                {
                    using var doc = JsonDocument.Parse(jsonSlice);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        var list = new List<BoqExtractedLine>();
                        foreach (var el in doc.RootElement.EnumerateArray())
                        {
                            if (el.ValueKind != JsonValueKind.Object) continue;
                            var desc = GetJsonString(el, "description", "item", "particulars", "name", "specification");
                            if (string.IsNullOrWhiteSpace(desc)) continue;

                            var refNo = GetJsonString(el, "referenceNumber", "ref", "srNo", "itemNo", "code");
                            var unit = GetJsonString(el, "unit", "uom") ?? "Nos";
                            int qty = GetJsonQuantity(el, "quantity", "qty");
                            if (qty <= 0) qty = 1;

                            list.Add(new BoqExtractedLine
                            {
                                ReferenceNumber = string.IsNullOrWhiteSpace(refNo) ? null : refNo.Trim(),
                                Description = desc.Trim(),
                                Unit = NormalizeUnitDisplay(unit),
                                Quantity = qty
                            });
                        }

                        if (list.Count > 0)
                            return list;
                    }
                }
                catch (JsonException)
                {
                    // Fall through to line-by-line text parsing
                }
            }

            return ParseTextLines(cleaned);
        }

        public static List<BoqExtractedLine> ParseTextLines(string text)
        {
            var results = new List<BoqExtractedLine>();
            if (string.IsNullOrWhiteSpace(text)) return results;

            var rawLines = text
                .Replace("\r\n", "\n")
                .Replace('\r', '\n')
                .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(l => l.Trim())
                .Where(l => !string.IsNullOrWhiteSpace(l) && !l.StartsWith("```"))
                .ToList();

            if (rawLines.Count == 0) return results;

            // If lines contain explicit BOQ_LINE: markers, prioritize those lines so binary wrappers don't add noise
            var markerLines = rawLines
                .Where(l => l.Contains("BOQ_LINE:", StringComparison.OrdinalIgnoreCase))
                .Select(l =>
                {
                    int idx = l.IndexOf("BOQ_LINE:", StringComparison.OrdinalIgnoreCase);
                    return l.Substring(idx + "BOQ_LINE:".Length).Trim();
                })
                .Where(l => !string.IsNullOrWhiteSpace(l))
                .ToList();

            if (markerLines.Count > 0)
                rawLines = markerLines;

            // Detect delimiter on first line for optional header mapping
            int? headerDescIdx = null, headerQtyIdx = null, headerRefIdx = null, headerUnitIdx = null;
            char? headerDelimiter = null;

            char[] candidateDelims = { '|', '\t', ',' };
            foreach (var delim in candidateDelims)
            {
                var firstCols = SplitDelimitedLine(rawLines[0], delim);
                if (firstCols.Count >= 2 && TryDetectHeaderColumns(firstCols, out int dIdx, out int qIdx, out int? rIdx, out int? uIdx))
                {
                    headerDelimiter = delim;
                    headerDescIdx = dIdx;
                    headerQtyIdx = qIdx;
                    headerRefIdx = rIdx;
                    headerUnitIdx = uIdx;
                    break;
                }
            }

            int startRow = headerDelimiter.HasValue ? 1 : 0;
            string? currentSectionHint = null;
            for (int i = startRow; i < rawLines.Count; i++)
            {
                var line = rawLines[i];
                if (string.IsNullOrWhiteSpace(line)) continue;
                if (Regex.IsMatch(line, @"^[-=|+_\s]+$")) continue; // markdown table divider

                var directSection = TryDetectSectionHeaderHint(line);
                if (directSection != null)
                {
                    currentSectionHint = directSection;
                    continue;
                }

                if (headerDelimiter.HasValue && headerDescIdx.HasValue && headerQtyIdx.HasValue)
                {
                    var cols = SplitDelimitedLine(line, headerDelimiter.Value);
                    if (cols.Count > Math.Max(headerDescIdx.Value, headerQtyIdx.Value))
                    {
                        var desc = cols[headerDescIdx.Value].Trim();
                        var colSection = TryDetectSectionHeaderHint(desc);
                        if (colSection != null && (!TryParseQuantityToken(cols[headerQtyIdx.Value], out int secQ, out _) || secQ <= 0))
                        {
                            currentSectionHint = colSection;
                            continue;
                        }
                        if (string.IsNullOrWhiteSpace(desc) || IsSummaryRow(desc)) continue;

                        if (TryParseQuantityToken(cols[headerQtyIdx.Value], out int qty, out string? inlineUnit) && qty > 0)
                        {
                            string? refNo = headerRefIdx.HasValue && headerRefIdx.Value < cols.Count
                                ? NullIfEmpty(cols[headerRefIdx.Value])
                                : null;
                            string unit = headerUnitIdx.HasValue && headerUnitIdx.Value < cols.Count && !string.IsNullOrWhiteSpace(cols[headerUnitIdx.Value])
                                ? NormalizeUnitDisplay(cols[headerUnitIdx.Value])
                                : (inlineUnit ?? "Nos");

                            results.Add(new BoqExtractedLine
                            {
                                ReferenceNumber = refNo,
                                Description = desc,
                                Unit = unit,
                                Quantity = qty,
                                SectionItemTypeHint = currentSectionHint
                            });
                            continue;
                        }
                    }
                }

                // Delimited without header (pipe, tab, or multi-column CSV)
                char? rowDelim = line.Contains('|') ? '|' : line.Contains('\t') ? '\t' : (line.Contains(',') ? ',' : null);
                if (rowDelim.HasValue)
                {
                    var cols = SplitDelimitedLine(line, rowDelim.Value);
                    if (cols.Count >= 1)
                    {
                        var nonEmptyCols = cols.Select(c => c.Trim()).Where(c => !string.IsNullOrEmpty(c)).ToList();
                        if (nonEmptyCols.Count == 1)
                        {
                            var secOnly = TryDetectSectionHeaderHint(nonEmptyCols[0]);
                            if (secOnly != null)
                            {
                                currentSectionHint = secOnly;
                                continue;
                            }
                        }
                    }
                    if (cols.Count >= 2 && TryExtractFromColumns(cols, out var extracted))
                    {
                        extracted.SectionItemTypeHint = currentSectionHint;
                        results.Add(extracted);
                        continue;
                    }

                    // Never allow delimited table headers or summary/tax rows (e.g. "| Sub Total | | | | 380,700.00") to fall through into free-form parsing
                    var nonEmptyTrimmed = cols.Select(c => c.Trim()).Where(c => !string.IsNullOrEmpty(c)).ToList();
                    if (nonEmptyTrimmed.Count >= 2 && TryDetectHeaderColumns(nonEmptyTrimmed, out _, out _, out _, out _))
                        continue;

                    var letterCells = nonEmptyTrimmed.Where(c => c.Any(char.IsLetter) && !IsKnownUnit(c)).ToList();
                    if (letterCells.Count > 0 && letterCells.All(IsSummaryRow))
                        continue;

                    if (rowDelim.Value == '|' || rowDelim.Value == '\t')
                        continue;
                }

                // Free-form line parsing
                if (TryParseFreeformBoqLine(line, out var freeform))
                {
                    freeform.SectionItemTypeHint = currentSectionHint;
                    results.Add(freeform);
                }
            }

            return results;
        }

        public static string ExtractReadableTextFromBytes(byte[] bytes)
        {
            if (bytes == null || bytes.Length == 0) return string.Empty;

            // Try UTF-8 first for text-embedded PDFs / test media payloads
            var utf8 = Encoding.UTF8.GetString(bytes);
            if (utf8.Contains("BOQ_LINE:", StringComparison.OrdinalIgnoreCase) ||
                (utf8.Contains('[') && utf8.Contains(']') && utf8.Contains("description", StringComparison.OrdinalIgnoreCase)))
            {
                return utf8;
            }

            var sb = new StringBuilder();

            // Extract PDF literal text strings (...) if PDF header is present
            if (bytes.Length >= 5 && Encoding.ASCII.GetString(bytes, 0, 5) == "%PDF-")
            {
                var latin = Encoding.Latin1.GetString(bytes);
                foreach (Match m in Regex.Matches(latin, @"\(([^\(\)\\]{2,200})\)"))
                {
                    var val = m.Groups[1].Value.Trim();
                    if (val.Any(char.IsLetter))
                        sb.AppendLine(val);
                }
            }

            // Also collect printable ASCII runs
            var run = new StringBuilder();
            foreach (var b in bytes)
            {
                if (b == '\n' || b == '\r')
                {
                    if (run.Length >= 4)
                        sb.AppendLine(run.ToString());
                    run.Clear();
                }
                else if (b >= 32 && b <= 126)
                {
                    run.Append((char)b);
                }
                else
                {
                    if (run.Length >= 8 && run.ToString().Any(char.IsLetter))
                        sb.AppendLine(run.ToString());
                    run.Clear();
                }
            }
            if (run.Length >= 4)
                sb.AppendLine(run.ToString());

            return sb.ToString();
        }

        public static bool TryDetectHeaderColumns(
            IReadOnlyList<string> cells,
            out int descIdx,
            out int qtyIdx,
            out int? refIdx,
            out int? unitIdx)
        {
            descIdx = -1;
            qtyIdx = -1;
            refIdx = null;
            unitIdx = null;

            for (int i = 0; i < cells.Count; i++)
            {
                var h = (cells[i] ?? string.Empty).Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(h)) continue;

                if (refIdx == null && Regex.IsMatch(h, @"^(ref|reference|boq\s*ref|sr\.?|s\.?\s*no\.?|sno|s/n|item\s*(no|#|code)|code|line|#)$"))
                {
                    refIdx = i;
                    continue;
                }

                if (unitIdx == null && Regex.IsMatch(h, @"^(unit|units|uom|u\.o\.m\.?|measure)$"))
                {
                    unitIdx = i;
                    continue;
                }

                if (qtyIdx < 0 && Regex.IsMatch(h, @"\b(qty|quantity|qnty|boq\s*qty|req\.?\s*qty)\b")
                    && !h.Contains("unit qty") && !h.Contains("rate") && !h.Contains("price") && !h.Contains("amount"))
                {
                    qtyIdx = i;
                    continue;
                }

                if (descIdx < 0 && Regex.IsMatch(h, @"\b(description|particulars|specification|specifications|item|items|scope|material|equipment|service\s*name)\b")
                    && !h.Contains("no") && !h.Contains("code") && !h.Contains("rate") && !h.Contains("price") && !h.Contains("amount") && !h.Contains("total"))
                {
                    descIdx = i;
                }
            }

            return descIdx >= 0 && qtyIdx >= 0 && descIdx != qtyIdx;
        }

        public static bool IsSummaryRow(string description)
        {
            if (string.IsNullOrWhiteSpace(description)) return true;
            var norm = description.Trim().TrimEnd(':').ToLowerInvariant();
            if (IgnoredSummaryRows.Contains(norm)) return true;

            if (TryDetectSectionHeaderHint(norm) != null)
                return true;

            if (Regex.IsMatch(norm, @"^(?:sub[\s\-]*total|grand\s+total|total\s+(?:amount|price|cost|pkr|usd|aed|excl|incl|supply|supplies|services?|imported|local)|net\s+(?:total|amount|payable)|amount\s+in\s+words)\b"))
                return true;

            if (Regex.IsMatch(norm, @"^(?:\d+(?:\.\d+)?%\s*)?(?:gst|sales\s+tax|vat|income\s+tax|provincial\s+(?:sales\s+)?tax|pra|srb|kpra|bra|withholding\s+tax|wht)\b(?:\s*@?\s*\d+(?:\.\d+)?%?)?$"))
                return true;

            return false;
        }

        private static bool TryParseDecimalCell(string? raw, out decimal val)
        {
            val = 0m;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            var cleaned = Regex.Replace(raw.Trim(), @"^(?:PKR|USD|AED|SAR|EUR|GBP|Rs\.?|\$)\s*", "", RegexOptions.IgnoreCase)
                .Replace(",", "")
                .Trim();
            return decimal.TryParse(cleaned, NumberStyles.Float, CultureInfo.InvariantCulture, out val);
        }

        private static bool TryExtractFromColumns(IReadOnlyList<string> cols, out BoqExtractedLine line)
        {
            line = new BoqExtractedLine();
            var trimmed = cols.Select(c => c.Trim()).ToList();

            // Remove leading/trailing empty pipe cells (markdown tables: "| 1.1 | Smoke Detector | Nos | 10 |")
            while (trimmed.Count > 0 && string.IsNullOrEmpty(trimmed[0])) trimmed.RemoveAt(0);
            while (trimmed.Count > 0 && string.IsNullOrEmpty(trimmed[^1])) trimmed.RemoveAt(trimmed.Count - 1);
            if (trimmed.Count < 2) return false;

            if (TryDetectHeaderColumns(trimmed, out _, out _, out _, out _))
                return false;

            int qtyCol = -1;
            int parsedQty = 0;
            string? unitColVal = null;
            int unitCol = -1;

            // Find unit column first if explicit
            for (int i = 0; i < trimmed.Count; i++)
            {
                if (IsKnownUnit(trimmed[i]))
                {
                    unitCol = i;
                    unitColVal = NormalizeUnitDisplay(trimmed[i]);
                    break;
                }
            }

            int minQtyCol = trimmed.Count >= 3 ? 1 : 0;

            // Smart Quotation/BOQ table disambiguation when Rate & Amount columns exist (e.g. "1 | Smoke Detector | Nos | 10 | 23,535 | 235,350"):
            // 1) Check if 3 trailing numeric columns satisfy Qty * Rate ≈ Amount -> first of the triple is Qty!
            if (trimmed.Count >= 5)
            {
                var numericCols = new List<(int Index, decimal Value)>();
                for (int i = minQtyCol; i < trimmed.Count; i++)
                {
                    if (i == unitCol) continue;
                    if (TryParseDecimalCell(trimmed[i], out decimal dVal) && dVal >= 0m)
                        numericCols.Add((i, dVal));
                }

                if (numericCols.Count >= 3)
                {
                    for (int k = 0; k <= numericCols.Count - 3; k++)
                    {
                        var cQty = numericCols[k];
                        var cRate = numericCols[k + 1];
                        var cAmt = numericCols[k + 2];
                        if (cQty.Value > 0m && cQty.Value <= 100000m && decimal.Truncate(cQty.Value) == cQty.Value)
                        {
                            decimal expectedAmt = cQty.Value * cRate.Value;
                            if (Math.Abs(expectedAmt - cAmt.Value) <= Math.Max(2m, expectedAmt * 0.01m))
                            {
                                qtyCol = cQty.Index;
                                parsedQty = (int)cQty.Value;
                                break;
                            }
                        }
                    }
                }
            }

            // 2) If explicit Unit column was found and Qty not yet resolved, prefer column immediately adjacent to Unit!
            if (qtyCol < 0 && unitCol >= 0)
            {
                if (unitCol + 1 < trimmed.Count && TryParseQuantityToken(trimmed[unitCol + 1], out int qAfter, out string? uAfter) && qAfter > 0)
                {
                    qtyCol = unitCol + 1;
                    parsedQty = qAfter;
                    unitColVal ??= uAfter;
                }
                else if (unitCol - 1 >= minQtyCol && TryParseQuantityToken(trimmed[unitCol - 1], out int qBefore, out string? uBefore) && qBefore > 0)
                {
                    qtyCol = unitCol - 1;
                    parsedQty = qBefore;
                    unitColVal ??= uBefore;
                }
            }

            // 3) Fallback: search from right-to-left for quantity column (avoiding leading serial/ref column at index 0 when >= 3 cols)
            if (qtyCol < 0)
            {
                for (int i = trimmed.Count - 1; i >= minQtyCol; i--)
                {
                    if (i == unitCol) continue;
                    if (TryParseQuantityToken(trimmed[i], out int q, out string? inlineUnit) && q > 0)
                    {
                        qtyCol = i;
                        parsedQty = q;
                        unitColVal ??= inlineUnit;
                        break;
                    }
                }
            }

            // If 2 columns and col 0 was quantity (e.g. "10, Smoke Detector")
            if (qtyCol < 0 && trimmed.Count == 2 && TryParseQuantityToken(trimmed[0], out int q0, out string? u0) && q0 > 0)
            {
                qtyCol = 0;
                parsedQty = q0;
                unitColVal ??= u0;
            }

            if (qtyCol < 0 || parsedQty <= 0) return false;

            // Pick longest non-quantity, non-unit text column with letters as description
            int descCol = -1;
            int bestLen = 0;
            for (int i = 0; i < trimmed.Count; i++)
            {
                if (i == qtyCol || i == unitCol) continue;
                var c = trimmed[i];
                if (c.Length > bestLen && c.Any(char.IsLetter))
                {
                    bestLen = c.Length;
                    descCol = i;
                }
            }

            if (descCol < 0 || bestLen < 2) return false;
            var desc = trimmed[descCol];
            if (IsSummaryRow(desc)) return false;

            string? refNo = null;
            if (descCol > 0 && qtyCol != 0 && unitCol != 0 && !string.IsNullOrWhiteSpace(trimmed[0]) && trimmed[0].Length <= 24)
            {
                refNo = trimmed[0];
            }

            line = new BoqExtractedLine
            {
                ReferenceNumber = refNo,
                Description = desc,
                Unit = unitColVal ?? "Nos",
                Quantity = parsedQty
            };
            return true;
        }

        private static bool TryParseFreeformBoqLine(string rawLine, out BoqExtractedLine result)
        {
            result = new BoqExtractedLine();
            var line = rawLine.Trim().Trim('|', '-', '*', '•').Trim();
            if (line.Length < 3 || !line.Any(char.IsLetter)) return false;
            if (line.EndsWith(':') && !line.Any(char.IsDigit)) return false;

            // Pattern 1: "10x Fike Photoelectric Smoke Detector" or "10 x Fike Smoke Detector"
            var mPrefixQty = Regex.Match(line, @"^(\d+(?:\.\d+)?)\s*[xX]\s+(.+)$");
            if (mPrefixQty.Success && double.TryParse(mPrefixQty.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var pq))
            {
                var desc = mPrefixQty.Groups[2].Value.Trim();
                if (!IsSummaryRow(desc))
                {
                    result = new BoqExtractedLine
                    {
                        Description = desc,
                        Unit = "Nos",
                        Quantity = NormalizeQuantity(pq)
                    };
                    return result.Quantity > 0;
                }
            }

            // Optional leading reference number: "1.1 ", "1) ", "[A-1] ", "1. "
            string? refNo = null;
            var mRef = Regex.Match(line, @"^(?:\[([A-Za-z0-9\.\-_]{1,16})\]|(\d+(?:\.\d+)+|\d+)[\.\)\-:])\s+(.+)$");
            if (mRef.Success)
            {
                refNo = !string.IsNullOrEmpty(mRef.Groups[1].Value) ? mRef.Groups[1].Value : mRef.Groups[2].Value;
                line = mRef.Groups[3].Value.Trim();
            }

            // Trailing quantity pattern: "... - Qty: 12 Nos" or "... (5 Sets)" or "... - 10 Nos" or "... Qty 8"
            var mTrail = Regex.Match(
                line,
                @"^(.+?)(?:\s*[-–—,:]\s*|\s+\()(?:qty\.?\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*([A-Za-z\.]{1,10})?\)?$",
                RegexOptions.IgnoreCase);

            if (mTrail.Success && double.TryParse(mTrail.Groups[2].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var tq))
            {
                var unitCandidate = mTrail.Groups[3].Value.Trim();
                bool hasExplicitQtyWord = line.Contains("qty", StringComparison.OrdinalIgnoreCase);
                if (hasExplicitQtyWord || string.IsNullOrEmpty(unitCandidate) || IsKnownUnit(unitCandidate))
                {
                    var desc = mTrail.Groups[1].Value.Trim().TrimEnd('-', ',', ':').Trim();
                    if (desc.Length >= 3 && desc.Any(char.IsLetter) && !IsSummaryRow(desc))
                    {
                        result = new BoqExtractedLine
                        {
                            ReferenceNumber = refNo,
                            Description = desc,
                            Unit = IsKnownUnit(unitCandidate) ? NormalizeUnitDisplay(unitCandidate) : "Nos",
                            Quantity = NormalizeQuantity(tq)
                        };
                        return result.Quantity > 0;
                    }
                }
            }

            if (IsSummaryRow(line)) return false;

            result = new BoqExtractedLine
            {
                ReferenceNumber = refNo,
                Description = line,
                Unit = "Nos",
                Quantity = 1
            };
            return true;
        }

        private static List<string> SplitDelimitedLine(string line, char delimiter)
        {
            var cols = new List<string>();
            var cur = new StringBuilder();
            bool inQuotes = false;

            for (int i = 0; i < line.Length; i++)
            {
                char ch = line[i];
                if (ch == '"')
                {
                    if (inQuotes && i + 1 < line.Length && line[i + 1] == '"')
                    {
                        cur.Append('"');
                        i++;
                    }
                    else
                    {
                        inQuotes = !inQuotes;
                    }
                }
                else if (ch == delimiter && !inQuotes)
                {
                    cols.Add(cur.ToString());
                    cur.Clear();
                }
                else
                {
                    cur.Append(ch);
                }
            }

            cols.Add(cur.ToString());
            return cols;
        }

        private static string StripMarkdownCodeFences(string text)
        {
            if (!text.StartsWith("```")) return text;
            int firstNewline = text.IndexOf('\n');
            if (firstNewline < 0) return text.Trim('`');
            var body = text.Substring(firstNewline + 1);
            int closing = body.LastIndexOf("```", StringComparison.Ordinal);
            if (closing >= 0) body = body.Substring(0, closing);
            return body.Trim();
        }

        private static string? GetJsonString(JsonElement obj, params string[] names)
        {
            foreach (var prop in obj.EnumerateObject())
            {
                if (names.Any(n => string.Equals(prop.Name, n, StringComparison.OrdinalIgnoreCase)))
                {
                    return prop.Value.ValueKind switch
                    {
                        JsonValueKind.String => prop.Value.GetString(),
                        JsonValueKind.Number => prop.Value.GetRawText(),
                        _ => null
                    };
                }
            }
            return null;
        }

        private static int GetJsonQuantity(JsonElement obj, params string[] names)
        {
            foreach (var prop in obj.EnumerateObject())
            {
                if (names.Any(n => string.Equals(prop.Name, n, StringComparison.OrdinalIgnoreCase)))
                {
                    if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetDouble(out var d))
                        return NormalizeQuantity(d);
                    if (prop.Value.ValueKind == JsonValueKind.String &&
                        TryParseQuantityToken(prop.Value.GetString(), out int q, out _))
                        return q;
                }
            }
            return 1;
        }

        private static string? NullIfEmpty(string? s) =>
            string.IsNullOrWhiteSpace(s) ? null : s.Trim();
    }
}
