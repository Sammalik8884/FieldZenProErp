using System.Collections.Generic;

namespace FieldZenPro.Application.DTOs.Company
{
    public class TenantAiGovernanceDto
    {
        public bool AiEnabled { get; set; } = true;
        public int SalesmanMonthlyLimit { get; set; } = 100;
        public int EstimationMonthlyLimit { get; set; } = 200;
        public int OtherStaffMonthlyLimit { get; set; } = 75;
    }

    public class TenantWorkflowRulesDto
    {
        public List<string> CeoEmails { get; set; } = new();
        public List<string> DirectorEmails { get; set; } = new();
        public List<string> AccountsNotifyEmails { get; set; } = new();
        public List<string> EstimationLeadEmails { get; set; } = new();
        public Dictionary<string, string> SubmitterApproverMap { get; set; } = new();
        public TenantAiGovernanceDto? AiGovernance { get; set; }
    }

    public class TenantSettingsDto
    {
        public int TenantId { get; set; }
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
        public bool UseLegacyStaticLetterhead { get; set; }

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

        /// <summary>ISO-like country code (PK, US, AE, SA, GB, GLOBAL). Null on update keeps the existing value.</summary>
        public string? CountryCode { get; set; }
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

        public TenantWorkflowRulesDto WorkflowRules { get; set; } = new();
    }

    public class RolePermissionMatrixDto
    {
        public List<string> AllCapabilities { get; set; } = new();
        public Dictionary<string, List<string>> RoleCapabilities { get; set; } = new();
        public List<UserCapabilityGrantDto> UserOverrides { get; set; } = new();
    }

    public class UserCapabilityGrantDto
    {
        public string UserId { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string FullName { get; set; } = string.Empty;
        public string Capability { get; set; } = string.Empty;
        public bool IsGranted { get; set; }
    }

    public class UpdateRoleCapabilityRequest
    {
        public string RoleName { get; set; } = string.Empty;
        public string Capability { get; set; } = string.Empty;
        public bool IsGranted { get; set; }
    }

    public class UpdateUserCapabilityRequest
    {
        public string UserId { get; set; } = string.Empty;
        public string Capability { get; set; } = string.Empty;
        public bool IsGranted { get; set; }
    }
}
