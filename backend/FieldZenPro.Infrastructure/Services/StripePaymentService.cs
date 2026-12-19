using Microsoft.Extensions.Configuration;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using Stripe;
using Stripe.Checkout;

namespace FieldZenPro.Infrastructure.Services
{
    public class StripePaymentService : IPaymentGatewayService
    {
        private readonly IConfiguration _config;

        public StripePaymentService(IConfiguration config)
        {
            _config = config;
            StripeConfiguration.ApiKey = _config["Stripe:SecretKey"];
        }

        public const string ManualActivationMessage =
            "Automated card checkout is not enabled on this workspace yet. Please use Assisted Plan Activation to upgrade immediately.";

        /// <summary>True when a usable (non-placeholder) Stripe secret key is configured.</summary>
        public static bool IsStripeConfigured(IConfiguration config)
        {
            var key = config["Stripe:SecretKey"];
            if (string.IsNullOrWhiteSpace(key)) return false;
            return !(key.Contains("YOUR_", StringComparison.OrdinalIgnoreCase)
                  || key.Contains("placeholder", StringComparison.OrdinalIgnoreCase)
                  || key.Contains("dummy", StringComparison.OrdinalIgnoreCase));
        }

        private string GetValidUrl(string configKey, string fallbackPath)
        {
            var url = _config[configKey];
            if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http"))
            {
                var baseUrl = _config["App:FrontendBaseUrl"];
                if (string.IsNullOrWhiteSpace(baseUrl) || !baseUrl.StartsWith("http"))
                    baseUrl = _config["FrontendUrls:0"];
                if (string.IsNullOrWhiteSpace(baseUrl) || !baseUrl.StartsWith("http"))
                {
                    baseUrl = "https://fieldzenpro.com";
                }
                return $"{baseUrl.TrimEnd('/')}{fallbackPath}";
            }
            return url;
        }

        // ─── One-off Invoice Payment ────────────────────────────────────────────────

        public async Task<PaymentResponseDto> CreateCheckoutSessionAsync(PaymentRequestDto request)
        {
            if (!IsStripeConfigured(_config))
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ManualActivationMessage };

            try
            {
                var options = new SessionCreateOptions
                {
                    PaymentMethodTypes = new List<string> { "card" },
                    CustomerEmail = request.CustomerEmail,
                    LineItems = new List<SessionLineItemOptions>
                    {
                        new SessionLineItemOptions
                        {
                            PriceData = new SessionLineItemPriceDataOptions
                            {
                                UnitAmount = (long)(request.Amount * 100),
                                Currency = request.Currency.ToLower(),
                                ProductData = new SessionLineItemPriceDataProductDataOptions
                                {
                                    Name = request.Description,
                                },
                            },
                            Quantity = 1,
                        },
                    },
                    Mode = "payment",
                    ClientReferenceId = request.InvoiceId.ToString(),
                    SuccessUrl = GetValidUrl("Stripe:SuccessUrl", "/payment/success?session_id={CHECKOUT_SESSION_ID}"),
                    CancelUrl  = GetValidUrl("Stripe:CancelUrl", "/payment/cancel"),
                };

                var service = new SessionService();
                Session session = await service.CreateAsync(options);

                return new PaymentResponseDto
                {
                    IsSuccess = true,
                    GatewayTransactionId = session.Id,
                    CheckoutUrl = session.Url
                };
            }
            catch (Exception ex)
            {
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ex.Message };
            }
        }

        // ─── Recurring Subscription Checkout ────────────────────────────────────────

        /// <summary>
        /// Creates a Stripe Checkout Session in "subscription" mode.
        /// The TenantId is stored BOTH in ClientReferenceId AND in session metadata
        /// so the webhook handler can unambiguously identify which tenant subscribed.
        /// </summary>
        public async Task<PaymentResponseDto> CreateSubscriptionCheckoutAsync(
            int tenantId,
            string customerEmail,
            string stripePriceId)
        {
            if (!IsStripeConfigured(_config))
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ManualActivationMessage };

            try
            {
                var options = new SessionCreateOptions
                {
                    PaymentMethodTypes = new List<string> { "card" },
                    CustomerEmail = customerEmail,
                    LineItems = new List<SessionLineItemOptions>
                    {
                        new SessionLineItemOptions
                        {
                            Price    = stripePriceId,
                            Quantity = 1,
                        },
                    },
                    Mode              = "subscription",
                    ClientReferenceId = tenantId.ToString(),
                    Metadata = new Dictionary<string, string>
                    {
                        { "tenantId", tenantId.ToString() }
                    },
                    SuccessUrl = GetValidUrl("Stripe:SubscriptionSuccessUrl", "/subscription/success?session_id={CHECKOUT_SESSION_ID}"),
                    CancelUrl  = GetValidUrl("Stripe:SubscriptionCancelUrl", "/subscription/cancel"),
                };

                var service = new SessionService();
                Session session = await service.CreateAsync(options);

                return new PaymentResponseDto
                {
                    IsSuccess = true,
                    GatewayTransactionId = session.Id,
                    CheckoutUrl = session.Url
                };
            }
            catch (Exception ex)
            {
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ex.Message };
            }
        }

        // ─── Webhook Verification ────────────────────────────────────────────────────

        /// <summary>
        /// Verifies the Stripe-Signature header using the raw request body.
        /// Returns a fully-constructed Stripe Event on success.
        /// Throws StripeException on failure — let it propagate as a 400.
        /// </summary>
        public Event ConstructStripeEvent(string payload, string signatureHeader, string webhookSecret)
        {
            return EventUtility.ConstructEvent(payload, signatureHeader, webhookSecret);
        }
    }
}
