using System;
using System.Net.Http;
using Microsoft.Extensions.Configuration;

namespace FieldZenPro.Infrastructure.AI
{
    public class ChatModelProviderFactory : IChatModelProviderFactory
    {
        private readonly IConfiguration _configuration;
        private readonly IHttpClientFactory _httpClientFactory;

        public ChatModelProviderFactory(IConfiguration configuration, IHttpClientFactory httpClientFactory)
        {
            _configuration = configuration;
            _httpClientFactory = httpClientFactory;
        }

        public AiOptions GetOptions() => AiOptions.FromConfiguration(_configuration);

        public IChatModelProvider GetProvider()
        {
            var options = GetOptions();
            return options.ResolvedProvider switch
            {
                "Fake" => new FakeChatModelProvider(options),
                "OpenAI" => new OpenAiCompatibleChatProvider(_httpClientFactory, options),
                _ => new GeminiChatProvider(_httpClientFactory, options)
            };
        }
    }
}
