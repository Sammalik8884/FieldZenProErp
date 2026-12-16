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

        
    }
}
