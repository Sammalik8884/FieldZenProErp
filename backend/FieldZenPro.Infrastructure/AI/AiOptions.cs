using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.Extensions.Configuration;

namespace FieldZenPro.Infrastructure.AI
{
    public class AiOptions
    {
        public const string SectionName = "AI";
        public const string HttpClientName = "ZenAiHttpClient";

        public string Provider { get; set; } = string.Empty;
        public string ApiKey { get; set; } = string.Empty;
        public string Model { get; set; } = string.Empty;
        public string VisionModel { get; set; } = string.Empty;
        public string BaseUrl { get; set; } = string.Empty;

        public string ResolvedProvider
        {
            get
            {
                var p = (Provider ?? string.Empty).Trim();
                if (string.Equals(p, "Fake", StringComparison.OrdinalIgnoreCase))
                    return "Fake";

                if (!string.IsNullOrWhiteSpace(p))
                {
                    if (p.Equals("OpenAI", StringComparison.OrdinalIgnoreCase) ||
                        p.Equals("OpenAICompatible", StringComparison.OrdinalIgnoreCase))
                        return "OpenAI";

                    if (p.Equals("Gemini", StringComparison.OrdinalIgnoreCase) ||
                        p.Equals("Google", StringComparison.OrdinalIgnoreCase))
                        return "Gemini";

                    return p;
                }

                if (!string.IsNullOrWhiteSpace(ApiKey) &&
                    ApiKey.Trim().StartsWith("sk-", StringComparison.OrdinalIgnoreCase))
                {
                    return "OpenAI";
                }

                return "Gemini";
            }
        }

        public string ResolvedModel
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(Model))
                    return Model.Trim();

                return ResolvedProvider switch
                {
                    "Fake" => "zen-fake-v1",
                    "OpenAI" => "gpt-4o-mini",
                    _ => "gemini-3.5-flash-lite"
                };
            }
        }

        public string ResolvedVisionModel
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(VisionModel))
                    return VisionModel.Trim();

                return ResolvedProvider switch
                {
                    "Fake" => "zen-fake-v1",
                    "OpenAI" => ResolvedModel,
                    _ => "gemini-4-helium"
                };
            }
        }

        public IReadOnlyList<string> GetGeminiChatModelFallbacks()
        {
            var list = new[]
            {
                ResolvedModel,
                "gemini-3.5-flash-lite",
                "gemini-flash-lite-latest",
                "gemini-2.5-flash-lite",
                "gemini-2.5-flash",
                "gemini-3.1-flash-lite"
            };
            return list
                .Where(m => !string.IsNullOrWhiteSpace(m))
                .Select(m => m.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        public IReadOnlyList<string> GetGeminiVisionModelFallbacks()
        {
            var list = new[]
            {
                ResolvedVisionModel,
                "gemini-3.5-flash-lite",
                "gemini-flash-lite-latest",
                "gemini-2.5-flash"
            };
            return list
                .Where(m => !string.IsNullOrWhiteSpace(m))
                .Select(m => m.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        public string ResolvedBaseUrl
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(BaseUrl))
                    return BaseUrl.Trim().TrimEnd('/');

                return ResolvedProvider switch
                {
                    "OpenAI" => "https://api.openai.com/v1",
                    _ => "https://generativelanguage.googleapis.com/v1beta"
                };
            }
        }

        public bool IsConfigured =>
            string.Equals(ResolvedProvider, "Fake", StringComparison.OrdinalIgnoreCase) ||
            !string.IsNullOrWhiteSpace(ApiKey);

        public static AiOptions FromConfiguration(IConfiguration configuration)
        {
            var opts = new AiOptions();
            configuration.GetSection(SectionName).Bind(opts);
            return opts;
        }
    }
}
