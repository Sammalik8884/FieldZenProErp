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

        private static bool IsTransientOrModelFallbackStatus(int statusCode) =>
            statusCode == 404 || statusCode == 429 || statusCode == 500 || statusCode == 502 || statusCode == 503 || statusCode == 504;

        private async Task<string> SendGenerateContentWithFallbackAsync(
            HttpClient client,
            IReadOnlyList<string> candidateModels,
            Func<string, object> buildPayload,
            string operationLabel,
            CancellationToken ct)
        {
            var models = candidateModels.Count > 0 ? candidateModels : new[] { ModelName };
            Exception? lastException = null;
            int lastStatus = 0;

            for (int i = 0; i < models.Count; i++)
            {
                var candidate = models[i];
                bool hasNext = i < models.Count - 1;
                var url = $"{_options.ResolvedBaseUrl}/models/{Uri.EscapeDataString(candidate)}:generateContent?key={Uri.EscapeDataString(_options.ApiKey)}";
                var reqJson = JsonSerializer.Serialize(buildPayload(candidate));

                try
                {
                    using var httpReq = new HttpRequestMessage(HttpMethod.Post, url)
                    {
                        Content = new StringContent(reqJson, Encoding.UTF8, "application/json")
                    };

                    using var resp = await client.SendAsync(httpReq, ct);
                    var respBody = await resp.Content.ReadAsStringAsync(ct);
                    if (resp.IsSuccessStatusCode)
                    {
                        return respBody;
                    }

                    lastStatus = (int)resp.StatusCode;
                    if (hasNext && IsTransientOrModelFallbackStatus(lastStatus))
                    {
                        continue;
                    }

                    throw new InvalidOperationException($"Gemini {operationLabel} failed ({lastStatus}).");
                }
                catch (OperationCanceledException ex) when (!ct.IsCancellationRequested && hasNext)
                {
                    lastException = ex;
                }
                catch (HttpRequestException ex) when (hasNext)
                {
                    lastException = ex;
                }
            }

            if (lastException != null)
                throw new InvalidOperationException($"Gemini {operationLabel} failed across fallback models: {lastException.Message}", lastException);

            throw new InvalidOperationException($"Gemini {operationLabel} failed ({lastStatus}).");
        }

        public async Task<AiChatCompletionResult> CompleteChatAsync(
            string systemInstruction,
            IReadOnlyList<AiChatTurnMessage> history,
            IZenToolExecutor toolExecutor,
            CancellationToken ct = default)
        {
            if (!IsConfigured)
                throw new AiNotConfiguredException();

            var client = _httpClientFactory.CreateClient(AiOptions.HttpClientName);
            var candidateModels = _options.GetGeminiChatModelFallbacks();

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

                var respBody = await SendGenerateContentWithFallbackAsync(
                    client,
                    candidateModels,
                    _ => requestObj,
                    "API request",
                    ct);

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
            var candidateModels = _options.GetGeminiVisionModelFallbacks();

            var prompt =
                "Extract every Bill of Quantities (BOQ) line item from this document or image. " +
                "Ignore headers, terms, totals, and tax summary rows. " +
                "Return ONLY a valid JSON array of objects with exact keys: " +
                "[{\"referenceNumber\":\"1.1\",\"description\":\"Full item description\",\"unit\":\"Nos\",\"quantity\":1}].";

            var base64Data = Convert.ToBase64String(bytes);
            var resolvedMime = string.IsNullOrWhiteSpace(mimeType) ? "application/octet-stream" : mimeType;

            var respBody = await SendGenerateContentWithFallbackAsync(
                client,
                candidateModels,
                model =>
                {
                    object genConfig = model.StartsWith("gemini-4-", StringComparison.OrdinalIgnoreCase)
                        ? new
                        {
                            temperature = 0.1,
                            responseMimeType = "application/json",
                            thinkingConfig = new { thinkingLevel = "MINIMAL" }
                        }
                        : new
                        {
                            temperature = 0.1,
                            responseMimeType = "application/json"
                        };

                    return new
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
                                            mime_type = resolvedMime,
                                            data = base64Data
                                        }
                                    }
                                }
                            }
                        },
                        generationConfig = genConfig
                    };
                },
                "BOQ vision extraction",
                ct);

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
