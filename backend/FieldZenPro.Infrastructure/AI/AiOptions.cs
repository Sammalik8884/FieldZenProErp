using System;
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
                    _ => "gemini-2.5-flash"
                };
            }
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
