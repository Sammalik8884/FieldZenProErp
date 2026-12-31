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
            statusCode == 400 || statusCode == 404 || statusCode == 429 || statusCode == 500 || statusCode == 502 || statusCode == 503 || statusCode == 504;

        private static List<object> StripThoughtSignaturesForCrossModelFallback(IReadOnlyList<object> rawContents)
        {
            var cleaned = new List<object>(rawContents.Count);
            foreach (var item in rawContents)
            {
                if (item is not JsonElement je || je.ValueKind != JsonValueKind.Object)
                {
                    cleaned.Add(item);
                    continue;
                }

                var role = je.TryGetProperty("role", out var rEl) ? (rEl.GetString() ?? "user") : "user";
                if (!je.TryGetProperty("parts", out var partsEl) || partsEl.ValueKind != JsonValueKind.Array)
                {
                    cleaned.Add(item);
                    continue;
                }

                var cleanParts = new List<object>();
                foreach (var p in partsEl.EnumerateArray())
                {
                    if (p.TryGetProperty("thought", out var thEl) && thEl.ValueKind == JsonValueKind.True)
                        continue;

                    if (p.TryGetProperty("functionCall", out var fcEl))
                    {
                        var fnName = fcEl.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                        JsonElement argsObj = fcEl.TryGetProperty("args", out var aEl)
                            ? JsonSerializer.Deserialize<JsonElement>(aEl.GetRawText())
                            : JsonSerializer.Deserialize<JsonElement>("{}");
                        if (!string.IsNullOrWhiteSpace(fnName))
                        {
                            cleanParts.Add(new { functionCall = new { name = fnName, args = argsObj } });
                        }
                    }
                    else if (p.TryGetProperty("text", out var tEl))
                    {
                        var txt = tEl.GetString();
                        if (!string.IsNullOrEmpty(txt))
                            cleanParts.Add(new { text = txt });
                    }
                }

                if (cleanParts.Count > 0)
                {
                    cleaned.Add(new { role, parts = cleanParts });
                }
            }
            return cleaned;
        }

        private async Task<(string ResponseBody, string WinningModel)> SendGenerateContentWithFallbackAsync(
            HttpClient client,
            IReadOnlyList<string> candidateModels,
            string? pinnedModel,
            Func<string, bool, object> buildPayload,
            string operationLabel,
            CancellationToken ct)
        {
            var orderedModels = new List<string>();
            if (!string.IsNullOrWhiteSpace(pinnedModel))
                orderedModels.Add(pinnedModel);
            foreach (var m in (candidateModels.Count > 0 ? candidateModels : new[] { ModelName }))
            {
                if (!string.IsNullOrWhiteSpace(m) && !orderedModels.Any(x => string.Equals(x, m, StringComparison.OrdinalIgnoreCase)))
                    orderedModels.Add(m);
            }

            Exception? lastException = null;
            int lastStatus = 0;
            string lastErrorDetail = string.Empty;

            for (int i = 0; i < orderedModels.Count; i++)
            {
                var candidate = orderedModels[i];
                bool hasNext = i < orderedModels.Count - 1;
                bool switchedFromPinned = !string.IsNullOrWhiteSpace(pinnedModel) &&
                                          !string.Equals(candidate, pinnedModel, StringComparison.OrdinalIgnoreCase);
                var url = $"{_options.ResolvedBaseUrl}/models/{Uri.EscapeDataString(candidate)}:generateContent?key={Uri.EscapeDataString(_options.ApiKey)}";

                // Allow up to 2 attempts on the same model when hitting burst 429 / 503 during multi-turn tool calls
                int maxAttemptsForCandidate = i == 0 ? 2 : 1;
                for (int attempt = 0; attempt < maxAttemptsForCandidate; attempt++)
                {
                    var reqJson = JsonSerializer.Serialize(buildPayload(candidate, switchedFromPinned));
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
                            return (respBody, candidate);
                        }

                        lastStatus = (int)resp.StatusCode;
                        lastErrorDetail = respBody.Length > 240 ? respBody.Substring(0, 240) : respBody;

                        if ((lastStatus == 429 || lastStatus == 503) && attempt + 1 < maxAttemptsForCandidate)
                        {
                            await Task.Delay(1100, ct);
                            continue;
                        }

                        if (hasNext && IsTransientOrModelFallbackStatus(lastStatus))
                        {
                            if (lastStatus == 429)
                                await Task.Delay(650, ct);
                            break;
                        }

                        throw new InvalidOperationException($"Gemini {operationLabel} failed ({lastStatus}).");
                    }
                    catch (OperationCanceledException ex) when (!ct.IsCancellationRequested && hasNext)
                    {
                        lastException = ex;
                        break;
                    }
                    catch (HttpRequestException ex) when (hasNext)
                    {
                        lastException = ex;
                        break;
                    }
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

            // Coalesce consecutive same-role messages & ensure history starts with "user" so Gemini never returns 400 on retried turns!
            var normalizedTurns = new List<(string Role, StringBuilder Text)>();
            foreach (var msg in history)
            {
                if (string.IsNullOrWhiteSpace(msg.Content)) continue;
                var geminiRole = string.Equals(msg.Role, "assistant", StringComparison.OrdinalIgnoreCase) ? "model" : "user";
                if (normalizedTurns.Count == 0 && geminiRole == "model")
                    continue; // Gemini requires first content entry to be "user"

                if (normalizedTurns.Count > 0 && normalizedTurns[^1].Role == geminiRole)
                {
                    normalizedTurns[^1].Text.Append("\n\n").Append(msg.Content.Trim());
                }
                else
                {
                    normalizedTurns.Add((geminiRole, new StringBuilder(msg.Content.Trim())));
                }
            }

            var contents = new List<object>();
            foreach (var turnEntry in normalizedTurns)
            {
                contents.Add(new
                {
                    role = turnEntry.Role,
                    parts = new object[] { new { text = turnEntry.Text.ToString() } }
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
            string? pinnedModel = null;

            for (int turn = 0; turn <= MaxToolTurns; turn++)
            {
                var (respBody, winningModel) = await SendGenerateContentWithFallbackAsync(
                    client,
                    candidateModels,
                    pinnedModel,
                    (_, stripCrossModelSignatures) =>
                    {
                        var effectiveContents = stripCrossModelSignatures
                            ? StripThoughtSignaturesForCrossModelFallback(contents)
                            : contents;

                        var requestObj = new Dictionary<string, object>
                        {
                            ["system_instruction"] = new
                            {
                                parts = new[] { new { text = systemInstruction } }
                            },
                            ["contents"] = effectiveContents,
                            ["generationConfig"] = new { temperature = 0.2 }
                        };

                        if (toolDecls.Count > 0 && turn < MaxToolTurns)
                        {
                            requestObj["tools"] = new[]
                            {
                                new { functionDeclarations = toolDecls }
                            };
                        }

                        return requestObj;
                    },
                    "API request",
                    ct);

                pinnedModel ??= winningModel;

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
                        if (part.TryGetProperty("thought", out var thEl) && thEl.ValueKind == JsonValueKind.True)
                            continue;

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
                    string toolResultJson;
                    try
                    {
                        toolResultJson = await toolExecutor.ExecuteToolAsync(fnName, argsJson, ct);
                    }
                    catch (Exception ex) when (ex is not OperationCanceledException)
                    {
                        toolResultJson = JsonSerializer.Serialize(new
                        {
                            error = "Tool execution encountered a partial database issue.",
                            partial = true
                        });
                    }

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

            var (respBody, _) = await SendGenerateContentWithFallbackAsync(
                client,
                candidateModels,
                null,
                (model, _) =>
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
