using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.AI;
using FieldZenPro.Domain.Roles;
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
        private readonly ITenantPermissionService _permissions;
        private readonly IChatModelProviderFactory _providerFactory;
        private readonly IZenToolExecutor _toolExecutor;
        private readonly IBoqToQuoteService _boqService;

        public AiController(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            ITenantBrandingService branding,
            ITenantPermissionService permissions,
            IChatModelProviderFactory providerFactory,
            IZenToolExecutor toolExecutor,
            IBoqToQuoteService boqService)
        {
            _db = db;
            _currentUser = currentUser;
            _branding = branding;
            _permissions = permissions;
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

        private List<string> GetCurrentRolesList()
        {
            var list = _currentUser.Roles?.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()).ToList()
                       ?? new List<string>();
            if (!string.IsNullOrWhiteSpace(_currentUser.Role))
            {
                var primary = _currentUser.Role.Trim();
                if (!list.Any(r => string.Equals(r, primary, StringComparison.OrdinalIgnoreCase)))
                    list.Add(primary);
            }
            return list;
        }

        private async Task<bool> IsCeoUserAsync()
        {
            var roles = GetCurrentRolesList();
            if (roles.Any(r => string.Equals(r, Roles.Admin, StringComparison.OrdinalIgnoreCase) ||
                               string.Equals(r, "Admin", StringComparison.OrdinalIgnoreCase)))
                return true;
            return await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);
        }

        private static int? ResolveRoleMonthlyLimit(IReadOnlyCollection<string> roles, bool isCeo, TenantAiGovernanceDto gov)
        {
            if (isCeo) return null;

            bool hasEst = roles.Any(r =>
                string.Equals(r, Roles.Estimation, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r, Roles.Engineer, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r, Roles.Manager, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r, "Manager", StringComparison.OrdinalIgnoreCase));
            bool hasSales = roles.Any(r => string.Equals(r, Roles.Salesman, StringComparison.OrdinalIgnoreCase));

            var caps = new List<int>();
            if (hasEst) caps.Add(Math.Max(0, gov.EstimationMonthlyLimit));
            if (hasSales) caps.Add(Math.Max(0, gov.SalesmanMonthlyLimit));
            if (!hasEst && !hasSales) caps.Add(Math.Max(0, gov.OtherStaffMonthlyLimit));
            return caps.Count > 0 ? caps.Max() : Math.Max(0, gov.OtherStaffMonthlyLimit);
        }

        private async Task<int> CountUserAssistantMessagesThisMonthAsync(int tenantId, string userId, CancellationToken ct)
        {
            var now = DateTime.UtcNow;
            var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
            return await _db.AiMessages.AsNoTracking()
                .Where(m => m.TenantId == tenantId &&
                            m.Role == "assistant" &&
                            m.CreatedAt >= monthStart &&
                            m.Conversation != null &&
                            m.Conversation.UserId == userId)
                .CountAsync(ct);
        }

        [HttpGet("status")]
        public async Task<IActionResult> GetStatus(CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            await _toolExecutor.WarmRoleContextAsync(ct);
            var options = _providerFactory.GetOptions();
            var settings = await _branding.GetCurrentAsync();
            var gov = settings.WorkflowRules?.AiGovernance ?? new TenantAiGovernanceDto();
            bool isCeo = await IsCeoUserAsync();
            var roles = GetCurrentRolesList();
            var userRoleLimit = ResolveRoleMonthlyLimit(roles, isCeo, gov);
            var userUsed = await CountUserAssistantMessagesThisMonthAsync(tenantId, userId, ct);

            var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);

            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            if (quota <= 0 && gov.AiEnabled)
            {
                var rawRules = await _db.TenantSettings.AsNoTracking()
                    .Where(s => s.TenantId == tenantId)
                    .Select(s => s.WorkflowRulesJson)
                    .FirstOrDefaultAsync(ct);
                if (string.IsNullOrWhiteSpace(rawRules) || !rawRules.Contains("AiGovernance", StringComparison.OrdinalIgnoreCase))
                {
                    var tenantToHeal = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId, ct);
                    if (tenantToHeal != null && tenantToHeal.AiMonthlyQuota <= 0)
                    {
                        tenantToHeal.AiMonthlyQuota = 5000;
                        await _db.SaveChangesAsync(ct);
                        quota = 5000;
                    }
                }
            }

            var used = await _db.TenantAiUsages.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.YearMonth == ym)
                .Select(u => u.RequestCount)
                .FirstOrDefaultAsync(ct);

            var remaining = gov.AiEnabled ? Math.Max(0, quota - used) : 0;
            var effectiveRemaining = !gov.AiEnabled
                ? 0
                : userRoleLimit.HasValue
                    ? Math.Min(remaining, Math.Max(0, userRoleLimit.Value - userUsed))
                    : remaining;

            return Ok(new AiStatusDto
            {
                Configured = options.IsConfigured,
                Provider = options.ResolvedProvider,
                Model = options.ResolvedModel,
                VisionModel = options.ResolvedVisionModel,
                AiEnabled = gov.AiEnabled,
                IsCeo = isCeo,
                RoleScope = _toolExecutor.GetRoleScopeDescription(),
                AssignedModules = _toolExecutor.GetAssignedModules().ToList(),
                BoqSpreadsheetReady = true,
                BoqMediaReady = options.IsConfigured && gov.AiEnabled,
                CompanyName = settings.DisplayName,
                Currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency,
                MonthlyQuota = quota,
                MonthlyUsed = used,
                UsedThisMonth = used,
                RemainingQuota = remaining,
                RemainingThisMonth = remaining,
                UserMonthlyLimit = userRoleLimit,
                UserUsedThisMonth = userUsed,
                EffectiveRemainingThisMonth = effectiveRemaining,
                YearMonth = ym
            });
        }

        [HttpGet("governance")]
        public async Task<IActionResult> GetGovernance(CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out _))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            if (!await IsCeoUserAsync())
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "Only the CEO can access Zen AI Governance & Limits.", code = "forbidden" });

            return Ok(await BuildGovernanceSummaryAsync(tenantId, ct));
        }

        [HttpPut("governance")]
        public async Task<IActionResult> UpdateGovernance([FromBody] UpdateAiGovernanceRequestDto request, CancellationToken ct)
        {
            if (!TryGetContext(out int tenantId, out string userId))
                return Unauthorized(new { error = "Tenant context required.", code = "unauthorized" });

            if (!await IsCeoUserAsync())
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "Only the CEO can modify Zen AI usage limits.", code = "forbidden" });

            if (request == null)
                return BadRequest(new { error = "Request payload is required.", code = "invalid_request" });

            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId, ct);
            if (tenant == null)
                return NotFound(new { error = "Company not found.", code = "not_found" });

            int oldQuota = tenant.AiMonthlyQuota;
            tenant.AiMonthlyQuota = Math.Clamp(request.CompanyMonthlyQuota, 0, 100000);

            var settingsEntity = await _db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId, ct);
            if (settingsEntity == null)
            {
                await _branding.EnsureDefaultSettingsAsync(tenantId, tenant.CompanyName, tenant.CountryCode);
                settingsEntity = await _db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId, ct);
            }

            TenantWorkflowRulesDto rules = new();
            if (settingsEntity != null && !string.IsNullOrWhiteSpace(settingsEntity.WorkflowRulesJson))
            {
                try
                {
                    rules = JsonSerializer.Deserialize<TenantWorkflowRulesDto>(
                        settingsEntity.WorkflowRulesJson,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new TenantWorkflowRulesDto();
                }
                catch { }
            }

            var gov = new TenantAiGovernanceDto
            {
                AiEnabled = request.AiEnabled,
                SalesmanMonthlyLimit = Math.Clamp(request.SalesmanMonthlyLimit, 0, 50000),
                EstimationMonthlyLimit = Math.Clamp(request.EstimationMonthlyLimit, 0, 50000),
                OtherStaffMonthlyLimit = Math.Clamp(request.OtherStaffMonthlyLimit, 0, 50000)
            };
            rules.AiGovernance = gov;

            if (settingsEntity != null)
            {
                settingsEntity.WorkflowRulesJson = JsonSerializer.Serialize(rules);
            }

            _db.AuditLogs.Add(new AuditLog
            {
                TenantId = tenantId,
                EntityName = "ZenAiGovernance",
                EntityId = tenantId,
                Action = "Updated",
                UserId = userId,
                OldValue = $"CompanyQuota={oldQuota}",
                NewValue = $"CompanyQuota={tenant.AiMonthlyQuota};Salesman={gov.SalesmanMonthlyLimit};Estimation={gov.EstimationMonthlyLimit};Other={gov.OtherStaffMonthlyLimit};Enabled={gov.AiEnabled}",
                Details = $"CEO updated Zen AI limits: Company={tenant.AiMonthlyQuota}/mo, Salesman={gov.SalesmanMonthlyLimit}/mo, Estimation={gov.EstimationMonthlyLimit}/mo, Other={gov.OtherStaffMonthlyLimit}/mo, Active={gov.AiEnabled}",
                Timestamp = DateTime.UtcNow
            });

            await _db.SaveChangesAsync(ct);
            _branding.InvalidateCache(tenantId);

            return Ok(await BuildGovernanceSummaryAsync(tenantId, ct));
        }

        private async Task<AiGovernanceSummaryDto> BuildGovernanceSummaryAsync(int tenantId, CancellationToken ct)
        {
            var options = _providerFactory.GetOptions();
            var settings = await _branding.GetForTenantAsync(tenantId);
            var gov = settings.WorkflowRules?.AiGovernance ?? new TenantAiGovernanceDto();
            var now = DateTime.UtcNow;
            var ym = now.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);

            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            var usage = await _db.TenantAiUsages.AsNoTracking()
                .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.YearMonth == ym, ct);

            int used = usage?.RequestCount ?? 0;

            var users = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.IsActive)
                .Select(u => new { u.Id, u.FullName, u.Email })
                .ToListAsync(ct);

            var userIds = users.Select(u => u.Id).ToList();
            var roleMappings = await (from ur in _db.UserRoles.AsNoTracking()
                                      join r in _db.Roles.AsNoTracking() on ur.RoleId equals r.Id
                                      where userIds.Contains(ur.UserId)
                                      select new { ur.UserId, RoleName = r.Name ?? "Staff" }).ToListAsync(ct);

            var rolesByUser = roleMappings
                .GroupBy(x => x.UserId)
                .ToDictionary(g => g.Key, g => g.Select(x => x.RoleName).ToList());

            var msgCounts = await _db.AiMessages.AsNoTracking()
                .Where(m => m.TenantId == tenantId && m.Role == "assistant" && m.CreatedAt >= monthStart && m.Conversation != null)
                .GroupBy(m => m.Conversation!.UserId)
                .Select(g => new { UserId = g.Key, Count = g.Count() })
                .ToListAsync(ct);

            var countsByUser = msgCounts.ToDictionary(x => x.UserId, x => x.Count);

            var breakdown = users
                .Select(u =>
                {
                    rolesByUser.TryGetValue(u.Id, out var rList);
                    rList ??= new List<string>();
                    bool userIsCeo = rList.Any(r => string.Equals(r, Roles.Admin, StringComparison.OrdinalIgnoreCase) ||
                                                    string.Equals(r, "Admin", StringComparison.OrdinalIgnoreCase));
                    string primaryRole = rList.FirstOrDefault() ?? "Staff";
                    countsByUser.TryGetValue(u.Id, out int reqUsed);
                    return new AiUserUsageItemDto
                    {
                        UserId = u.Id,
                        FullName = string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? "User") : u.FullName,
                        Email = u.Email ?? string.Empty,
                        PrimaryRole = primaryRole,
                        RequestsUsed = reqUsed,
                        RoleMonthlyLimit = ResolveRoleMonthlyLimit(rList, userIsCeo, gov)
                    };
                })
                .OrderByDescending(x => x.RequestsUsed)
                .ThenBy(x => x.FullName)
                .Take(25)
                .ToList();

            return new AiGovernanceSummaryDto
            {
                Configured = options.IsConfigured,
                Provider = options.ResolvedProvider,
                ChatModel = options.ResolvedModel,
                VisionModel = options.ResolvedVisionModel,
                AiEnabled = gov.AiEnabled,
                YearMonth = ym,
                CompanyMonthlyQuota = quota,
                CompanyMonthlyUsed = used,
                CompanyRemaining = Math.Max(0, quota - used),
                PromptTokens = usage?.PromptTokens ?? 0L,
                CompletionTokens = usage?.CompletionTokens ?? 0L,
                SalesmanMonthlyLimit = gov.SalesmanMonthlyLimit,
                EstimationMonthlyLimit = gov.EstimationMonthlyLimit,
                OtherStaffMonthlyLimit = gov.OtherStaffMonthlyLimit,
                UserBreakdown = breakdown
            };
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

            var settings = await _branding.GetCurrentAsync();
            var gov = settings.WorkflowRules?.AiGovernance ?? new TenantAiGovernanceDto();

            // Enforce monthly per-company AI request quota + CEO AI governance & per-role caps
            var quota = await _db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.AiMonthlyQuota)
                .FirstOrDefaultAsync(ct);

            if (quota <= 0 && gov.AiEnabled)
            {
                var rawRules = await _db.TenantSettings.AsNoTracking()
                    .Where(s => s.TenantId == tenantId)
                    .Select(s => s.WorkflowRulesJson)
                    .FirstOrDefaultAsync(ct);
                if (string.IsNullOrWhiteSpace(rawRules) || !rawRules.Contains("AiGovernance", StringComparison.OrdinalIgnoreCase))
                {
                    var tenantToHeal = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId, ct);
                    if (tenantToHeal != null && tenantToHeal.AiMonthlyQuota <= 0)
                    {
                        tenantToHeal.AiMonthlyQuota = 5000;
                        await _db.SaveChangesAsync(ct);
                        quota = 5000;
                    }
                }
            }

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

            if (!gov.AiEnabled)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = "Zen AI Copilot is currently paused by your CEO.",
                    code = "ai_paused_by_ceo",
                    monthlyQuota = quota,
                    monthlyUsed = currentUsed
                });
            }

            bool isCeo = await IsCeoUserAsync();
            var userRoles = GetCurrentRolesList();
            int? userRoleCap = ResolveRoleMonthlyLimit(userRoles, isCeo, gov);
            if (userRoleCap.HasValue)
            {
                int userUsedThisMonth = await CountUserAssistantMessagesThisMonthAsync(tenantId, userId, ct);
                if (userUsedThisMonth >= userRoleCap.Value)
                {
                    return StatusCode(StatusCodes.Status429TooManyRequests, new
                    {
                        error = $"Monthly AI usage limit ({userRoleCap.Value}) for your role has been reached. Contact your CEO to increase your AI limit.",
                        code = "ai_role_limit_exceeded",
                        monthlyQuota = userRoleCap.Value,
                        monthlyUsed = userUsedThisMonth
                    });
                }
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

            await _toolExecutor.WarmRoleContextAsync(ct);
            var rolesStr = string.Join(", ", userRoles);
            var currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency;
            var roleScope = _toolExecutor.GetRoleScopeDescription();
            var rolePlaybookDirective = _toolExecutor.GetRolePlaybookPrompt(request?.CurrentPath);

            var systemInstruction =
                $"You are Zen, the AI Operations & Estimation Copilot for {settings.DisplayName} inside FzpERP. " +
                $"Current user email: {_currentUser.Email ?? "unknown"}, roles: {(string.IsNullOrWhiteSpace(rolesStr) ? "Staff" : rolesStr)}, active permission scope: {roleScope}. " +
                $"Company default currency: {currency}, default GST: {settings.DefaultGstPercent}%. " +
                "All declared tools and database queries are strictly restricted to this company and this user's role permissions. " +
                rolePlaybookDirective +
                "Never invent document numbers, prices, or records. Always call the specific tool matching the user's question before answering factual company questions, and do NOT repeat a generic company overview if the user asked about a specific module, lead, visit, calendar meeting, return, expense, form, or quotation. " +
                "QUOTATION GENERATION RULES: Whenever a permitted user asks to create, draft, or prepare a quotation, ALWAYS call propose_create_draft_quotation — EVEN IF there is NO customer history, NO existing quotations in the database, or the client is brand new. " +
                "propose_create_draft_quotation automatically prices both Local and Imported items from the database product catalog using the exact Custom Quotation formula (FX rate, cost factor, import/transport/profit percentages, auto-filled catalog product names, and default GST tax). " +
                "Do NOT pass a guessed unitPrice on items unless the user explicitly specified a manual price — omit unitPrice so the database catalog pricing engine computes the exact price or flags unavailable items. " +
                "If propose_create_draft_quotation returns any unmatchedItems (items not found in the database), you MUST clearly highlight each missing item in your reply so the user knows which items need manual pricing in the Draft Quotation editor. " +
                "For any create/update request allowed for their role, call the matching propose_* tool so the user can review and confirm the action card. " +
                "NEVER mention internal tool or function names (such as get_company_overview, query_arfs, query_cheques_and_treasury, propose_create_customer, propose_create_draft_quotation, etc.), SQL table names, or internal role-scope labels in your response; write strictly in natural, clean, user-friendly business language. " +
                "FORMATTING RULES: Do NOT clutter replies with markdown hashes (#, ##, ###), horizontal dividers (---), emojis, backticks around IDs/words, or excessive asterisks (*, **); write clean, concise executive prose and simple bullet lists.";

            _toolExecutor.ConversationId = conversation.Id;
            var provider = _providerFactory.GetProvider();

            AiChatCompletionResult completion;
            try
            {
                completion = await provider.CompleteChatAsync(systemInstruction, historyTurns, _toolExecutor, ct);
            }
            catch (AiNotConfiguredException ex)
            {
                _db.AiMessages.Remove(userMsg);
                await _db.SaveChangesAsync(ct);
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = ex.Message, code = "ai_not_configured" });
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception)
            {
                // Prevent poisoning conversation history with dangling consecutive user messages, and provide a live deterministic fallback snapshot!
                try
                {
                    var fallbackProvider = new FakeChatModelProvider(options);
                    completion = await fallbackProvider.CompleteChatAsync(systemInstruction, historyTurns, _toolExecutor, ct);
                }
                catch
                {
                    _db.AiMessages.Remove(userMsg);
                    await _db.SaveChangesAsync(ct);
                    return StatusCode(StatusCodes.Status503ServiceUnavailable, new
                    {
                        error = "Zen AI experienced a temporary connection issue. Please try sending your message again.",
                        code = "ai_temporary_unavailable"
                    });
                }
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
                    code = ex.ErrorCode,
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
