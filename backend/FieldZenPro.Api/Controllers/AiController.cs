using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities.AI;
using FieldZenPro.Infrastructure.AI;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/ai")]
    [ApiController]
    [Authorize]
    [EnableRateLimiting("ai")]
    public class AiController : ControllerBase
    {
        private const long MaxBoqUploadBytes = 15L * 1024L * 1024L;

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantBrandingService _branding;
        private readonly IChatModelProviderFactory _providerFactory;
        private readonly IZenToolExecutor _toolExecutor;
        private readonly IBoqToQuoteService _boqService;

        public AiController(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            ITenantBrandingService branding,
            IChatModelProviderFactory providerFactory,
            IZenToolExecutor toolExecutor,
            IBoqToQuoteService boqService)
        {
            _db = db;
            _currentUser = currentUser;
            _branding = branding;
            _providerFactory = providerFactory;
            _toolExecutor = toolExecutor;
            _boqService = boqService;
        }

        private bool TryGetContext(out int tenantId, out string userId)
        {
            tenantId = _currentUser.TenantId ?? 0;
            userId = _currentUser.UserId ?? string.Empty;
            return tenantId > 0 && !string.IsNullOrWhiteSpace(userId);
        }

        [HttpGet("status")]
        public async Task<IActionResult> GetStatus(CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var options = _providerFactory.GetOptions();
            var settings = await _branding.GetCurrentAsync();
            var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);

            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            var used = await _db.TenantAiUsages.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.YearMonth == ym)
                .Select(u => u.RequestCount)
                .FirstOrDefaultAsync(ct);

            var remaining = Math.Max(0, quota - used);
            return Ok(new AiStatusDto
            {
                Configured = options.IsConfigured,
                Provider = options.ResolvedProvider,
                Model = options.ResolvedModel,
                BoqSpreadsheetReady = true,
                BoqMediaReady = options.IsConfigured,
                CompanyName = settings.DisplayName,
                Currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency,
                MonthlyQuota = quota,
                MonthlyUsed = used,
                UsedThisMonth = used,
                RemainingQuota = remaining,
                RemainingThisMonth = remaining,
                YearMonth = ym
            });
        }

        [HttpGet("conversations")]
        public async Task<IActionResult> ListConversations(CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var list = await _db.AiConversations.AsNoTracking()
                .Where(c => c.TenantId == tenantId && c.UserId == userId && !c.IsDeleted)
                .OrderByDescending(c => c.UpdatedAt)
                .Take(50)
                .Select(c => new AiConversationSummaryDto
                {
                    Id = c.Id,
                    Title = c.Title,
                    CreatedAt = c.CreatedAt,
                    UpdatedAt = c.UpdatedAt,
                    MessageCount = c.Messages.Count
                })
                .ToListAsync(ct);

            return Ok(list);
        }

        [HttpGet("conversations/{id:int}")]
        public async Task<IActionResult> GetConversation(int id, CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var conv = await _db.AiConversations.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == id && c.TenantId == tenantId && c.UserId == userId && !c.IsDeleted, ct);

            if (conv == null)
                return NotFound(new { error = "Conversation not found.", code = "not_found" });

            var messages = await _db.AiMessages.AsNoTracking()
                .Where(m => m.ConversationId == conv.Id && m.TenantId == tenantId)
                .OrderBy(m => m.CreatedAt)
                .ThenBy(m => m.Id)
                .ToListAsync(ct);

            var proposalIds = messages
                .Where(m => m.ActionProposalId.HasValue)
                .Select(m => m.ActionProposalId!.Value)
                .Distinct()
                .ToList();

            var proposalsById = proposalIds.Count == 0
                ? new Dictionary<int, AiActionProposalDto>()
                : (await _db.AiActionProposals.AsNoTracking()
                    .Where(p => p.TenantId == tenantId && p.UserId == userId && proposalIds.Contains(p.Id))
                    .ToListAsync(ct))
                    .ToDictionary(p => p.Id, ZenToolExecutor.MapProposalToDto);

            var dto = new AiConversationDetailDto
            {
                Id = conv.Id,
                Title = conv.Title,
                CreatedAt = conv.CreatedAt,
                UpdatedAt = conv.UpdatedAt,
                Messages = messages.Select(m =>
                {
                    List<AiToolCallRecord>? toolCalls = null;
                    if (!string.IsNullOrWhiteSpace(m.ToolCallsJson))
                    {
                        try { toolCalls = JsonSerializer.Deserialize<List<AiToolCallRecord>>(m.ToolCallsJson); } catch { }
                    }

                    proposalsById.TryGetValue(m.ActionProposalId ?? -1, out var proposalDto);
                    return new AiMessageDto
                    {
                        Id = m.Id,
                        ConversationId = m.ConversationId,
                        Role = m.Role,
                        Content = m.Content,
                        ToolCalls = toolCalls,
                        ActionProposalId = m.ActionProposalId,
                        ActionProposal = proposalDto,
                        Proposal = proposalDto,
                        CreatedAt = m.CreatedAt
                    };
                }).ToList()
            };

            return Ok(dto);
        }

        [HttpDelete("conversations/{id:int}")]
        public async Task<IActionResult> DeleteConversation(int id, CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var conv = await _db.AiConversations
                .FirstOrDefaultAsync(c => c.Id == id && c.TenantId == tenantId && c.UserId == userId && !c.IsDeleted, ct);

            if (conv == null)
                return NotFound(new { error = "Conversation not found.", code = "not_found" });

            conv.IsDeleted = true;
            conv.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);

            return Ok(new { deleted = true, id });
        }

        [HttpPost("chat")]
        public async Task<IActionResult> Chat([FromBody] AiChatRequestDto request, CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var messageText = !string.IsNullOrWhiteSpace(request?.Message)
                ? request.Message.Trim()
                : (request?.Prompt ?? string.Empty).Trim();

            if (string.IsNullOrWhiteSpace(messageText))
                return BadRequest(new { error = "Message is required.", code = "invalid_message" });

            if (messageText.Length > 8000)
                messageText = messageText.Substring(0, 8000);

            var options = _providerFactory.GetOptions();
            if (!options.IsConfigured)
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new
                {
                    error = "Zen AI provider is not configured. Configure AI:ApiKey to enable AI Copilot chat.",
                    code = "ai_not_configured"
                });
            }

            // Enforce monthly per-company AI request quota
            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            var usage = await _db.TenantAiUsages
                .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.YearMonth == ym, ct);

            int currentUsed = usage?.RequestCount ?? 0;
            if (currentUsed >= quota)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = $"Monthly AI request quota ({quota}) exceeded for your company plan.",
                    code = "ai_quota_exceeded",
                    monthlyQuota = quota,
                    monthlyUsed = currentUsed
                });
            }

            AiConversation conversation;
            List<AiChatTurnMessage> historyTurns;

            if (request?.ConversationId is int existingId && existingId > 0)
            {
                var found = await _db.AiConversations
                    .FirstOrDefaultAsync(c => c.Id == existingId && c.TenantId == tenantId && c.UserId == userId && !c.IsDeleted, ct);
                if (found == null)
                    return NotFound(new { error = "Conversation not found.", code = "not_found" });

                conversation = found;
                var prior = await _db.AiMessages.AsNoTracking()
                    .Where(m => m.ConversationId == conversation.Id && m.TenantId == tenantId)
                    .OrderByDescending(m => m.Id)
                    .Take(14)
                    .ToListAsync(ct);

                prior.Reverse();
                historyTurns = prior.Select(m => new AiChatTurnMessage(m.Role, m.Content)).ToList();
            }
            else
            {
                conversation = new AiConversation
                {
                    TenantId = tenantId,
                    UserId = userId,
                    Title = BuildConversationTitle(messageText),
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                _db.AiConversations.Add(conversation);
                await _db.SaveChangesAsync(ct);
                historyTurns = new List<AiChatTurnMessage>();
            }

            var userMsg = new AiMessage
            {
                TenantId = tenantId,
                ConversationId = conversation.Id,
                Role = "user",
                Content = messageText,
                CreatedAt = DateTime.UtcNow
            };
            _db.AiMessages.Add(userMsg);
            await _db.SaveChangesAsync(ct);

            historyTurns.Add(new AiChatTurnMessage("user", messageText));

            var settings = await _branding.GetCurrentAsync();
            var rolesStr = string.Join(", ", _currentUser.Roles ?? Enumerable.Empty<string>());
            var currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency;

            var systemInstruction =
                $"You are Zen, the AI Operations & Estimation Copilot for {settings.DisplayName} inside FieldZenPro. " +
                $"Current user email: {_currentUser.Email ?? "unknown"}, roles: {(string.IsNullOrWhiteSpace(rolesStr) ? "Staff" : rolesStr)}. " +
                $"Company default currency: {currency}, default GST: {settings.DefaultGstPercent}%. " +
                "All tool outputs are strictly scoped to this company and this user's permissions. " +
                "Never invent document numbers, prices, or records. Always call the provided tools before answering factual company questions. " +
                "For any create/write request, call the matching propose_create_* tool so the user can review and confirm the action card.";

            _toolExecutor.ConversationId = conversation.Id;
            var provider = _providerFactory.GetProvider();

            AiChatCompletionResult completion;
            try
            {
                completion = await provider.CompleteChatAsync(systemInstruction, historyTurns, _toolExecutor, ct);
            }
            catch (AiNotConfiguredException ex)
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = ex.Message, code = "ai_not_configured" });
            }

            int? proposalId = completion.CreatedProposalIds.Count > 0
                ? completion.CreatedProposalIds[^1]
                : null;

            var assistantMsg = new AiMessage
            {
                TenantId = tenantId,
                ConversationId = conversation.Id,
                Role = "assistant",
                Content = completion.Content,
                ToolCallsJson = completion.ToolCalls.Count > 0 ? JsonSerializer.Serialize(completion.ToolCalls) : null,
                ActionProposalId = proposalId,
                CreatedAt = DateTime.UtcNow
            };

            _db.AiMessages.Add(assistantMsg);
            conversation.UpdatedAt = DateTime.UtcNow;

            if (usage == null)
            {
                usage = new TenantAiUsage
                {
                    TenantId = tenantId,
                    YearMonth = ym,
                    RequestCount = 1,
                    PromptTokens = completion.PromptTokens,
                    CompletionTokens = completion.CompletionTokens,
                    UpdatedAt = DateTime.UtcNow
                };
                _db.TenantAiUsages.Add(usage);
            }
            else
            {
                usage.RequestCount += 1;
                usage.PromptTokens += completion.PromptTokens;
                usage.CompletionTokens += completion.CompletionTokens;
                usage.UpdatedAt = DateTime.UtcNow;
            }

            await _db.SaveChangesAsync(ct);

            AiActionProposalDto? proposalDto = null;
            if (proposalId.HasValue)
            {
                var proposalEntity = await _db.AiActionProposals.AsNoTracking()
                    .FirstOrDefaultAsync(p => p.Id == proposalId.Value && p.TenantId == tenantId && p.UserId == userId, ct);
                if (proposalEntity != null)
                    proposalDto = ZenToolExecutor.MapProposalToDto(proposalEntity);
            }

            var remainingAfter = Math.Max(0, quota - usage.RequestCount);
            var assistantMessageDto = new AiMessageDto
            {
                Id = assistantMsg.Id,
                ConversationId = conversation.Id,
                Role = "assistant",
                Content = assistantMsg.Content,
                ToolCalls = completion.ToolCalls,
                ActionProposalId = proposalId,
                ActionProposal = proposalDto,
                Proposal = proposalDto,
                CreatedAt = assistantMsg.CreatedAt
            };

            return Ok(new AiChatResponseDto
            {
                ConversationId = conversation.Id,
                ConversationTitle = conversation.Title,
                UserMessageId = userMsg.Id,
                MessageId = assistantMsg.Id,
                Role = "assistant",
                Reply = assistantMsg.Content,
                Content = assistantMsg.Content,
                CreatedAt = assistantMsg.CreatedAt,
                ToolCalls = completion.ToolCalls,
                ActionProposalId = proposalId,
                ActionProposal = proposalDto,
                Message = assistantMessageDto,
                UsedThisMonth = usage.RequestCount,
                RemainingThisMonth = remainingAfter,
                Usage = new AiUsageDto
                {
                    MonthlyQuota = quota,
                    MonthlyUsed = usage.RequestCount,
                    RemainingQuota = remainingAfter,
                    PromptTokens = completion.PromptTokens,
                    CompletionTokens = completion.CompletionTokens
                }
            });
        }

        [HttpPost("actions/{id:int}/confirm")]
        public async Task<IActionResult> ConfirmAction(int id, CancellationToken ct)
        {
            if (!TryGetContext(out _, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            try
            {
                var dto = await _toolExecutor.ConfirmProposalAsync(id, ct);
                return Ok(dto);
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message, code = "not_found" });
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = ex.Message, code = "forbidden" });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { error = ex.Message, code = "invalid_proposal_state" });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message, code = "action_execution_failed" });
            }
        }

        [HttpPost("actions/{id:int}/cancel")]
        public async Task<IActionResult> CancelAction(int id, CancellationToken ct)
        {
            if (!TryGetContext(out _, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            try
            {
                var dto = await _toolExecutor.CancelProposalAsync(id, ct);
                return Ok(dto);
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message, code = "not_found" });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { error = ex.Message, code = "invalid_proposal_state" });
            }
        }

        public class BoqUploadFormRequest
        {
            public IFormFile? File { get; set; }
            public int? CustomerId { get; set; }
            public string? CustomerName { get; set; }
            public int? SiteId { get; set; }
            public string? QuoteHeadline { get; set; }
            public string? BoqReferenceNumber { get; set; }
            public string? ProjectCode { get; set; }
            public decimal? GstPercentage { get; set; }
            public string? BoqText { get; set; }
        }

        [HttpPost("boq-to-quote")]
        [RequestSizeLimit(MaxBoqUploadBytes)]
        public async Task<IActionResult> BoqToQuote([FromForm] BoqUploadFormRequest form, CancellationToken ct)
        {
            if (!TryGetContext(out _, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var opts = new BoqQuoteCreationOptions
            {
                CustomerId = form.CustomerId,
                CustomerName = form.CustomerName,
                SiteId = form.SiteId,
                QuoteHeadline = form.QuoteHeadline,
                BoqReferenceNumber = form.BoqReferenceNumber,
                ProjectCode = form.ProjectCode,
                GstPercentage = form.GstPercentage
            };

            try
            {
                if (form.File != null && form.File.Length > 0)
                {
                    if (form.File.Length > MaxBoqUploadBytes)
                        return BadRequest(new { error = "BOQ file exceeds the 15 MB size limit.", code = "file_too_large" });

                    await using var ms = new MemoryStream((int)form.File.Length);
                    await form.File.CopyToAsync(ms, ct);
                    var result = await _boqService.GenerateFromFileAsync(
                        ms.ToArray(),
                        form.File.FileName,
                        form.File.ContentType,
                        opts,
                        ct);
                    return Ok(result);
                }

                if (!string.IsNullOrWhiteSpace(form.BoqText))
                {
                    var result = await _boqService.GenerateFromTextAsync(form.BoqText, opts, ct);
                    return Ok(result);
                }

                return BadRequest(new { error = "Upload a BOQ file (.xlsx, .csv, .pdf, .png, .jpg) or provide boqText.", code = "file_required" });
            }
            catch (AiNotConfiguredException ex)
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = ex.Message, code = "ai_not_configured" });
            }
            catch (AiQuotaExceededException ex)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = ex.Message,
                    code = "ai_quota_exceeded",
                    monthlyQuota = ex.MonthlyQuota,
                    monthlyUsed = ex.MonthlyUsed
                });
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = ex.Message, code = "forbidden" });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message, code = "not_found" });
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { error = ex.Message, code = "invalid_boq" });
            }
        }

        [HttpPost("boq-text-to-quote")]
        public async Task<IActionResult> BoqTextToQuote([FromBody] BoqTextToQuoteRequestDto request, CancellationToken ct)
        {
            if (!TryGetContext(out _, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            var text = !string.IsNullOrWhiteSpace(request?.BoqText)
                ? request.BoqText
                : (request?.Text ?? string.Empty);

            if (string.IsNullOrWhiteSpace(text))
                return BadRequest(new { error = "boqText is required.", code = "invalid_boq" });

            var opts = new BoqQuoteCreationOptions
            {
                CustomerId = request?.CustomerId,
                CustomerName = request?.CustomerName,
                SiteId = request?.SiteId,
                QuoteHeadline = request?.QuoteHeadline,
                BoqReferenceNumber = request?.BoqReferenceNumber,
                ProjectCode = request?.ProjectCode,
                GstPercentage = request?.GstPercentage
            };

            try
            {
                var result = await _boqService.GenerateFromTextAsync(text, opts, ct);
                return Ok(result);
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = ex.Message, code = "forbidden" });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message, code = "not_found" });
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { error = ex.Message, code = "invalid_boq" });
            }
        }

        private static string BuildConversationTitle(string message)
        {
            var firstLine = message.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim()
                            ?? "New Conversation";
            return firstLine.Length <= 80 ? firstLine : firstLine.Substring(0, 77) + "...";
        }
    }
}
