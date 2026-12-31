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
            else if (ContainsAny(lower, "create sales lead", "create lead", "new sales lead", "new lead", "propose sales lead", "propose lead", "log lead"))
            {
                string customerName = ExtractQuotedText(prompt)
                                      ?? ExtractAfterPhrase(prompt, "create sales lead for", "create lead for", "create sales lead", "create lead", "new sales lead", "new lead")
                                      ?? "New Prospect Co";
                var toolRes = await CallToolAsync("propose_create_sales_lead", new
                {
                    customerName,
                    city = defaultCity,
                    notes = "Initial client requirement logged via Zen AI"
                });
                AppendProposalSummary(reply, toolRes);
            }
            else if (ContainsAny(lower, "schedule meeting", "schedule visit", "add meeting", "book meeting", "calendar reminder"))
            {
                string siteOrClient = ExtractQuotedText(prompt)
                                      ?? ExtractAfterPhrase(prompt, "schedule meeting with", "schedule meeting for", "schedule meeting", "schedule visit")
                                      ?? "Client Follow-up Meeting";
                var toolRes = await CallToolAsync("propose_schedule_sales_meeting", new
                {
                    siteOrClientName = siteOrClient,
                    meetingDate = DateTime.UtcNow.AddDays(1).ToString("O")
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

                if (ContainsAny(lower, "best work", "performs best", "performed best", "top worker", "best worker", "worker performance", "team performance", "top performer", "who performed"))
                {
                    matchedAnyRead = true;
                    int months = lower.Contains("12 month") || lower.Contains("year") ? 12 : (lower.Contains("1 month") || lower.Contains("30 day") ? 1 : 6);
                    var perfRes = await CallToolAsync("query_ceo_worker_and_team_performance", new { months, limit = 15 });
                    FormatCeoWorkerPerformanceSection(reply, perfRes);
                }

                if (ContainsAny(lower, "employee directory", "payslip", "payslips", "payroll", "hrm voucher", "hrm vouchers", "application form", "vehicle travel", "hr "))
                {
                    matchedAnyRead = true;
                    var hrRes = await CallToolAsync("query_ceo_hr_employees_and_payroll", new { query = "", limit = 15 });
                    FormatCeoHrSection(reply, hrRes, tenantCurrency);
                }

                if (ContainsAny(lower, "daily progress", "dpr", "dprs", "technical handover", "handovers", "spot check", "spot checks", "material receiving", "mom ", "minutes of meeting"))
                {
                    matchedAnyRead = true;
                    var projRes = await CallToolAsync("query_ceo_projects_dpr_and_site_execution", new { query = "", days = 180, limit = 12 });
                    FormatCeoProjectsSection(reply, projRes);
                }

                if (ContainsAny(lower, "contract", "contracts", "amc", "installed asset", "assets", "toolbox talk", "safety training", "incident record", "store daily"))
                {
                    matchedAnyRead = true;
                    var compRes = await CallToolAsync("query_ceo_contracts_assets_and_hse_compliance", new { query = "", limit = 12 });
                    FormatCeoContractsAndHseSection(reply, compRes, tenantCurrency);
                }

                if (ContainsAny(lower, "supply quotation", "supply quotations", "full financial ledger", "bank account", "arf exception"))
                {
                    matchedAnyRead = true;
                    var finRes = await CallToolAsync("query_ceo_full_financial_and_commercial_ledger", new { query = "", days = 180, limit = 12 });
                    FormatCeoFinancialLedgerSection(reply, finRes, tenantCurrency);
                }

                if (ContainsAny(lower, "audit log", "audit logs", "audit trail", "system health", "system failure", "sync log"))
                {
                    matchedAnyRead = true;
                    var audRes = await CallToolAsync("query_ceo_audit_logs_and_system_health", new { query = "", days = 90, limit = 20 });
                    FormatCeoAuditSection(reply, audRes);
                }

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

                if (ContainsAny(lower, "site visit", "site visits", "visit note", "meeting note", "calendar", "upcoming meeting", "my meeting", "my meetings", "sales dashboard", "my dashboard", "sales pipeline", "my pipeline"))
                {
                    matchedAnyRead = true;
                    var spRes = await CallToolAsync("query_sales_portal_visits_and_calendar", new { query = "", limit = 15 });
                    FormatSalesPortalSection(reply, spRes, tenantCurrency);
                }

                if (ContainsAny(lower, "arf return", "arf returns", "pending upload", "pending expense upload", "unsettled arf", "missing receipt", "expense auditor"))
                {
                    matchedAnyRead = true;
                    var setRes = await CallToolAsync("query_arf_returns_and_expense_settlement", new { query = "", limit = 15 });
                    FormatArfReturnsAndSettlementSection(reply, setRes, tenantCurrency);
                }

                if (ContainsAny(lower, "leave", "application form", "application forms", "travel form", "vehicle travel", "mileage", "odometer"))
                {
                    if (!ContainsAny(lower, "employee directory", "payslip", "payslips", "payroll", "hrm voucher", "hrm vouchers"))
                    {
                        matchedAnyRead = true;
                        var sfRes = await CallToolAsync("query_staff_forms_and_vehicle_travel", new { query = "", limit = 15 });
                        FormatStaffFormsSection(reply, sfRes);
                    }
                }

                if (ContainsAny(lower, "vendor", "vendors", "store log", "daily store"))
                {
                    matchedAnyRead = true;
                    var rcRes = await CallToolAsync("query_role_projects_contracts_and_store_logs", new { query = "", limit = 12 });
                    FormatRoleProjectsAndStoreSection(reply, rcRes, tenantCurrency);
                }

                if (ContainsAny(lower, "what module", "assigned module", "my module", "my modules", "what access", "what can i ask", "what can i do"))
                {
                    matchedAnyRead = true;
                    var ovRes = await CallToolAsync("get_company_overview", new { });
                    FormatAssignedModulesSection(reply, ovRes);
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
                sb.AppendLine($"- **Quotations:** {GetInt(counts, "quotations")} | **Sales Leads:** {GetInt(counts, "salesLeads")} | **Site Visits:** {GetInt(counts, "siteVisits")} | **Upcoming Meetings:** {GetInt(counts, "upcomingMeetings")}");
                sb.AppendLine($"- **Pending ARFs:** {GetInt(counts, "pendingArfs")} | **ARF Returns:** {GetInt(counts, "arfReturns")} | **Pending Expenses:** {GetInt(counts, "pendingExpenses")} | **Open Work Orders:** {GetInt(counts, "openWorkOrders")}");
                sb.AppendLine($"- **Application Forms:** {GetInt(counts, "applicationForms")} | **Vehicle Travel Forms:** {GetInt(counts, "vehicleTravelForms")}");
            }
            if (res.TryGetProperty("assignedModules", out var mods) && mods.ValueKind == JsonValueKind.Array && mods.GetArrayLength() > 0)
            {
                var modNames = mods.EnumerateArray().Select(x => x.GetString()).Where(x => !string.IsNullOrWhiteSpace(x));
                sb.AppendLine($"- **Assigned Portal Modules:** {string.Join(", ", modNames)}");
            }
        }

        private static void FormatAssignedModulesSection(StringBuilder sb, JsonElement res)
        {
            sb.AppendLine($"Active Role Scope: {GetStr(res, "roleScope")}");
            if (res.TryGetProperty("assignedModules", out var mods) && mods.ValueKind == JsonValueKind.Array && mods.GetArrayLength() > 0)
            {
                sb.AppendLine("Assigned Portal Modules you can query or manage here:");
                foreach (var m in mods.EnumerateArray())
                {
                    var txt = m.GetString();
                    if (!string.IsNullOrWhiteSpace(txt))
                        sb.AppendLine($"• {txt}");
                }
            }
            sb.AppendLine();
        }

        private static void FormatSalesPortalSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            if (res.TryGetProperty("salesDashboardMetrics", out var m) && m.ValueKind == JsonValueKind.Object)
            {
                sb.AppendLine($"Sales Portal Summary: {GetInt(m, "totalLeads")} lead(s) ({GetInt(m, "newLeads")} New, {GetInt(m, "inProgressLeads")} In Progress, {GetInt(m, "closedLeads")} Closed), {GetInt(m, "boqOrDrawingsUploadedLeads")} BOQ/drawing submittal(s), {GetInt(m, "totalSiteVisitsLogged")} site visit(s), {GetInt(m, "upcomingMeetingsCount")} upcoming calendar meeting(s), Pipeline: {currency} {GetDec(m, "quotedPipelineValue"):N2} (Approved: {currency} {GetDec(m, "approvedQuotationsValue"):N2}).");
            }

            if (res.TryGetProperty("siteVisits", out var visits) && visits.ValueKind == JsonValueKind.Array && visits.GetArrayLength() > 0)
            {
                sb.AppendLine("Recent Site Visits:");
                foreach (var v in visits.EnumerateArray())
                {
                    sb.AppendLine($"• Visit #{GetInt(v, "visitNumber")} ({GetStr(v, "date")}) — {GetStr(v, "customerName")} ({GetStr(v, "leadNumber")}): {GetStr(v, "meetingNotes")}");
                }
            }

            if (res.TryGetProperty("upcomingCalendarMeetings", out var cal) && cal.ValueKind == JsonValueKind.Array && cal.GetArrayLength() > 0)
            {
                sb.AppendLine("Upcoming Calendar Meetings:");
                foreach (var cm in cal.EnumerateArray())
                {
                    sb.AppendLine($"• {GetStr(cm, "meetingDate")} — {GetStr(cm, "siteOrClientName")}");
                }
            }
            sb.AppendLine();
        }

        private static void FormatArfReturnsAndSettlementSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"ARF Returns & Pending Expense Uploads ({GetInt(res, "unsettledArfsCount")} unsettled ARF(s), Total Unsettled: {currency} {GetDec(res, "totalUnsettledBalance"):N2}, Total Returned: {currency} {GetDec(res, "totalReturnedAmount"):N2}):");
            if (res.TryGetProperty("pendingExpenseUploads", out var pend) && pend.ValueKind == JsonValueKind.Array && pend.GetArrayLength() > 0)
            {
                foreach (var p in pend.EnumerateArray())
                {
                    sb.AppendLine($"• {GetStr(p, "arfNumber")} ({GetStr(p, "employeeName")}) — Unsettled: {currency} {GetDec(p, "unsettledBalanceNeedingReceipts"):N2} ({GetStr(p, "purpose")})");
                }
            }
            if (res.TryGetProperty("arfReturns", out var rets) && rets.ValueKind == JsonValueKind.Array && rets.GetArrayLength() > 0)
            {
                foreach (var r in rets.EnumerateArray())
                {
                    sb.AppendLine($"• Return on {GetStr(r, "arfNumber")} ({GetStr(r, "returnDate")}): {currency} {GetDec(r, "returnAmount"):N2} — {GetStr(r, "details")}");
                }
            }
            sb.AppendLine();
        }

        private static void FormatStaffFormsSection(StringBuilder sb, JsonElement res)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"Staff Application & Vehicle Travel Forms ({GetInt(res, "applicationFormsCount")} application(s), {GetInt(res, "vehicleTravelFormsCount")} vehicle trip(s), {GetDec(res, "totalKmLogged"):N1} km):");
            if (res.TryGetProperty("applicationForms", out var apps) && apps.ValueKind == JsonValueKind.Array && apps.GetArrayLength() > 0)
            {
                foreach (var a in apps.EnumerateArray())
                {
                    sb.AppendLine($"• Application ({GetStr(a, "applicationDate")}): {GetStr(a, "subject")} — {GetStr(a, "applicantName")} ({GetStr(a, "status")})");
                }
            }
            if (res.TryGetProperty("vehicleTravelForms", out var trs) && trs.ValueKind == JsonValueKind.Array && trs.GetArrayLength() > 0)
            {
                foreach (var v in trs.EnumerateArray())
                {
                    sb.AppendLine($"• Vehicle Trip ({GetStr(v, "date")}): {GetStr(v, "vehicleName")} [{GetStr(v, "registrationNumber")}] — {GetDec(v, "kmTraveled"):N1} km ({GetStr(v, "status")})");
                }
            }
            sb.AppendLine();
        }

        private static void FormatRoleProjectsAndStoreSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            if (res.TryGetProperty("contracts", out var contracts) && contracts.ValueKind == JsonValueKind.Array && contracts.GetArrayLength() > 0)
            {
                foreach (var c in contracts.EnumerateArray())
                    sb.AppendLine($"• Contract: {GetStr(c, "title")} — {currency} {GetDec(c, "contractValue"):N2}");
            }
            if (res.TryGetProperty("procurementVendors", out var vendors) && vendors.ValueKind == JsonValueKind.Array && vendors.GetArrayLength() > 0)
            {
                foreach (var v in vendors.EnumerateArray())
                    sb.AppendLine($"• Vendor: {GetStr(v, "name")} ({GetStr(v, "contact")})");
            }
            if (res.TryGetProperty("storeDailyToolLogs", out var logs) && logs.ValueKind == JsonValueKind.Array && logs.GetArrayLength() > 0)
            {
                foreach (var l in logs.EnumerateArray())
                    sb.AppendLine($"• Store Log ({GetStr(l, "date")}): {GetStr(l, "siteName")} ({GetInt(l, "toolsCount")} tools)");
            }
            sb.AppendLine();
        }

        private static void FormatCeoWorkerPerformanceSection(StringBuilder sb, JsonElement res)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"Worker & Team Performance Ranking (Last {GetInt(res, "periodDays")} Days):");
            if (res.TryGetProperty("bestPerformingWorker", out var best) && best.ValueKind == JsonValueKind.Object)
            {
                sb.AppendLine($"• Best Performing Worker: {GetStr(best, "name")} (Score {GetDec(best, "performanceScore"):F1}) — {GetStr(best, "whyBest")}");
            }

            if (res.TryGetProperty("leaderboard", out var arr) && arr.ValueKind == JsonValueKind.Array && arr.GetArrayLength() > 0)
            {
                foreach (var row in arr.EnumerateArray())
                {
                    sb.AppendLine($"• #{GetInt(row, "rank")} {GetStr(row, "name")}: Score {GetDec(row, "performanceScore"):F1} — {GetStr(row, "summaryHighlights")}");
                }
            }
            else
            {
                sb.AppendLine("• No worker records found in this period.");
            }
            sb.AppendLine();
        }

        private static void FormatCeoHrSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"HR, Employee Directory & Payroll Summary ({GetInt(res, "activeSystemUsers")} active system users, {GetInt(res, "totalEmployeeDirectoryRecords")} employee records):");
            if (res.TryGetProperty("employeeDirectory", out var emps) && emps.ValueKind == JsonValueKind.Array)
            {
                foreach (var e in emps.EnumerateArray())
                {
                    sb.AppendLine($"• Employee: {GetStr(e, "employeeName")} ({GetStr(e, "designation")}) — Gross Salary: {GetStr(e, "grossSalary")}");
                }
            }
            if (res.TryGetProperty("payslips", out var slips) && slips.ValueKind == JsonValueKind.Array)
            {
                foreach (var p in slips.EnumerateArray())
                {
                    sb.AppendLine($"• Payslip: {GetStr(p, "employee")} — Net Pay {currency} {GetDec(p, "netPay"):N2} ({GetStr(p, "status")})");
                }
            }
            if (res.TryGetProperty("hrmFinancialVouchers", out var vouchers) && vouchers.ValueKind == JsonValueKind.Array)
            {
                foreach (var v in vouchers.EnumerateArray())
                {
                    sb.AppendLine($"• HRM Voucher {GetStr(v, "voucherNumber")}: {GetStr(v, "eventType")} — Net Payable {currency} {GetDec(v, "netPayableAmount"):N2}");
                }
            }
            sb.AppendLine();
        }

        private static void FormatCeoProjectsSection(StringBuilder sb, JsonElement res)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine("Project Site Execution & DPR Summary:");
            if (res.TryGetProperty("dailyProgressReports", out var dprs) && dprs.ValueKind == JsonValueKind.Array)
            {
                foreach (var d in dprs.EnumerateArray())
                {
                    sb.AppendLine($"• DPR {GetStr(d, "date")} ({GetStr(d, "siteName")}): In-Charge {GetStr(d, "siteInCharge")}, {GetInt(d, "totalWorkers")} workers");
                }
            }
            if (res.TryGetProperty("technicalHandovers", out var ho) && ho.ValueKind == JsonValueKind.Array)
            {
                foreach (var h in ho.EnumerateArray())
                {
                    sb.AppendLine($"• Technical Handover #{GetInt(h, "id")}: {GetStr(h, "siteName")} ({GetStr(h, "customerName")})");
                }
            }
            if (res.TryGetProperty("siteSpotChecks", out var sc) && sc.ValueKind == JsonValueKind.Array)
            {
                foreach (var s in sc.EnumerateArray())
                {
                    sb.AppendLine($"• Spot Check #{GetInt(s, "id")}: {GetStr(s, "siteName")} ({GetInt(s, "itemsChecked")} items)");
                }
            }
            sb.AppendLine();
        }

        private static void FormatCeoContractsAndHseSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"Contracts, Assets & HSE Compliance (Active Contract Value: {currency} {GetDec(res, "activeContractsTotalValue"):N2}):");
            if (res.TryGetProperty("contracts", out var contracts) && contracts.ValueKind == JsonValueKind.Array)
            {
                foreach (var c in contracts.EnumerateArray())
                {
                    sb.AppendLine($"• Contract: {GetStr(c, "title")} — {currency} {GetDec(c, "contractValue"):N2}");
                }
            }
            if (res.TryGetProperty("assets", out var assets) && assets.ValueKind == JsonValueKind.Array)
            {
                foreach (var a in assets.EnumerateArray())
                {
                    sb.AppendLine($"• Asset: {GetStr(a, "name")} (SN: {GetStr(a, "serialNumber")})");
                }
            }
            if (res.TryGetProperty("toolBoxTalks", out var tbts) && tbts.ValueKind == JsonValueKind.Array)
            {
                foreach (var t in tbts.EnumerateArray())
                {
                    sb.AppendLine($"• ToolBox Talk {GetStr(t, "documentNo")}: {GetStr(t, "subject")} by {GetStr(t, "tbtPerformedBy")}");
                }
            }
            sb.AppendLine();
        }

        private static void FormatCeoFinancialLedgerSection(StringBuilder sb, JsonElement res, string currency)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine("CEO Full Commercial & Financial Ledger:");
            if (res.TryGetProperty("supplyQuotations", out var sqs) && sqs.ValueKind == JsonValueKind.Array)
            {
                foreach (var sq in sqs.EnumerateArray())
                {
                    sb.AppendLine($"• Supply Quotation {GetStr(sq, "quoteNumber")}: {GetStr(sq, "company")} — {currency} {GetDec(sq, "grandTotal"):N2}");
                }
            }
            if (res.TryGetProperty("bankAccounts", out var banks) && banks.ValueKind == JsonValueKind.Array)
            {
                foreach (var b in banks.EnumerateArray())
                {
                    sb.AppendLine($"• Bank Account: {GetStr(b, "bankName")} ({GetStr(b, "accountTitle")})");
                }
            }
            sb.AppendLine();
        }

        private static void FormatCeoAuditSection(StringBuilder sb, JsonElement res)
        {
            if (res.TryGetProperty("error", out var err))
            {
                sb.AppendLine(err.GetString());
                sb.AppendLine();
                return;
            }

            sb.AppendLine($"ERP Audit Trails & System Health ({GetInt(res, "totalAuditEventsSampled")} events):");
            if (res.TryGetProperty("recentAuditLogs", out var logs) && logs.ValueKind == JsonValueKind.Array)
            {
                foreach (var l in logs.EnumerateArray())
                {
                    sb.AppendLine($"• [{GetStr(l, "timestamp")}] {GetStr(l, "user")} — {GetStr(l, "action")} {GetStr(l, "entityName")}: {GetStr(l, "details")}");
                }
            }
            sb.AppendLine();
        }

        private static string GetStr(JsonElement obj, string prop, string fallback = "")
        {
            if (obj.ValueKind != JsonValueKind.Object) return fallback;
            if (obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.String)
                return el.GetString() ?? fallback;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.String)
                    return p.Value.GetString() ?? fallback;
            }
            return fallback;
        }

        private static decimal GetDec(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return 0m;
            if (obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.Number && el.TryGetDecimal(out var d))
                return d;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetDecimal(out var pd))
                    return pd;
            }
            return 0m;
        }

        private static int GetInt(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return 0;
            if (obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var i))
                return i;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var pi))
                    return pi;
            }
            return 0;
        }
    }
}
