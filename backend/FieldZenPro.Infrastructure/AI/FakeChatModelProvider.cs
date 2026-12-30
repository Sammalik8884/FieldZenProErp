using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;

namespace FieldZenPro.Infrastructure.AI
{
    /// <summary>
    /// Deterministic local provider used when AI:Provider == "Fake" (integration tests & offline E2E).
    /// Exercises the real tenant- & role-scoped ZenToolExecutor and formats factual markdown responses.
    /// </summary>
    public class FakeChatModelProvider : IChatModelProvider
    {
        private readonly AiOptions _options;

        public FakeChatModelProvider(AiOptions options)
        {
            _options = options;
        }

        public string ProviderName => "Fake";
        public string ModelName => _options.ResolvedModel;
        public bool IsConfigured => true;

        public async Task<AiChatCompletionResult> CompleteChatAsync(
            string systemInstruction,
            IReadOnlyList<AiChatTurnMessage> history,
            IZenToolExecutor toolExecutor,
            CancellationToken ct = default)
        {
            var prompt = history.LastOrDefault(m => string.Equals(m.Role, "user", StringComparison.OrdinalIgnoreCase))?.Content
                         ?? string.Empty;
            var lower = prompt.ToLowerInvariant();

            var result = new AiChatCompletionResult();
            var reply = new StringBuilder();

            string tenantCurrency = "PKR";
            string defaultCity = "Lahore";
            try
            {
                var metaJson = await toolExecutor.ExecuteToolAsync("get_company_overview", "{}", ct);
                using var metaDoc = JsonDocument.Parse(metaJson);
                if (metaDoc.RootElement.TryGetProperty("currency", out var curEl) && !string.IsNullOrWhiteSpace(curEl.GetString()))
                    tenantCurrency = curEl.GetString()!.Trim().ToUpperInvariant();
                if (metaDoc.RootElement.TryGetProperty("defaultCity", out var cityEl) && !string.IsNullOrWhiteSpace(cityEl.GetString()))
                    defaultCity = cityEl.GetString()!.Trim();
            }
            catch
            {
                // Keep PKR / Lahore defaults if unauthenticated or unavailable
            }

            async Task<JsonElement> CallToolAsync(string name, object args)
            {
                var argsJson = JsonSerializer.Serialize(args);
                var resJson = await toolExecutor.ExecuteToolAsync(name, argsJson, ct);
                result.ToolCalls.Add(new AiToolCallRecord
                {
                    Name = name,
                    Summary = ZenToolExecutor.DescribeToolCall(name),
                    ArgumentsJson = argsJson,
                    ResultJson = resJson
                });
                return JsonSerializer.Deserialize<JsonElement>(resJson);
            }

            // ── 1. Write-proposal intents ────────────────────────────────────────
            if (ContainsAny(lower, "create arf", "propose arf", "new arf", "request advance"))
            {
                decimal amount = ExtractFirstNumber(prompt) ?? 15000m;
                string purpose = ExtractQuotedText(prompt) ?? "Site operational advance";
                var toolRes = await CallToolAsync("propose_create_arf", new
                {
                    purposeOfAdvance = purpose,
                    advanceRequested = amount
                });
                AppendProposalSummary(reply, toolRes);
            }
            else if (ContainsAny(lower, "create customer", "add client", "add customer", "new customer", "propose customer", "propose a new client", "new client", "propose client"))
            {
                string companyName = ExtractQuotedText(prompt)
                                     ?? ExtractAfterPhrase(prompt, "create customer", "add client", "add customer", "new customer")
                                     ?? "Zen Test Client";
                if (companyName.StartsWith("record for ", StringComparison.OrdinalIgnoreCase))
                    companyName = companyName.Substring("record for ".Length).Trim() + " Engineering";
                var toolRes = await CallToolAsync("propose_create_customer", new
                {
                    companyName,
                    contactPerson = "Primary Contact",
                    city = defaultCity
                });
                AppendProposalSummary(reply, toolRes);
            }
            else if (ContainsAny(lower, "create quote", "generate quote", "draft quotation", "create quotation", "propose quote"))
            {
                int customerId = 0;
                var custRes = await CallToolAsync("query_customers_and_sites", new { query = "", limit = 5 });
                if (custRes.TryGetProperty("customers", out var custArr) &&
                    custArr.ValueKind == JsonValueKind.Array &&
                    custArr.GetArrayLength() > 0 &&
                    custArr[0].TryGetProperty("id", out var cidEl))
                {
                    customerId = cidEl.GetInt32();
                }

                string headline = ExtractQuotedText(prompt) ?? string.Empty;
                var parsedBoqLines = BoqTextParser.ParseTextLines(prompt);
                object itemsPayload;
                if (parsedBoqLines.Count > 0 && (prompt.Contains('|') || prompt.Contains('\n')))
                {
                    itemsPayload = parsedBoqLines.Select(l => new
                    {
                        description = l.Description,
                        quantity = l.Quantity,
                        unit = string.IsNullOrWhiteSpace(l.Unit) ? "Nos" : l.Unit,
                        referenceNumber = l.ReferenceNumber
                    }).ToArray();
                }
                else
                {
                    itemsPayload = new[]
                    {
                        new { description = "Standard Fire Protection Supply & Testing", quantity = 1, unitPrice = 25000m, unit = "Lot" }
                    };
                }

                var toolRes = await CallToolAsync("propose_create_draft_quotation", new
                {
                    customerId,
                    quoteHeadline = headline,
                    items = itemsPayload
                });
                AppendProposalSummary(reply, toolRes);
            }
            else if (ContainsAny(lower, "create work order", "dispatch job", "new work order", "propose work order"))
            {
                int customerId = 0;
                var custRes = await CallToolAsync("query_customers_and_sites", new { query = "", limit = 5 });
                if (custRes.TryGetProperty("customers", out var custArr) &&
                    custArr.ValueKind == JsonValueKind.Array &&
                    custArr.GetArrayLength() > 0 &&
                    custArr[0].TryGetProperty("id", out var cidEl))
                {
                    customerId = cidEl.GetInt32();
                }

                string description = ExtractQuotedText(prompt) ?? "Scheduled site inspection & maintenance";
                var toolRes = await CallToolAsync("propose_create_work_order", new
                {
                    customerId,
                    description
                });
                AppendProposalSummary(reply, toolRes);
            }
            else if (ContainsAny(lower, "set ai limit", "update ai quota", "set monthly ai limit", "update ai limit"))
            {
                int quota = (int)(ExtractFirstNumber(prompt) ?? 1000m);
                var toolRes = await CallToolAsync("propose_update_ai_quota", new
                {
                    companyMonthlyQuota = quota
                });
                AppendProposalSummary(reply, toolRes);
            }
            else
            {
                // ── 2. Read intents (supports multi-topic queries cleanly) ───────
                bool matchedAnyRead = false;

                if (ContainsAny(lower, "arf", "advance"))
                {
                    matchedAnyRead = true;
                    var arfRes = await CallToolAsync("query_arfs", new { query = "", status = "", limit = 15 });
                    FormatArfsSection(reply, arfRes, tenantCurrency);
                }

                if (ContainsAny(lower, "sales invoice", "salesinvoice", "invoice", "invoices"))
                {
                    matchedAnyRead = true;
                    var invRes = await CallToolAsync("query_sales_invoices", new { query = "", limit = 15 });
                    FormatSalesInvoicesSection(reply, invRes, tenantCurrency);
                }

                if (ContainsAny(lower, "cheque", "cheques", "treasury"))
                {
                    matchedAnyRead = true;
                    var chqRes = await CallToolAsync("query_cheques_and_treasury", new { query = "", limit = 15 });
                    FormatChequesSection(reply, chqRes, tenantCurrency);
                }

                if (ContainsAny(lower, "procurement", "purchase order", "purchase orders", "requisition", "pos"))
                {
                    matchedAnyRead = true;
                    var procRes = await CallToolAsync("query_procurement_and_pos", new { query = "", limit = 15 });
                    FormatProcurementSection(reply, procRes, tenantCurrency);
                }

                if (ContainsAny(lower, "lead", "leads", "boq submittal", "my leads"))
                {
                    matchedAnyRead = true;
                    var leadRes = await CallToolAsync("query_sales_leads_and_boqs", new { query = "", status = "", limit = 15 });
                    FormatSalesLeadsSection(reply, leadRes);
                }

                if (ContainsAny(lower, "quote", "quotation", "quotations", "price", "pricing"))
                {
                    matchedAnyRead = true;
                    var quoteRes = await CallToolAsync("search_quotations_and_history", new { query = "", customerName = "", status = "", limit = 15 });
                    FormatQuotationsSection(reply, quoteRes, tenantCurrency);
                }

                if (ContainsAny(lower, "expense", "expenses"))
                {
                    matchedAnyRead = true;
                    var expRes = await CallToolAsync("query_expenses", new { status = "", limit = 15 });
                    FormatExpensesSection(reply, expRes, tenantCurrency);
                }

                if (ContainsAny(lower, "product", "catalog", "stock", "inventory", "warehouse", "tool"))
                {
                    matchedAnyRead = true;
                    var prodRes = await CallToolAsync("search_products_catalog", new { query = "", limit = 15 });
                    var invRes = await CallToolAsync("query_inventory_and_store", new { query = "", lowStockOnly = lower.Contains("low stock") });
                    FormatProductsAndInventorySection(reply, prodRes, invRes, tenantCurrency);
                }

                if (ContainsAny(lower, "customer", "customers", "client", "clients", "site", "sites"))
                {
                    matchedAnyRead = true;
                    var csRes = await CallToolAsync("query_customers_and_sites", new { query = "", limit = 15 });
                    FormatCustomersSection(reply, csRes);
                }

                if (ContainsAny(lower, "work order", "work orders", "jobs", "technician"))
                {
                    matchedAnyRead = true;
                    var woRes = await CallToolAsync("query_work_orders", new { query = "", status = "", limit = 15 });
                    FormatWorkOrdersSection(reply, woRes);
                }

                if (!matchedAnyRead)
                {
                    var ovRes = await CallToolAsync("get_company_overview", new { });
                    FormatOverviewSection(reply, ovRes);
                }
            }

            result.Content = reply.ToString().Trim();
            result.CreatedProposalIds = toolExecutor.CreatedProposalIds.ToList();
            result.PromptTokens = Math.Max(24, prompt.Length / 3);
            result.CompletionTokens = Math.Max(32, result.Content.Length / 3);
            return result;
        }

        public Task<List<BoqExtractedLine>> ExtractBoqLinesFromMediaAsync(
            byte[] bytes,
            string mimeType,
            string fileName,
            CancellationToken ct = default)
        {
            var readable = BoqTextParser.ExtractReadableTextFromBytes(bytes);
            var lines = BoqTextParser.ParseJsonArrayOrText(readable);
            return Task.FromResult(lines);
        }

        private static bool ContainsAny(string text, params string[] terms) =>
            terms.Any(t => text.Contains(t, StringComparison.OrdinalIgnoreCase));

        private static string? ExtractQuotedText(string text)
        {
            var m = Regex.Match(text, "\"([^\"]{2,200})\"|'([^']{2,200})'");
            if (!m.Success) return null;
            var val = !string.IsNullOrWhiteSpace(m.Groups[1].Value) ? m.Groups[1].Value : m.Groups[2].Value;
            return string.IsNullOrWhiteSpace(val) ? null : val.Trim();
        }

        private static string? ExtractAfterPhrase(string text, params string[] phrases)
        {
            foreach (var p in phrases)
            {
                int idx = text.IndexOf(p, StringComparison.OrdinalIgnoreCase);
                if (idx >= 0)
                {
                    var rest = text.Substring(idx + p.Length).Trim().Trim(':', '-', '"', '\'', '.');
                    if (!string.IsNullOrWhiteSpace(rest) && rest.Length <= 120)
                        return rest;
                }
            }
            return null;
        }

        private static decimal? ExtractFirstNumber(string text)
        {
            var m = Regex.Match(text.Replace(",", ""), @"\b(\d{3,9}(?:\.\d{1,2})?)\b");
            if (m.Success && decimal.TryParse(m.Groups[1].Value, NumberStyles.Number, CultureInfo.InvariantCulture, out var d))
                return d;
            return null;
        }

        private static void AppendProposalSummary(StringBuilder sb, JsonElement res)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"**Action Blocked:** {err.GetString()}");
                return;
            }

            var propRoot = res.TryGetProperty("proposal", out var nestedProp) && nestedProp.ValueKind == JsonValueKind.Object
                ? nestedProp
                : res;
            var summary = propRoot.TryGetProperty("summary", out var s) ? s.GetString() : "Action proposal prepared";
            sb.AppendLine("### Draft Proposal Ready");
            sb.AppendLine($"- **Summary:** {summary}");
            if (res.TryGetProperty("unmatchedItems", out var umArr) &&
                umArr.ValueKind == JsonValueKind.Array &&
                umArr.GetArrayLength() > 0)
            {
                var missingNames = umArr.EnumerateArray()
                    .Select(x => x.GetString())
                    .Where(x => !string.IsNullOrWhiteSpace(x))
                    .ToList();
                if (missingNames.Count > 0)
                {
                    sb.AppendLine($"- **Highlighted Missing Items (Not in Database — Needs Price in Draft):** {string.Join(", ", missingNames)}");
                }
            }
            sb.AppendLine("- **Status:** Pending your confirmation. Click **Confirm & Execute** below to create.");
        }

        private static void FormatArfsSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Amount Request Forms (ARFs)");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- {err.GetString()}");
                return;
            }

            if (!res.TryGetProperty("arfs", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No matching ARFs found for your account.");
                return;
            }

            foreach (var item in arr.EnumerateArray())
            {
                var num = GetStr(item, "arfNumber");
                var emp = GetStr(item, "employeeName");
                var status = GetStr(item, "status");
                var purpose = GetStr(item, "purposeOfAdvance");
                var amt = GetDec(item, "advanceRequested");
                sb.AppendLine($"- **{num}** — {emp} | Status: **{status}** | Amount: **{currency} {amt:N2}** | Purpose: {purpose}");
            }
            sb.AppendLine();
        }

        private static void FormatQuotationsSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Quotations & Historical Pricing");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }
            if (res.TryGetProperty("quotations", out var quotes) && quotes.ValueKind == JsonValueKind.Array && quotes.GetArrayLength() > 0)
            {
                foreach (var q in quotes.EnumerateArray())
                {
                    var qn = GetStr(q, "quoteNumber");
                    var cust = GetStr(q, "customerName");
                    var st = GetStr(q, "status");
                    var cur = GetStr(q, "currency", currency);
                    var total = GetDec(q, "grandTotal");
                    sb.AppendLine($"- **{qn}** — {cust} | Status: **{st}** | Total: **{cur} {total:N2}**");
                }
            }
            else
            {
                sb.AppendLine("- No visible quotations found.");
            }

            if (res.TryGetProperty("historicalItemPrices", out var items) && items.ValueKind == JsonValueKind.Array && items.GetArrayLength() > 0)
            {
                sb.AppendLine("\n**Historical Line Item Prices:**");
                foreach (var i in items.EnumerateArray().Take(10))
                {
                    var desc = GetStr(i, "description");
                    var qn = GetStr(i, "quoteNumber");
                    var cust = GetStr(i, "customerName");
                    var price = GetDec(i, "unitPrice");
                    sb.AppendLine($"- {desc} — **{currency} {price:N2}** (Ref: {qn}, {cust})");
                }
            }
            sb.AppendLine();
        }

        private static void FormatSalesInvoicesSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Sales Invoices");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**: You do not have capability to view sales invoices.");
                sb.AppendLine();
                return;
            }

            if (!res.TryGetProperty("invoices", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No sales invoices found.");
                sb.AppendLine();
                return;
            }

            foreach (var inv in arr.EnumerateArray())
            {
                var num = GetStr(inv, "invoiceNumber");
                var cust = GetStr(inv, "customerName");
                var total = GetDec(inv, "grandTotal");
                sb.AppendLine($"- **{num}** — {cust} | Grand Total: **{currency} {total:N2}**");
            }
            sb.AppendLine();
        }

        private static void FormatExpensesSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Expenses");
            if (!res.TryGetProperty("expenses", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No visible expense records found.");
                sb.AppendLine();
                return;
            }

            foreach (var e in arr.EnumerateArray())
            {
                var id = e.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : 0;
                var by = GetStr(e, "createdByEmail");
                var st = GetStr(e, "status");
                var amt = GetDec(e, "totalAmount");
                sb.AppendLine($"- **EXP-{id}** — {by} | Status: **{st}** | Total: **{currency} {amt:N2}**");
            }
            sb.AppendLine();
        }

        private static void FormatProductsAndInventorySection(StringBuilder sb, JsonElement prodRes, JsonElement invRes, string currency)
        {
            sb.AppendLine("### Product Catalog & Store Inventory");
            if (prodRes.TryGetProperty("products", out var prods) && prods.ValueKind == JsonValueKind.Array && prods.GetArrayLength() > 0)
            {
                foreach (var p in prods.EnumerateArray())
                {
                    var code = GetStr(p, "itemCode", "N/A");
                    var name = GetStr(p, "name");
                    var price = GetDec(p, "price");
                    sb.AppendLine($"- **[{code}] {name}** — {currency} {price:N2}");
                }
            }
            else
            {
                sb.AppendLine("- No catalog products found.");
            }

            if (invRes.TryGetProperty("error", out var invErr))
            {
                sb.AppendLine($"\n**Inventory Access:** {invErr.GetString()}");
            }
            else if (invRes.TryGetProperty("storeTools", out var tools) && tools.ValueKind == JsonValueKind.Array && tools.GetArrayLength() > 0)
            {
                sb.AppendLine("\n**Store Tools:**");
                foreach (var t in tools.EnumerateArray())
                {
                    var desc = GetStr(t, "description");
                    var cur = t.TryGetProperty("currentQuantity", out var cq) ? cq.GetInt32() : 0;
                    var tot = t.TryGetProperty("totalQuantity", out var tq) ? tq.GetInt32() : 0;
                    sb.AppendLine($"- {desc}: **{cur}/{tot}** available");
                }
            }
            sb.AppendLine();
        }

        private static void FormatCustomersSection(StringBuilder sb, JsonElement res)
        {
            sb.AppendLine("### Customers & Sites");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }
            if (res.TryGetProperty("customers", out var custs) && custs.ValueKind == JsonValueKind.Array && custs.GetArrayLength() > 0)
            {
                foreach (var c in custs.EnumerateArray())
                {
                    var name = GetStr(c, "companyName");
                    if (string.IsNullOrWhiteSpace(name)) name = GetStr(c, "name");
                    sb.AppendLine($"- **{name}**");
                }
            }
            else
            {
                sb.AppendLine("- No customers found.");
            }
            sb.AppendLine();
        }

        private static void FormatWorkOrdersSection(StringBuilder sb, JsonElement res)
        {
            sb.AppendLine("### Work Orders");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }
            if (!res.TryGetProperty("workOrders", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No work orders found.");
                sb.AppendLine();
                return;
            }

            foreach (var w in arr.EnumerateArray())
            {
                var job = GetStr(w, "jobNumber", "WO");
                var desc = GetStr(w, "description");
                var st = GetStr(w, "status");
                sb.AppendLine($"- **{job}** — {desc} ({st})");
            }
            sb.AppendLine();
        }

        private static void FormatChequesSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Cheque Ledger & Treasury");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }

            if (!res.TryGetProperty("cheques", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No cheques found.");
                sb.AppendLine();
                return;
            }

            foreach (var c in arr.EnumerateArray())
            {
                var num = GetStr(c, "chequeNumber");
                var bank = GetStr(c, "bankName");
                var rem = GetDec(c, "remainingBalance");
                sb.AppendLine($"- **{num}** ({bank}) | Remaining Balance: **{currency} {rem:N2}**");
            }
            sb.AppendLine();
        }

        private static void FormatProcurementSection(StringBuilder sb, JsonElement res, string currency)
        {
            sb.AppendLine("### Procurement & Purchase Orders");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }

            bool any = false;
            if (res.TryGetProperty("requisitions", out var reqs) && reqs.ValueKind == JsonValueKind.Array && reqs.GetArrayLength() > 0)
            {
                any = true;
                foreach (var r in reqs.EnumerateArray())
                {
                    sb.AppendLine($"- **{GetStr(r, "procurementNumber")}** — {GetStr(r, "supervisorName")} ({GetStr(r, "status")})");
                }
            }
            if (res.TryGetProperty("purchaseOrders", out var pos) && pos.ValueKind == JsonValueKind.Array && pos.GetArrayLength() > 0)
            {
                any = true;
                foreach (var po in pos.EnumerateArray())
                {
                    sb.AppendLine($"- **{GetStr(po, "poNumber")}** — {GetStr(po, "vendorName")} | Total: **{currency} {GetDec(po, "totalAmount"):N2}** ({GetStr(po, "status")})");
                }
            }
            if (!any)
            {
                sb.AppendLine("- No procurement records found.");
            }
            sb.AppendLine();
        }

        private static void FormatSalesLeadsSection(StringBuilder sb, JsonElement res)
        {
            sb.AppendLine("### Sales Leads & BOQ Submittals");
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine($"- **{err.GetString()}**");
                sb.AppendLine();
                return;
            }

            if (!res.TryGetProperty("leads", out var arr) || arr.ValueKind != JsonValueKind.Array || arr.GetArrayLength() == 0)
            {
                sb.AppendLine("- No visible sales leads found.");
                sb.AppendLine();
                return;
            }

            foreach (var l in arr.EnumerateArray())
            {
                sb.AppendLine($"- **{GetStr(l, "leadNumber")}** — {GetStr(l, "customerName")} ({GetStr(l, "status")})");
            }
            sb.AppendLine();
        }

        private static void FormatOverviewSection(StringBuilder sb, JsonElement res)
        {
            var displayName = GetStr(res, "displayName", "Company");
            var currency = GetStr(res, "currency", "PKR");
            sb.AppendLine($"### {displayName} — Executive Snapshot");
            sb.AppendLine($"- **Default Currency:** {currency}");

            if (res.TryGetProperty("counts", out var counts) && counts.ValueKind == JsonValueKind.Object)
            {
                sb.AppendLine($"- **Customers:** {GetInt(counts, "customers")} | **Sites:** {GetInt(counts, "sites")} | **Catalog Products:** {GetInt(counts, "products")}");
                sb.AppendLine($"- **Quotations:** {GetInt(counts, "quotations")} | **Pending ARFs:** {GetInt(counts, "pendingArfs")} | **Pending Expenses:** {GetInt(counts, "pendingExpenses")} | **Open Work Orders:** {GetInt(counts, "openWorkOrders")}");
            }
        }

        private static string GetStr(JsonElement obj, string prop, string fallback = "") =>
            obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.String
                ? el.GetString() ?? fallback
                : fallback;

        private static decimal GetDec(JsonElement obj, string prop) =>
            obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.Number && el.TryGetDecimal(out var d)
                ? d
                : 0m;

        private static int GetInt(JsonElement obj, string prop) =>
            obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var i)
                ? i
                : 0;
    }
}
