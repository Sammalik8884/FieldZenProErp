using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Domain.Entities
{
    public class Tenant
    {
        [Key] 
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }
        public string CompanyName { get; set; }=string.Empty;
        public string SubscriptionPlan { get; set; } = "Free";
        public DateTime CreatedAt { get; set; }=DateTime.UtcNow;
        public DateTime SubscriptionExpiresAt { get; set; }
        public DateTime? TrialStartedAt { get; set; }
        public bool IsActive { get; set; }=true;

        /// <summary>Maximum number of ACTIVE users (seats) this company may have.</summary>
        public int MaxUsers { get; set; } = 25;
        /// <summary>How many devices/browsers one user may be signed in on at once; the oldest sign-in is ended when exceeded.</summary>
        public int MaxSessionsPerUser { get; set; } = 3;

        public string Slug { get; set; } = string.Empty;
        public string ContactEmail { get; set; } = string.Empty;
        public string ContactPhone { get; set; } = string.Empty;
        public string City { get; set; } = string.Empty;
        public string NtnNumber { get; set; } = string.Empty;
        public string Notes { get; set; } = string.Empty;
        public string PlanTier { get; set; } = "Growth";
        public decimal MonthlyFeePkr { get; set; } = 25000m;
        public string BillingCycle { get; set; } = "Monthly";
        [MaxLength(8)] public string CountryCode { get; set; } = "PK";
        [MaxLength(8)] public string BillingCurrency { get; set; } = "PKR";
        public bool AutoSuspendOnOverdue { get; set; } = true;
        public int AiMonthlyQuota { get; set; } = 500;
        public string EnabledModulesJson { get; set; } = "[\"crm\",\"quotations\",\"work_orders\",\"finance_arf\",\"inventory_store\",\"procurement\",\"hr_payroll\",\"project_docs\",\"compliance\",\"ai_copilot\"]";
        public DateTime? SuspendedAt { get; set; }
        public string? SuspensionReason { get; set; }
        public DateTime? DeletedAt { get; set; }
    }
}
