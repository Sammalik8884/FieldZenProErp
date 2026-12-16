using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;

namespace FieldZenPro.Infrastructure.AI
{
    public class GeminiChatProvider : IChatModelProvider
    {
        private const int MaxToolTurns = 4;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly AiOptions _options;

        public GeminiChatProvider(IHttpClientFactory httpClientFactory, AiOptions options)
        {
            _httpClientFactory = httpClientFactory;
            _options = options;
        }

        public string ProviderName => "Gemini";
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
            var url = $"{_options.ResolvedBaseUrl}/models/{Uri.EscapeDataString(ModelName)}:generateContent?key={Uri.EscapeDataString(_options.ApiKey)}";

            var contents = new List<object>();
            foreach (var msg in history)
            {
                if (string.IsNullOrWhiteSpace(msg.Content)) continue;
                var geminiRole = string.Equals(msg.Role, "assistant", StringComparison.OrdinalIgnoreCase) ? "model" : "user";
                contents.Add(new
                {
                    role = geminiRole,
                    parts = new object[] { new { text = msg.Content } }
                });
            }

            if (contents.Count == 0)
            {
                contents.Add(new
                {
                    role = "user",
                    parts = new object[] { new { text = "Hello" } }
                });
            }

            var toolDecls = toolExecutor.GetGeminiToolDeclarations();
            var result = new AiChatCompletionResult();

            for (int turn = 0; turn <= MaxToolTurns; turn++)
            {
                var requestObj = new Dictionary<string, object>
                {
                    ["system_instruction"] = new
                    {
                        parts = new[] { new { text = systemInstruction } }
                    },
                    ["contents"] = contents,
                    ["generationConfig"] = new { temperature = 0.2 }
                };

                if (toolDecls.Count > 0 && turn < MaxToolTurns)
                {
                    requestObj["tools"] = new[]
                    {
                        new { functionDeclarations = toolDecls }
                    };
                }

                var reqJson = JsonSerializer.Serialize(requestObj);
                using var httpReq = new HttpRequestMessage(HttpMethod.Post, url)
                {
                    Content = new StringContent(reqJson, Encoding.UTF8, "application/json")
                };

                using var resp = await client.SendAsync(httpReq, ct);
                var respBody = await resp.Content.ReadAsStringAsync(ct);
                if (!resp.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException($"Gemini API request failed ({(int)resp.StatusCode}).");
                }

                using var doc = JsonDocument.Parse(respBody);
                var root = doc.RootElement;

                if (root.TryGetProperty("usageMetadata", out var usage))
                {
                    if (usage.TryGetProperty("promptTokenCount", out var pt) && pt.TryGetInt64(out var pVal))
                        result.PromptTokens += pVal;
                    if (usage.TryGetProperty("candidatesTokenCount", out var ctEl) && ctEl.TryGetInt64(out var cVal))
                        result.CompletionTokens += cVal;
                }

                if (!root.TryGetProperty("candidates", out var candidates) ||
                    candidates.ValueKind != JsonValueKind.Array ||
                    candidates.GetArrayLength() == 0)
                {
                    result.Content = "I could not generate a response for that request.";
                    break;
                }

                var firstCandidate = candidates[0];
                if (!firstCandidate.TryGetProperty("content", out var modelContent) ||
                    !modelContent.TryGetProperty("parts", out var parts) ||
                    parts.ValueKind != JsonValueKind.Array)
                {
                    result.Content = "I could not generate a response for that request.";
                    break;
                }

                var functionCalls = new List<(string Name, string ArgsJson)>();
                var textBuilder = new StringBuilder();

                foreach (var part in parts.EnumerateArray())
                {
                    if (part.TryGetProperty("functionCall", out var fc))
                    {
                        var fnName = fc.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                        var argsJson = fc.TryGetProperty("args", out var aEl) ? aEl.GetRawText() : "{}";
                        if (!string.IsNullOrWhiteSpace(fnName))
                            functionCalls.Add((fnName, argsJson));
                    }
                    else if (part.TryGetProperty("text", out var txtEl))
                    {
                        var t = txtEl.GetString();
                        if (!string.IsNullOrEmpty(t))
                        {
                            if (textBuilder.Length > 0) textBuilder.Append('\n');
                            textBuilder.Append(t);
                        }
                    }
                }

                if (functionCalls.Count == 0 || turn >= MaxToolTurns)
                {
                    result.Content = textBuilder.Length > 0
                        ? textBuilder.ToString().Trim()
                        : "Done.";
                    break;
                }

                // Append raw model content object (cloned so JsonDocument disposal is safe)
                contents.Add(JsonSerializer.Deserialize<JsonElement>(modelContent.GetRawText()));

                var responseParts = new List<object>();
                foreach (var (fnName, argsJson) in functionCalls)
                {
                    var toolResultJson = await toolExecutor.ExecuteToolAsync(fnName, argsJson, ct);
                    result.ToolCalls.Add(new AiToolCallRecord
                    {
                        Name = fnName,
                        Summary = ZenToolExecutor.DescribeToolCall(fnName),
                        ArgumentsJson = argsJson,
                        ResultJson = toolResultJson
                    });

                    JsonElement parsedToolResult;
                    try
                    {
                        parsedToolResult = JsonSerializer.Deserialize<JsonElement>(toolResultJson);
                    }
                    catch
                    {
                        parsedToolResult = JsonSerializer.Deserialize<JsonElement>(
                            JsonSerializer.Serialize(new { output = toolResultJson }));
                    }

                    responseParts.Add(new
                    {
                        functionResponse = new
                        {
                            name = fnName,
                            response = new { result = parsedToolResult }
                        }
                    });
                }

                contents.Add(new
                {
                    role = "user",
                    parts = responseParts
                });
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
            var url = $"{_options.ResolvedBaseUrl}/models/{Uri.EscapeDataString(ModelName)}:generateContent?key={Uri.EscapeDataString(_options.ApiKey)}";

            var prompt =
                "Extract every Bill of Quantities (BOQ) line item from this document or image. " +
                "Ignore headers, terms, totals, and tax summary rows. " +
                "Return ONLY a valid JSON array of objects with exact keys: " +
                "[{\"referenceNumber\":\"1.1\",\"description\":\"Full item description\",\"unit\":\"Nos\",\"quantity\":1}].";

            var payload = new
            {
                contents = new[]
                {
                    new
                    {
                        role = "user",
                        parts = new object[]
                        {
                            new { text = prompt },
                            new
                            {
                                inline_data = new
                                {
                                    mime_type = string.IsNullOrWhiteSpace(mimeType) ? "application/octet-stream" : mimeType,
                                    data = Convert.ToBase64String(bytes)
                                }
                            }
                        }
                    }
                },
                generationConfig = new
                {
                    temperature = 0.1,
                    responseMimeType = "application/json"
                }
            };

            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
            };

            using var resp = await client.SendAsync(req, ct);
            var respBody = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
            {
                throw new InvalidOperationException($"Gemini BOQ vision extraction failed ({(int)resp.StatusCode}).");
            }

            using var doc = JsonDocument.Parse(respBody);
            var sb = new StringBuilder();
            if (doc.RootElement.TryGetProperty("candidates", out var candidates) &&
                candidates.ValueKind == JsonValueKind.Array &&
                candidates.GetArrayLength() > 0 &&
                candidates[0].TryGetProperty("content", out var content) &&
                content.TryGetProperty("parts", out var parts) &&
                parts.ValueKind == JsonValueKind.Array)
            {
                foreach (var p in parts.EnumerateArray())
                {
                    if (p.TryGetProperty("text", out var t))
                        sb.AppendLine(t.GetString());
                }
            }

            return BoqTextParser.ParseJsonArrayOrText(sb.ToString());
        }
    }
}
