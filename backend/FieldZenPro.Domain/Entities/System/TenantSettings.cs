using FieldZenPro.Domain.Common;

namespace FieldZenPro.Domain.Entities.System
{
    public class TenantSettings : BaseEntity
    {
        public string LegalName { get; set; } = string.Empty;
        public string DisplayName { get; set; } = string.Empty;
        public string Tagline { get; set; } = "Industrial & Commercial Solutions";
        public string NtnNumber { get; set; } = string.Empty;
        public string StrnNumber { get; set; } = string.Empty;

        public string Phone { get; set; } = string.Empty;
        public string SecondaryPhone { get; set; } = string.Empty;
        public string SupportEmail { get; set; } = string.Empty;
        public string Website { get; set; } = string.Empty;
        public string HeadOfficeAddress { get; set; } = string.Empty;
        public string RegionalOfficesJson { get; set; } = "[]";

        public string? LogoUrl { get; set; }
        public string? HeaderImageUrl { get; set; }
        public string? FooterImageUrl { get; set; }
        public string? StampUrl { get; set; }
        public bool UseLegacyStaticLetterhead { get; set; } = false;

        public string SignatoryName { get; set; } = string.Empty;
        public string SignatoryTitle { get; set; } = string.Empty;
        public string SignatoryPhone { get; set; } = string.Empty;
        public string SignatoryEmail { get; set; } = string.Empty;

        public string EstimationSignatoryName { get; set; } = string.Empty;
        public string EstimationSignatoryTitle { get; set; } = string.Empty;
        public string EstimationSignatoryPhone { get; set; } = string.Empty;
        public string EstimationSignatoryEmail { get; set; } = string.Empty;

        public string InvoiceIssuerName { get; set; } = string.Empty;
        public string InvoiceIssuerEmail { get; set; } = string.Empty;

        public string PrimaryBankName { get; set; } = string.Empty;
        public string PrimaryBankAccountTitle { get; set; } = string.Empty;
        public string PrimaryBankIban { get; set; } = string.Empty;

        public string SecondaryBankName { get; set; } = string.Empty;
        public string SecondaryBankAccountTitle { get; set; } = string.Empty;
        public string SecondaryBankIban { get; set; } = string.Empty;

        public string MonthlyReportEmails { get; set; } = string.Empty;

        [global::System.ComponentModel.DataAnnotations.MaxLength(8)] public string CountryCode { get; set; } = "PK";
        public string Currency { get; set; } = "PKR";
        public string TimeZone { get; set; } = "Asia/Karachi";
        public decimal DefaultGstPercent { get; set; } = 18m;
        public decimal DefaultProvincialTaxPercent { get; set; } = 16m;
        public decimal DefaultIncomeTaxPercent { get; set; } = 0m;

        public string QuotationPrefix { get; set; } = "QT";
        public string InvoicePrefix { get; set; } = "INV-";
        public string EmployeePrefix { get; set; } = "EMP";
        public string ArfPrefix { get; set; } = "ARF";
        public string PoPrefix { get; set; } = "PO";
        public string WorkOrderPrefix { get; set; } = "JOB";

        /// <summary>
        /// JSON object storing optional per-company workflow email routing rules
        /// (directorEmails, ceoEmails, accountsNotifyEmails, estimationLeadEmails, submitterApproverMap).
        /// When empty, routing uses standard company roles automatically.
        /// </summary>
        public string WorkflowRulesJson { get; set; } = "{}";
    }
}
