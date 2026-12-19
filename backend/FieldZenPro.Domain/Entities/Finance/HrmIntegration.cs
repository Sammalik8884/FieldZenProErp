using System;
using System.Collections.Generic;
using FieldZenPro.Domain.Common;
using FieldZenPro.Domain.Interfaces;

namespace FieldZenPro.Domain.Entities.Finance
{
    /// <summary>One ERP company's link to its own isolated company inside the Enterprise HRM product.</summary>
    public class HrmTenantConnection : BaseEntity, ISoftDeletable
    {
        public bool IsDeleted { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public string ProductKey { get; set; } = "mytecherp";
        public string HrmApiBaseUrl { get; set; } = string.Empty;
        public string HrmFrontendUrl { get; set; } = string.Empty;
        public int HrmCompanyId { get; set; }
        public string HrmCompanyName { get; set; } = string.Empty;
        /// <summary>256-bit HMAC secret shared with exactly this HRM company.</summary>
        public string SharedSecret { get; set; } = string.Empty;
        public bool IsConnected { get; set; }
        public bool AutoCreateDisbursementArf { get; set; } = true;
        public bool AutoSyncExpensesAndPayslips { get; set; } = true;
        public DateTime? ConnectedAt { get; set; }
        public DateTime? LastSyncedAt { get; set; }
        public string? LastSyncSummary { get; set; }
    }

    /// <summary>Balanced double-entry journal voucher posted from an HRM financial event.</summary>
    public class HrmFinancialVoucher : BaseEntity, ISoftDeletable
    {
        public bool IsDeleted { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public string VoucherNumber { get; set; } = string.Empty;
        public string IdempotencyKey { get; set; } = string.Empty;
        /// <summary>PAYROLL_RUN_FINALIZED | ADVANCE_APPROVED | LOAN_ISSUED | SETTLEMENT_FINALIZED</summary>
        public string EventType { get; set; } = string.Empty;
        public int HrmCompanyId { get; set; }
        public int HrmSourceEntityId { get; set; }
        public string HrmReferenceCode { get; set; } = string.Empty;
        public int? PeriodYear { get; set; }
        public int? PeriodMonth { get; set; }
        public string Currency { get; set; } = "PKR";
        public string SummaryDescription { get; set; } = string.Empty;
        public decimal GrossAmount { get; set; }
        public decimal NetPayableAmount { get; set; }
        public decimal StatutoryLiabilitiesAmount { get; set; }
        public decimal RecoveriesAmount { get; set; }
        public decimal TotalDebit { get; set; }
        public decimal TotalCredit { get; set; }
        public int? LinkedAmountRequestFormId { get; set; }
        public AmountRequestForm? LinkedAmountRequestForm { get; set; }
        public string? LinkedArfNumber { get; set; }
        public int? LinkedExpenseId { get; set; }
        public Expense? LinkedExpense { get; set; }
        /// <summary>PostedPendingDisbursement | PartiallyReleased | DisbursedAndReconciled | SettledZeroNet</summary>
        public string PaymentStatus { get; set; } = "PostedPendingDisbursement";
        public decimal DisbursedAmount { get; set; }
        public DateTime? DisbursedAt { get; set; }
        public string? PaymentReference { get; set; }
        public string RawPayloadJson { get; set; } = "{}";
        public ICollection<HrmFinancialVoucherLine> Lines { get; set; } = new List<HrmFinancialVoucherLine>();
    }

    public class HrmFinancialVoucherLine : BaseEntity
    {
        public int VoucherId { get; set; }
        public HrmFinancialVoucher Voucher { get; set; } = null!;
        public string AccountCode { get; set; } = string.Empty;
        public string AccountName { get; set; } = string.Empty;
        /// <summary>Expense | Asset | Liability</summary>
        public string AccountCategory { get; set; } = string.Empty;
        public string? CostCenterOrDepartment { get; set; }
        public string? EmployeeName { get; set; }
        public decimal Debit { get; set; }
        public decimal Credit { get; set; }
        public string? Narration { get; set; }
    }
}
