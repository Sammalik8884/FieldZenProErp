using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Domain.Entities.Finance;

namespace FieldZenPro.Application.Interfaces
{
    /// <summary>ERP side of the Enterprise HRM bridge: connection, workforce sync, finance ingestion and closed-loop reconciliation.</summary>
    public interface IHrmIntegrationService
    {
        Task<HrmStatusDto> GetStatusAsync();
        Task<HrmStatusDto> ConnectAsync(HrmConnectRequestDto? dto = null);
        Task<HrmSyncWorkforceResultDto> SyncWorkforceAsync(HrmSyncWorkforceRequestDto dto);
        Task<int> PushFieldInputsAsync(int year, int month);
        Task<HrmPullResultDto> PullFinancesAsync();
        Task<HrmSsoLaunchResultDto> CreateSsoLaunchAsync();
        Task<HrmVoucherDto> DisburseVoucherAsync(int voucherId, HrmDisburseVoucherDto dto);
        Task<HrmWorkflowResultDto> RunCompleteWorkflowAsync(HrmRunWorkflowRequestDto dto);

        /// <summary>Webhook entry: verifies the HMAC signature and returns the tenant connection (never trusts a tenant id from the caller).</summary>
        Task<HrmTenantConnection> VerifyInboundAsync(string? product, string? externalTenantId, string? hrmCompanyId, string? timestamp, string? signature, string body);

        /// <summary>Posts one HRM event. Must run inside an ITenantScope for the verified tenant. Idempotent on the event key.</summary>
        Task<HrmIngestResultDto> IngestEventAsync(HrmInboundEventDto evt, string rawPayloadJson);

        /// <summary>Called after any payment lands on an ARF; reconciles a linked HRM voucher and notifies HRM. Never throws.</summary>
        Task OnArfPaymentAsync(int amountRequestFormId);
    }
}
