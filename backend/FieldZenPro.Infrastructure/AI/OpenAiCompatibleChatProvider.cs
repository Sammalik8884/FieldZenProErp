using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;

namespace FieldZenPro.Infrastructure.AI
{
    public class OpenAiCompatibleChatProvider : IChatModelProvider
    {
        private const int MaxToolTurns = 4;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly AiOptions _options;

        public OpenAiCompatibleChatProvider(IHttpClientFactory httpClientFactory, AiOptions options)
        {
            _httpClientFactory = httpClientFactory;
            _options = options;
        }

        public string ProviderName => "OpenAI";
        public string ModelName => _options.ResolvedModel;
        public bool IsConfigured => _options.IsConfigured;

        public async Task<AiChatCompletionResult> CompleteChatAsync(
            string systemInstruction,
            IReadOnlyList<AiChatTurnMessage> history,
            IZenToolExecutor toolExecutor,
            CancellationToken ct = default)
        {
            if (!IsConfigured)
                throw new AiNotConfiguredException();

            var client = _httpClientFactory.CreateClient(AiOptions.HttpClientName);
            var url = $"{_options.ResolvedBaseUrl}/chat/completions";

            var messages = new List<object>
            {
                new { role = "system", content = systemInstruction }
            };

            foreach (var msg in history)
            {
                if (string.IsNullOrWhiteSpace(msg.Content)) continue;
                var role = string.Equals(msg.Role, "assistant", StringComparison.OrdinalIgnoreCase) ? "assistant" : "user";
                messages.Add(new { role, content = msg.Content });
            }

            var tools = toolExecutor.GetOpenAiToolDefinitions();
            var result = new AiChatCompletionResult();

            for (int turn = 0; turn <= MaxToolTurns; turn++)
            {
                var reqObj = new Dictionary<string, object>
                {
                    ["model"] = ModelName,
                    ["messages"] = messages,
                    ["temperature"] = 0.2
                };

                if (tools.Count > 0 && turn < MaxToolTurns)
                {
                    reqObj["tools"] = tools;
                    reqObj["tool_choice"] = "auto";
                }

                using var httpReq = new HttpRequestMessage(HttpMethod.Post, url)
                {
                    Content = new StringContent(JsonSerializer.Serialize(reqObj), Encoding.UTF8, "application/json")
                };
                httpReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);

                using var resp = await client.SendAsync(httpReq, ct);
                var respBody = await resp.Content.ReadAsStringAsync(ct);
                if (!resp.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException($"OpenAI-compatible API request failed ({(int)resp.StatusCode}).");
                }

                using var doc = JsonDocument.Parse(respBody);
                var root = doc.RootElement;

                if (root.TryGetProperty("usage", out var usage))
                {
                    if (usage.TryGetProperty("prompt_tokens", out var pt) && pt.TryGetInt64(out var pVal))
                        result.PromptTokens += pVal;
                    if (usage.TryGetProperty("completion_tokens", out var ctEl) && ctEl.TryGetInt64(out var cVal))
                        result.CompletionTokens += cVal;
                }

                if (!root.TryGetProperty("choices", out var choices) ||
                    choices.ValueKind != JsonValueKind.Array ||
                    choices.GetArrayLength() == 0 ||
                    !choices[0].TryGetProperty("message", out var msgEl))
                {
                    result.Content = "I could not generate a response for that request.";
                    break;
                }

                bool hasToolCalls = msgEl.TryGetProperty("tool_calls", out var toolCallsEl) &&
                                    toolCallsEl.ValueKind == JsonValueKind.Array &&
                                    toolCallsEl.GetArrayLength() > 0;

                if (!hasToolCalls || turn >= MaxToolTurns)
                {
                    result.Content = msgEl.TryGetProperty("content", out var cEl) && cEl.ValueKind == JsonValueKind.String
                        ? (cEl.GetString() ?? string.Empty).Trim()
                        : "Done.";
                    break;
                }

                // Append raw assistant message containing tool_calls
                messages.Add(JsonSerializer.Deserialize<JsonElement>(msgEl.GetRawText()));

                foreach (var tc in toolCallsEl.EnumerateArray())
                {
                    var tcId = tc.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? Guid.NewGuid().ToString("N") : Guid.NewGuid().ToString("N");
                    var fnName = "";
                    var fnArgs = "{}";
                    if (tc.TryGetProperty("function", out var fnEl))
                    {
                        fnName = fnEl.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                        fnArgs = fnEl.TryGetProperty("arguments", out var aEl) ? aEl.GetString() ?? "{}" : "{}";
                    }

                    var toolResultJson = await toolExecutor.ExecuteToolAsync(fnName, fnArgs, ct);
                    result.ToolCalls.Add(new AiToolCallRecord
                    {
                        Name = fnName,
                        Summary = ZenToolExecutor.DescribeToolCall(fnName),
                        ArgumentsJson = fnArgs,
                        ResultJson = toolResultJson
                    });

                    messages.Add(new
                    {
                        role = "tool",
                        tool_call_id = tcId,
                        content = toolResultJson
                    });
                }
            }

            result.CreatedProposalIds = toolExecutor.CreatedProposalIds.ToList();
            return result;
        }

        public async Task<List<BoqExtractedLine>> ExtractBoqLinesFromMediaAsync(
            byte[] bytes,
            string mimeType,
            string fileName,
            CancellationToken ct = default)
        {
            if (!IsConfigured)
                throw new AiNotConfiguredException();

            var client = _httpClientFactory.CreateClient(AiOptions.HttpClientName);
            var url = $"{_options.ResolvedBaseUrl}/chat/completions";

            bool isPdf = string.Equals(mimeType, "application/pdf", StringComparison.OrdinalIgnoreCase) ||
                         (fileName ?? string.Empty).EndsWith(".pdf", StringComparison.OrdinalIgnoreCase);

            var prompt =
                "Extract every Bill of Quantities (BOQ) line item. " +
                "Ignore headers, terms, totals, and tax summary rows. " +
                "Return ONLY a JSON array: [{\"referenceNumber\":\"1.1\",\"description\":\"Full item description\",\"unit\":\"Nos\",\"quantity\":1}].";

            object userMessage;
            string? fallbackPdfText = null;

            if (isPdf)
            {
                fallbackPdfText = BoqTextParser.ExtractReadableTextFromBytes(bytes);
                if (string.IsNullOrWhiteSpace(fallbackPdfText))
                {
                    throw new InvalidOperationException("Could not extract readable text from scanned PDF with OpenAI provider. Use Excel (.xlsx) or configure Gemini for native PDF vision.");
                }

                userMessage = new
                {
                    role = "user",
                    content = $"{prompt}\n\nExtracted PDF Text:\n{fallbackPdfText}"
                };
            }
            else
            {
                var safeMime = string.IsNullOrWhiteSpace(mimeType) ? "image/png" : mimeType;
                var dataUri = $"data:{safeMime};base64,{Convert.ToBase64String(bytes)}";
                userMessage = new
                {
                    role = "user",
                    content = new object[]
                    {
                        new { type = "text", text = prompt },
                        new { type = "image_url", image_url = new { url = dataUri } }
                    }
                };
            }

            var payload = new
            {
                model = ModelName,
                messages = new[] { userMessage },
                temperature = 0.1
            };

            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
            };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);

            using var resp = await client.SendAsync(req, ct);
            var respBody = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
            {
                if (isPdf && !string.IsNullOrWhiteSpace(fallbackPdfText))
                {
                    var fallbackLines = BoqTextParser.ParseJsonArrayOrText(fallbackPdfText);
                    if (fallbackLines.Count > 0) return fallbackLines;
                }
                throw new InvalidOperationException($"OpenAI-compatible BOQ extraction failed ({(int)resp.StatusCode}).");
            }

            using var doc = JsonDocument.Parse(respBody);
            string text = "";
            if (doc.RootElement.TryGetProperty("choices", out var choices) &&
                choices.ValueKind == JsonValueKind.Array &&
                choices.GetArrayLength() > 0 &&
                choices[0].TryGetProperty("message", out var msg) &&
                msg.TryGetProperty("content", out var contentEl) &&
                contentEl.ValueKind == JsonValueKind.String)
            {
                text = contentEl.GetString() ?? "";
            }

            var parsed = BoqTextParser.ParseJsonArrayOrText(text);
            if (parsed.Count == 0 && isPdf && !string.IsNullOrWhiteSpace(fallbackPdfText))
            {
                parsed = BoqTextParser.ParseJsonArrayOrText(fallbackPdfText);
            }

            return parsed;
        }
    }
}
