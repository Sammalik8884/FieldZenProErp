using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure.Internal;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.common;
using FieldZenPro.Domain.Entities.Complaiance;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.HR;
using FieldZenPro.Domain.Entities.Job;
using FieldZenPro.Domain.Entities.AI;
using FieldZenPro.Domain.Entities.Platform;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Domain.Inventory;
using FieldZenPro.Domain.Quotations;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection.Emit;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Persistence
{
    public class ApplicationDbContext : IdentityDbContext<AppUser>
    {
        private readonly ICurrentUserService _currentUserService;
        private DummyCurrentUserService dummyUserService;

        public ApplicationDbContext(ICurrentUserService currentUserService, DbContextOptions<ApplicationDbContext> options)
            : base(options)
        {
            _currentUserService = currentUserService;
        }

        public ApplicationDbContext(DbContextOptions options, DummyCurrentUserService dummyUserService) : base(options)
        {
            this.dummyUserService = dummyUserService;
        }

        public DbSet<Tenant> Tenants { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.System.SystemRegion> SystemRegions { get; set; }
        public DbSet<Product> Products { get; set; }

        public DbSet<Notification> Notifications { get; set; }
        public DbSet<SalesMeetingReminder> SalesMeetingReminders { get; set; }
        public DbSet<Category> Categories { get; set; }
        public DbSet<Customer> Customers { get; set; }
        public DbSet<Site> Sites { get; set; }
        public DbSet<Office> Offices { get; set; }
        public DbSet<SiteDocument> SiteDocuments { get; set; }
        public DbSet<ToolBoxTalk> ToolBoxTalks { get; set; }
        public DbSet<ToolBoxTalkAttendee> ToolBoxTalkAttendees { get; set; }
        public DbSet<TrainingDetail> TrainingDetails { get; set; }
        public DbSet<TrainingDetailParticipant> TrainingDetailParticipants { get; set; }
        public DbSet<Building> Buildings { get; set; }
        public DbSet<Floor> Floors { get; set; }
        public DbSet<Room> Rooms { get; set; }
        public DbSet<Contract> Contracts { get; set; }
        public DbSet<Asset> Assets { get; set; }
        public DbSet<WorkOrder> WorkOrders { get; set; }
        public DbSet<JobEvidence> JobEvidences { get; set; }
        public DbSet<InspectionQuestion> InspectionQuestions { get; set; }
        
        public DbSet<StoreTool> StoreTools { get; set; }
        public DbSet<StoreDailyLog> StoreDailyLogs { get; set; }
        public DbSet<StoreDailyLogItem> StoreDailyLogItems { get; set; }

        public DbSet<FieldZenPro.Domain.Entities.Procurement.ProcurementRequest> ProcurementRequests { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.Procurement.ProcurementRequestItem> ProcurementRequestItems { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.Procurement.ProcurementQuote> ProcurementQuotes { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.Procurement.ProcurementQuoteItem> ProcurementQuoteItems { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.Procurement.Vendor> ProcurementVendors { get; set; }
        public DbSet<FieldZenPro.Domain.Inventory.Vendor> Vendors { get; set; }

        public DbSet<SiteToolStock> SiteToolStocks { get; set; }
        public DbSet<ContractItem> ContractItems { get; set; }
        public DbSet<ChecklistQuestion> ChecklistQuestions { get; set; }
        public DbSet<WorkOrderChecklistResult> WorkOrderChecklistResults { get; set; }
        public DbSet<AuditLog> AuditLogs { get; set; }
        public DbSet<Quotation> Quotations { get; set; }
        public DbSet<QuotationItem> QuotationsItem { get; set; }
        public DbSet<SupplyQuotation> SupplyQuotations { get; set; }
        public DbSet<SupplyQuotationItem> SupplyQuotationItems { get; set; }
        public DbSet<SalesInvoice> SalesInvoices { get; set; }
        public DbSet<SalesInvoiceItem> SalesInvoiceItems { get; set; }
        public DbSet<QuotationSettings> QuotationSettings { get; set; }
        public DbSet<TermsAndConditionsTemplate> TermsAndConditionsTemplates { get; set; }
        public DbSet<DocumentSignature> DocumentSignatures { get; set; }
        public DbSet<SystemFailure> SystemFailures { get; set; }
        public DbSet<Warehouse> Warehouses { get; set; }
        public DbSet<InventoryStock> InventoryStocks { get; set; }
        public DbSet<Invoice> Invoices { get; set; }
         public DbSet<InvoiceItem> invoiceItems { get; set; }
        public DbSet<PurchaseOrder> PurchaseOrders { get; set; }
        public DbSet<PurchaseOrderItem> PurchaseOrderItems { get; set; }
        public DbSet<StockTransfer> stockTransfers { get; set; }
        public DbSet<StockTransferItem> stockTransferItems { get; set; }
        public DbSet<StockAdjustment> StockAdjustments { get; set; }
        public DbSet<PaymentTransaction> PaymentTransactions { get; set; }
        public DbSet<BankAccount> BankAccounts { get; set; }
        public DbSet<TimeLog> TimeLogs { get; set; }
        public DbSet<InvoiceItem> InvoiceItems { get; set; }
        public DbSet<EmployeePayrollProfile> EmployeeProfiles { get; set; }
        public DbSet<PayrollEntry> PayrollEntries { get; set; }
        public DbSet<Payslip> Payslips { get; set; }
        public DbSet<SyncLog> SyncLogs { get; set; }
        public DbSet<SyncConflict> SyncConflicts { get; set; }

        public DbSet<SalesLead> SalesLeads { get; set; }
        public DbSet<SiteVisit> SiteVisits { get; set; }
        public DbSet<VisitPhoto> VisitPhotos { get; set; }

        public DbSet<AmountRequestForm> AmountRequestForms { get; set; }
        public DbSet<ArfExceptionRequest> ArfExceptionRequests { get; set; }
        public DbSet<AmountRequestPayment> AmountRequestPayments { get; set; }
        public DbSet<ArfReturn> ArfReturns { get; set; }
        public DbSet<Cheque> Cheques { get; set; }

        public DbSet<Expense> Expenses { get; set; }
        public DbSet<ExpenseItem> ExpenseItems { get; set; }
        
        public DbSet<MaterialReceivingForm> MaterialReceivingForms { get; set; }
        public DbSet<MaterialReceivingItem> MaterialReceivingItems { get; set; }
        
        
        public DbSet<DailyProgressReport> DailyProgressReports { get; set; }
        public DbSet<DprActivity> DprActivities { get; set; }
        public DbSet<DprEmployee> DprEmployees { get; set; }
        public DbSet<DprMaterial> DprMaterials { get; set; }
        public DbSet<DprAttachment> DprAttachments { get; set; }
        public DbSet<MomMeeting> MomMeetings { get; set; }
        public DbSet<MomAttendee> MomAttendees { get; set; }
        public DbSet<MomAttachment> MomAttachments { get; set; }

        public DbSet<MeetingMinutesExecution> MeetingMinutesExecutions { get; set; }
        public DbSet<MeetingMinutesExecutionAttendee> MeetingMinutesExecutionAttendees { get; set; }
        public DbSet<MeetingMinutesExecutionAttachment> MeetingMinutesExecutionAttachments { get; set; }

        public DbSet<ItemProcurement> ItemProcurements { get; set; }
        public DbSet<ItemProcurementItem> ItemProcurementItems { get; set; }

        public DbSet<ProjectTechnicalHandover> ProjectTechnicalHandovers { get; set; }
        public DbSet<ProjectTechnicalHandoverAttachment> ProjectTechnicalHandoverAttachments { get; set; }

        public DbSet<ProjectSpotCheckSite> ProjectSpotCheckSites { get; set; }
        public DbSet<ProjectSpotCheckSiteItem> ProjectSpotCheckSiteItems { get; set; }

        public DbSet<IncidentRecord> IncidentRecords { get; set; }
        public DbSet<IncidentRecordItem> IncidentRecordItems { get; set; }

        public DbSet<ApplicationForm> ApplicationForms { get; set; }
        public DbSet<ApplicationFormAttachment> ApplicationFormAttachments { get; set; }

        public DbSet<VehicleTravelForm> VehicleTravelForms { get; set; }
        public DbSet<VehicleTravelFormAttachment> VehicleTravelFormAttachments { get; set; }

        public DbSet<FieldZenPro.Domain.Entities.HR.EmployeeInfo> EmployeeInfos { get; set; }


        // ─── SaaS Subscription ─────────────────────────────────────────
        public DbSet<SubscriptionPlan> SubscriptionPlans { get; set; }
        public DbSet<TenantSubscription> TenantSubscriptions { get; set; }

        // ─── Auth sessions (refresh tokens) ────────────────────────────
        public DbSet<UserSession> UserSessions { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.System.DocumentSequence> DocumentSequences { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.System.TenantSettings> TenantSettings { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.System.TenantRolePermission> TenantRolePermissions { get; set; }
        public DbSet<FieldZenPro.Domain.Entities.System.UserPermission> UserPermissions { get; set; }

        // ─── Global Platform Control Center ────────────────────────────
        public DbSet<PlatformAdminSecurity> PlatformAdminSecurities { get; set; }
        public DbSet<PlatformAuditLog> PlatformAuditLogs { get; set; }
        public DbSet<PlatformInvoice> PlatformInvoices { get; set; }
        public DbSet<PlatformAnnouncement> PlatformAnnouncements { get; set; }

        // ─── Zen AI Copilot ────────────────────────────────────────────
        public DbSet<AiConversation> AiConversations { get; set; }
        public DbSet<AiMessage> AiMessages { get; set; }
        public DbSet<AiActionProposal> AiActionProposals { get; set; }
        public DbSet<TenantAiUsage> TenantAiUsages { get; set; }

        // ─── Enterprise HRM finance integration ───────────────────────
        public DbSet<HrmTenantConnection> HrmTenantConnections { get; set; }
        public DbSet<HrmFinancialVoucher> HrmFinancialVouchers { get; set; }
        public DbSet<HrmFinancialVoucherLine> HrmFinancialVoucherLines { get; set; }
        protected override void OnModelCreating(ModelBuilder builder)
        {

            base.OnModelCreating(builder);

            builder.Entity<HrmTenantConnection>(e =>
            {
                e.Property(x => x.ProductKey).HasMaxLength(50);
                e.Property(x => x.HrmApiBaseUrl).HasMaxLength(300);
                e.Property(x => x.HrmFrontendUrl).HasMaxLength(300);
                e.Property(x => x.HrmCompanyName).HasMaxLength(200);
                e.Property(x => x.SharedSecret).HasMaxLength(128);
                e.Property(x => x.LastSyncSummary).HasMaxLength(500);
                e.HasIndex(x => x.TenantId).IsUnique().HasFilter("[IsDeleted] = 0");
            });

            builder.Entity<HrmFinancialVoucher>(e =>
            {
                e.Property(x => x.VoucherNumber).HasMaxLength(40);
                e.Property(x => x.IdempotencyKey).HasMaxLength(160);
                e.Property(x => x.EventType).HasMaxLength(40);
                e.Property(x => x.HrmReferenceCode).HasMaxLength(60);
                e.Property(x => x.Currency).HasMaxLength(8);
                e.Property(x => x.SummaryDescription).HasMaxLength(500);
                e.Property(x => x.PaymentStatus).HasMaxLength(40);
                e.Property(x => x.PaymentReference).HasMaxLength(300);
                e.Property(x => x.LinkedArfNumber).HasMaxLength(40);
                e.Property(x => x.GrossAmount).HasPrecision(18, 2);
                e.Property(x => x.NetPayableAmount).HasPrecision(18, 2);
                e.Property(x => x.StatutoryLiabilitiesAmount).HasPrecision(18, 2);
                e.Property(x => x.RecoveriesAmount).HasPrecision(18, 2);
                e.Property(x => x.TotalDebit).HasPrecision(18, 2);
                e.Property(x => x.TotalCredit).HasPrecision(18, 2);
                e.Property(x => x.DisbursedAmount).HasPrecision(18, 2);
                e.HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
                e.HasIndex(x => x.LinkedAmountRequestFormId);
                e.HasOne(x => x.LinkedAmountRequestForm).WithMany().HasForeignKey(x => x.LinkedAmountRequestFormId).OnDelete(DeleteBehavior.NoAction);
                e.HasOne(x => x.LinkedExpense).WithMany().HasForeignKey(x => x.LinkedExpenseId).OnDelete(DeleteBehavior.NoAction);
                e.HasMany(x => x.Lines).WithOne(l => l.Voucher).HasForeignKey(l => l.VoucherId).OnDelete(DeleteBehavior.Cascade);
            });

            builder.Entity<HrmFinancialVoucherLine>(e =>
            {
                e.Property(x => x.AccountCode).HasMaxLength(20);
                e.Property(x => x.AccountName).HasMaxLength(120);
                e.Property(x => x.AccountCategory).HasMaxLength(20);
                e.Property(x => x.CostCenterOrDepartment).HasMaxLength(120);
                e.Property(x => x.EmployeeName).HasMaxLength(160);
                e.Property(x => x.Narration).HasMaxLength(300);
                e.Property(x => x.Debit).HasPrecision(18, 2);
                e.Property(x => x.Credit).HasPrecision(18, 2);
            });

            builder.Entity<FieldZenPro.Domain.Entities.System.DocumentSequence>(e =>
            {
                e.HasKey(s => new { s.TenantId, s.DocType, s.Period });
                e.Property(s => s.DocType).HasMaxLength(32);
                e.Property(s => s.Period).HasMaxLength(16);
            });

            builder.Entity<FieldZenPro.Domain.Entities.System.TenantSettings>(e =>
            {
                e.HasIndex(s => s.TenantId).IsUnique();
                e.Property(s => s.DefaultGstPercent).HasPrecision(18, 2);
                e.Property(s => s.DefaultProvincialTaxPercent).HasPrecision(18, 2);
                e.Property(s => s.DefaultIncomeTaxPercent).HasPrecision(18, 2);
                e.Property(s => s.CountryCode).HasMaxLength(8).HasDefaultValue("PK");
            });

            builder.Entity<FieldZenPro.Domain.Entities.System.TenantRolePermission>(e =>
            {
                e.Property(p => p.RoleName).HasMaxLength(64);
                e.Property(p => p.Capability).HasMaxLength(64);
                e.HasIndex(p => new { p.TenantId, p.RoleName, p.Capability }).IsUnique();
            });

            builder.Entity<FieldZenPro.Domain.Entities.System.UserPermission>(e =>
            {
                e.Property(p => p.UserId).HasMaxLength(450);
                e.Property(p => p.Capability).HasMaxLength(64);
                e.HasIndex(p => new { p.TenantId, p.UserId, p.Capability }).IsUnique();
            });

            builder.Entity<UserSession>(e =>
            {
                e.HasKey(s => s.Id);
                e.Property(s => s.UserId).HasMaxLength(450).IsRequired();
                e.Property(s => s.RefreshTokenHash).HasMaxLength(128).IsRequired();
                e.Property(s => s.PreviousTokenHash).HasMaxLength(128);
                e.Property(s => s.RevokeReason).HasMaxLength(100);
                e.Property(s => s.Ip).HasMaxLength(64);
                e.Property(s => s.UserAgent).HasMaxLength(256);
                e.HasIndex(s => s.RefreshTokenHash);
                e.HasIndex(s => s.PreviousTokenHash);
                e.HasIndex(s => new { s.UserId, s.RevokedAt });
            });

            builder.Entity<FieldZenPro.Domain.Entities.Procurement.ProcurementRequestItem>()
                .Property(p => p.Quantity)
                .HasPrecision(18, 4);
                
            builder.Entity<FieldZenPro.Domain.Entities.Procurement.ProcurementQuote>()
                .Property(p => p.TotalAmount)
                .HasPrecision(18, 2);

            builder.Entity<FieldZenPro.Domain.Entities.Procurement.ProcurementQuoteItem>()
                .Property(p => p.UnitRate)
                .HasPrecision(18, 2);
                
            builder.Entity<FieldZenPro.Domain.Entities.Procurement.ProcurementQuoteItem>()
                .Property(p => p.LineTotal)
                .HasPrecision(18, 2);

            builder.Entity<FieldZenPro.Domain.Entities.Procurement.ProcurementQuoteItem>()
                .HasOne(qi => qi.RequestItem)
                .WithMany()
                .HasForeignKey(qi => qi.ProcurementRequestItemId)
                .OnDelete(DeleteBehavior.Restrict);

            builder.Entity<Tenant>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Id)
                      .UseIdentityColumn()
                      .ValueGeneratedOnAdd();
                entity.Property(e => e.MonthlyFeePkr).HasPrecision(18, 2);
                entity.Property(e => e.Slug).HasMaxLength(120);
                entity.Property(e => e.PlanTier).HasMaxLength(40);
                entity.Property(e => e.BillingCycle).HasMaxLength(24);
                entity.Property(e => e.ContactEmail).HasMaxLength(256);
                entity.Property(e => e.ContactPhone).HasMaxLength(64);
                entity.Property(e => e.City).HasMaxLength(120);
                entity.Property(e => e.NtnNumber).HasMaxLength(64);
                entity.Property(e => e.CountryCode).HasMaxLength(8).HasDefaultValue("PK");
                entity.Property(e => e.BillingCurrency).HasMaxLength(8).HasDefaultValue("PKR");
            });

            builder.Entity<PlatformAdminSecurity>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.Email).HasMaxLength(256).IsRequired();
                e.HasIndex(x => x.Email).IsUnique();
            });

            builder.Entity<PlatformAuditLog>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.ActorEmail).HasMaxLength(256).IsRequired();
                e.Property(x => x.Action).HasMaxLength(100).IsRequired();
                e.Property(x => x.TargetCompanyName).HasMaxLength(200);
                e.Property(x => x.IpAddress).HasMaxLength(64);
                e.HasIndex(x => x.CreatedAt);
                e.HasIndex(x => x.TargetTenantId);
            });

            builder.Entity<PlatformInvoice>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.InvoiceNumber).HasMaxLength(40).IsRequired();
                e.HasIndex(x => x.InvoiceNumber).IsUnique();
                e.Property(x => x.PeriodLabel).HasMaxLength(64).IsRequired();
                e.Property(x => x.AmountPkr).HasColumnType("decimal(18,2)");
                e.Property(x => x.Currency).HasMaxLength(8).HasDefaultValue("PKR");
                e.Property(x => x.Status).HasMaxLength(24).IsRequired();
                e.Property(x => x.PaymentMethod).HasMaxLength(40);
                e.Property(x => x.PaymentReference).HasMaxLength(120);
                e.HasIndex(x => x.TenantId);
                e.HasIndex(x => new { x.Status, x.DueDate });
            });

            builder.Entity<PlatformAnnouncement>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.Title).HasMaxLength(200).IsRequired();
                e.Property(x => x.Severity).HasMaxLength(24).IsRequired();
                e.HasIndex(x => new { x.IsActive, x.ExpiresAt });
            });

            builder.Entity<AiConversation>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.UserId).HasMaxLength(128).IsRequired();
                e.Property(x => x.Title).HasMaxLength(200).IsRequired();
                e.HasIndex(x => new { x.TenantId, x.UserId, x.UpdatedAt });
                e.HasMany(x => x.Messages)
                 .WithOne(m => m.Conversation)
                 .HasForeignKey(m => m.ConversationId)
                 .OnDelete(DeleteBehavior.Cascade);
            });

            builder.Entity<AiMessage>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.Role).HasMaxLength(24).IsRequired();
                e.HasIndex(x => new { x.ConversationId, x.CreatedAt });
            });

            builder.Entity<AiActionProposal>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.UserId).HasMaxLength(128).IsRequired();
                e.Property(x => x.ActionType).HasMaxLength(64).IsRequired();
                e.Property(x => x.Summary).HasMaxLength(500).IsRequired();
                e.Property(x => x.Status).HasMaxLength(24).IsRequired();
                e.HasIndex(x => new { x.TenantId, x.UserId, x.Status });
            });

            builder.Entity<TenantAiUsage>(e =>
            {
                e.HasKey(x => x.Id);
                e.Property(x => x.YearMonth).HasMaxLength(7).IsRequired();
                e.HasIndex(x => new { x.TenantId, x.YearMonth }).IsUnique();
            });
            builder.Entity<Product>()
         .Property(p => p.Price)
         .HasColumnType("decimal(18,2)");
            builder.Entity<FieldZenPro.Domain.Entities.CRM.ContractItem>()
        .HasOne(ci => ci.Asset)
        .WithMany()
        .HasForeignKey(ci => ci.AssetId)
        .OnDelete(DeleteBehavior.Restrict);
            builder.Entity<FieldZenPro.Domain.Entities.WorkOrder>()
       .HasOne(w => w.Asset)
       .WithMany()
       .HasForeignKey(w => w.AssetId)
       .OnDelete(DeleteBehavior.Restrict);

            builder.Entity<FieldZenPro.Domain.Entities.WorkOrder>()
       .HasOne(w => w.Technician)
       .WithMany()
       .HasForeignKey(w => w.TechnicianId)
       .OnDelete(DeleteBehavior.Restrict);
       
            builder.Entity<FieldZenPro.Domain.Entities.WorkOrder>()
       .HasIndex(w => new { w.TenantId, w.TechnicianId });
            builder.Entity<FieldZenPro.Domain.Entities.CRM.ContractItem>()
        .Property(c => c.UnitPrice)
        .HasColumnType("decimal(18,2)");
            builder.Entity<FieldZenPro.Domain.Entities.CRM.Contract>()
        .Property(c => c.ContractValue)
        .HasColumnType("decimal(18,2)");
            builder.Entity<QuotationItem>()
    .Property(q => q.UnitPrice)
    .HasColumnType("decimal(18,2)");
            builder.Entity<StockTransfer>()
        .HasOne(t => t.FromWarehouse)
        .WithMany()
        .HasForeignKey(t => t.FromWarehouseId)
        .OnDelete(DeleteBehavior.Restrict);
            builder.Entity<Product>()
    .HasOne(p => p.Category)
    .WithMany(c => c.Products)
    .HasForeignKey(p => p.CategoryId)
    .OnDelete(DeleteBehavior.Restrict);

            builder.Entity<StockTransfer>()
                .HasOne(t => t.ToWarehouse)
                .WithMany()
                .HasForeignKey(t => t.ToWarehouseId)
                .OnDelete(DeleteBehavior.Restrict); 
            
            builder.Entity<SalesLead>()
                .HasOne(sl => sl.Site)
                .WithMany()
                .HasForeignKey(sl => sl.SiteId)
                .OnDelete(DeleteBehavior.Restrict);

            builder.Entity<SalesLead>()
                .HasOne(sl => sl.Customer)
                .WithMany()
                .HasForeignKey(sl => sl.CustomerId)
                .OnDelete(DeleteBehavior.Restrict); 
            builder.Entity<Quotation>()
                .HasIndex(q => new { q.TenantId, q.QuoteNumber })
                .IsUnique();

            // SiteToolStock: per-site inventory
            builder.Entity<SiteToolStock>()
                .HasOne(s => s.Site)
                .WithMany()
                .HasForeignKey(s => s.SiteId)
                .OnDelete(DeleteBehavior.Restrict);
            builder.Entity<SiteToolStock>()
                .HasOne(s => s.StoreTool)
                .WithMany()
                .HasForeignKey(s => s.StoreToolId)
                .OnDelete(DeleteBehavior.Restrict);
            builder.Entity<SiteToolStock>()
                .HasIndex(s => new { s.SiteId, s.StoreToolId })
                .IsUnique();
            builder.Entity<SiteToolStock>().HasIndex(s => s.TenantId);


            builder.Entity<AmountRequestPayment>()
                .HasOne(p => p.AmountRequestForm)
                .WithMany(a => a.Payments)
                .HasForeignKey(p => p.AmountRequestFormId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.Entity<AmountRequestPayment>()
                .HasOne(p => p.Cheque)
                .WithMany(c => c.Payments)
                .HasForeignKey(p => p.ChequeId)
                .OnDelete(DeleteBehavior.SetNull);


            builder.Entity<ApplicationFormAttachment>()
                .HasOne(a => a.ApplicationForm)
                .WithMany(f => f.Attachments)
                .HasForeignKey(a => a.ApplicationFormId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.Entity<VehicleTravelFormAttachment>()
                .HasOne(a => a.VehicleTravelForm)
                .WithMany(f => f.Attachments)
                .HasForeignKey(a => a.VehicleTravelFormId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.Entity<MaterialReceivingForm>()
                .HasOne(m => m.CreatedByUser)
                .WithMany()
                .HasForeignKey(m => m.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
                
            
            
            builder.Entity<DailyProgressReport>()
                .HasOne(m => m.CreatedByUser)
                .WithMany()
                .HasForeignKey(m => m.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);


            
            builder.Entity<MomMeeting>()
                .HasOne(m => m.CreatedByUser)
                .WithMany()
                .HasForeignKey(m => m.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);

            
            builder.Entity<MeetingMinutesExecution>()
                .HasOne(m => m.CreatedByUser)
                .WithMany()
                .HasForeignKey(m => m.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);


            builder.Entity<ItemProcurement>()
                .HasOne(ip => ip.CreatedByUser)
                .WithMany()
                .HasForeignKey(ip => ip.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
            
            // ─── Subscription Plan & Tenant Subscription ─────────────────────────────
            // No tenant query filter on SubscriptionPlan (it's global/shared data).
            builder.Entity<SubscriptionPlan>()
                .Property(p => p.MonthlyPrice)
                .HasColumnType("decimal(18,2)");

            builder.Entity<SubscriptionPlan>().HasData(
                new SubscriptionPlan { Id = 1, Name = "Basic", MonthlyPrice = 49.99m, MaxUsers = 5, StripePriceId = "price_1TCVwUGv46lRNfrQ3dYcAmXR", IsActive = true },
                new SubscriptionPlan { Id = 2, Name = "Pro", MonthlyPrice = 149.99m, MaxUsers = 25, StripePriceId = "price_1TCVwwGv46lRNfrQV7KVxwoZ", IsActive = true }
            );

            // TenantSubscription is NOT filtered by the current tenant so the webhook
            // controller (which runs as system/anonymous) can look up any tenant by
            // StripeSubscriptionId. Access control is enforced by the controller.
            builder.Entity<TrainingDetailParticipant>()
                .HasOne(p => p.TrainingDetail)
                .WithMany(t => t.Participants)
                .HasForeignKey(p => p.TrainingDetailId)
                .OnDelete(DeleteBehavior.Cascade);


            builder.Entity<ProjectSpotCheckSiteItem>()
                .HasOne(i => i.ProjectSpotCheckSite)
                .WithMany(p => p.Items)
                .HasForeignKey(i => i.ProjectSpotCheckSiteId)
                .OnDelete(DeleteBehavior.Cascade);



            builder.Entity<IncidentRecordItem>()
                .HasOne(i => i.IncidentRecord)
                .WithMany(p => p.Items)
                .HasForeignKey(i => i.IncidentRecordId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.Entity<TenantSubscription>()
                .HasOne(ts => ts.Tenant)
                .WithMany()
                .HasForeignKey(ts => ts.TenantId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.Entity<TenantSubscription>()
                .HasOne(ts => ts.Plan)
                .WithMany(p => p.Subscriptions)
                .HasForeignKey(ts => ts.SubscriptionPlanId)
                .OnDelete(DeleteBehavior.Restrict);

            builder.Entity<TenantSubscription>()
                .HasIndex(ts => ts.TenantId)
                .IsUnique(); // one active subscription per tenant

            builder.Entity<TenantSubscription>()
                .HasIndex(ts => ts.StripeSubscriptionId);

            // ─── Tenant isolation by convention ──────────────────────────────────────
            // EVERY company-owned entity (ITenantEntity) gets the tenant filter automatically (+ soft-delete when
            // ISoftDeletable). New entities can therefore never be forgotten. CurrentTenantId is read per query.
            foreach (var entityType in builder.Model.GetEntityTypes().Where(e => e.BaseType == null && !e.IsOwned()).ToList())
            {
                var clr = entityType.ClrType;
                if (!typeof(ITenantEntity).IsAssignableFrom(clr)) continue;
                var method = typeof(ApplicationDbContext).GetMethod(
                    typeof(ISoftDeletable).IsAssignableFrom(clr) ? nameof(ApplyTenantSoftDeleteFilter) : nameof(ApplyTenantFilter),
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)!;
                method.MakeGenericMethod(clr).Invoke(this, new object[] { builder });
            }
        }

        /// <summary>The company of the signed-in user (or of the background-job scope). Evaluated per query.</summary>
        private int? CurrentTenantId => _currentUserService?.TenantId;

        /// <summary>
        /// Makes the next SaveChanges fail with a concurrency error (HTTP 409) if the row was changed since the caller read it.
        /// <paramref name="base64RowVersion"/> is the value the client received earlier; null/empty = no check (legacy callers).
        /// </summary>
        public void ApplyExpectedRowVersion<T>(T entity, string? base64RowVersion) where T : class
        {
            if (string.IsNullOrWhiteSpace(base64RowVersion)) return;
            byte[] bytes;
            try { bytes = Convert.FromBase64String(base64RowVersion); }
            catch (FormatException) { return; }
            if (bytes.Length == 0) return;
            Entry(entity).Property("RowVersion").OriginalValue = bytes;
        }

        private void ApplyTenantFilter<TEntity>(ModelBuilder builder) where TEntity : class, ITenantEntity
            => builder.Entity<TEntity>().HasQueryFilter(e => e.TenantId == CurrentTenantId);

        private void ApplyTenantSoftDeleteFilter<TEntity>(ModelBuilder builder) where TEntity : class, ITenantEntity, ISoftDeletable
            => builder.Entity<TEntity>().HasQueryFilter(e => e.TenantId == CurrentTenantId && !e.IsDeleted);
        public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = new CancellationToken())
        {
            var currentTenant = CurrentTenantId;
            foreach (var entry in ChangeTracker.Entries<ITenantEntity>())
            {
                if (entry.State == EntityState.Added)
                {
                    if (currentTenant is int tid && tid > 0)
                    {
                        if (entry.Entity.TenantId == 0) entry.Entity.TenantId = tid;
                        else if (entry.Entity.TenantId != tid && entry.Entity is not Notification && entry.Entity is not AuditLog)
                            throw new UnauthorizedAccessException("Cross-tenant write blocked.");
                    }
                }
                else if (entry.State == EntityState.Modified || entry.State == EntityState.Deleted)
                {
                    var tenantProp = entry.Property(nameof(ITenantEntity.TenantId));
                    var originalTenant = tenantProp.OriginalValue is int o ? o : 0;
                    if (currentTenant is int tid2 && tid2 > 0 && originalTenant != 0 && originalTenant != tid2)
                        throw new UnauthorizedAccessException("Cross-tenant modification blocked.");
                    if (entry.State == EntityState.Modified) tenantProp.IsModified = false; // a row never changes company
                }
            }
            // Detached updates that carry no concurrency token keep the old "last write wins" behaviour (no false conflicts).
            foreach (var entry in ChangeTracker.Entries<FieldZenPro.Domain.Common.BaseEntity>().Where(e => e.State == EntityState.Modified).ToList())
            {
                var rv = entry.Property(nameof(FieldZenPro.Domain.Common.BaseEntity.RowVersion));
                if (rv.OriginalValue is byte[] orig && orig.Length > 0) continue;
                var dbValues = await entry.GetDatabaseValuesAsync(cancellationToken);
                if (dbValues != null) rv.OriginalValue = dbValues[nameof(FieldZenPro.Domain.Common.BaseEntity.RowVersion)];
            }
            foreach (var entry in ChangeTracker.Entries<ISyncableEntity>())
            {
                switch (entry.State)
                {
                    case EntityState.Added:
                        entry.Entity.UpdatedAt = DateTime.UtcNow;
                        entry.Entity.IsDeleted = false;
                        break;
                    case EntityState.Modified:
                        entry.Entity.UpdatedAt = DateTime.UtcNow;
                        break;
                    case EntityState.Deleted:
                        entry.State = EntityState.Modified;
                        entry.Entity.IsDeleted = true;
                        entry.Entity.UpdatedAt = DateTime.UtcNow;
                        break;
                }
            }

            var auditEntries = new List<AuditEntry>();
            var userId = _currentUserService?.UserId ?? "System";
            var tenantId = CurrentTenantId ?? 0;

            foreach (var entry in ChangeTracker.Entries())
            {
                // UserSession / PlatformAdminSecurity hold secrets/hashes - never write them or platform audit entries to tenant AuditLogs.
                if (entry.Entity is AuditLog || entry.Entity is UserSession || entry.Entity is FieldZenPro.Domain.Entities.System.DocumentSequence || entry.Entity is PlatformAdminSecurity || entry.Entity is PlatformAuditLog || entry.Entity is AiMessage || entry.Entity is TenantAiUsage || entry.State == EntityState.Detached || entry.State == EntityState.Unchanged)
                    continue;

                var isSoftDelete = entry.State == EntityState.Modified
                    && entry.Properties.Any(p => p.Metadata.Name == "IsDeleted" && p.IsModified && p.CurrentValue is bool b && b);

                var normalizedAction = isSoftDelete
                    ? "Deleted"
                    : entry.State switch
                    {
                        EntityState.Added => "Created",
                        EntityState.Modified => "Updated",
                        EntityState.Deleted => "Deleted",
                        _ => entry.State.ToString()
                    };

                var auditEntry = new AuditEntry(entry)
                {
                    EntityName = entry.Entity.GetType().Name,
                    UserId = userId,
                    Action = normalizedAction,
                    TenantId = tenantId
                };

                foreach (var property in entry.Properties)
                {
                    if (property.IsTemporary)
                    {
                        auditEntry.TemporaryProperties.Add(property);
                        continue;
                    }

                    string propertyName = property.Metadata.Name;
                    if (AuditEntry.IgnoredProperties.Contains(propertyName))
                        continue;

                    switch (entry.State)
                    {
                        case EntityState.Added:
                            auditEntry.NewValues[propertyName] = property.CurrentValue;
                            break;
                        case EntityState.Deleted:
                            auditEntry.OldValues[propertyName] = property.OriginalValue;
                            break;
                        case EntityState.Modified:
                            if (property.IsModified)
                            {
                                auditEntry.OldValues[propertyName] = property.OriginalValue;
                                auditEntry.NewValues[propertyName] = property.CurrentValue;
                            }
                            break;
                    }
                }

                // Skip empty noise modifications where only UpdatedAt/RowVersion changed
                if (entry.State == EntityState.Modified && !isSoftDelete && auditEntry.NewValues.Count == 0 && auditEntry.OldValues.Count == 0)
                    continue;

                auditEntries.Add(auditEntry);
            }

            var result = await base.SaveChangesAsync(cancellationToken);

            if (auditEntries.Any())
            {
                foreach (var auditEntry in auditEntries)
                {
                    foreach (var prop in auditEntry.TemporaryProperties)
                    {
                        if (!AuditEntry.IgnoredProperties.Contains(prop.Metadata.Name))
                        {
                            auditEntry.NewValues[prop.Metadata.Name] = prop.CurrentValue;
                        }
                    }

                    AuditLogs.Add(auditEntry.ToAuditLog());
                }

                await base.SaveChangesAsync(cancellationToken);
            }

            return result;
        }
    }

    public class AuditEntry
    {
        public static readonly HashSet<string> IgnoredProperties = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "PasswordHash",
            "SecurityStamp",
            "ConcurrencyStamp",
            "NormalizedEmail",
            "NormalizedUserName",
            "TwoFactorEnabled",
            "AccessFailedCount",
            "LockoutEnd",
            "LockoutEnabled",
            "TenantId",
            "RowVersion",
            "UpdatedAt",
            "CreatedAt",
            "LocalMobileId",
            "MobileUpdatedAt"
        };

        private static readonly string[] LabelKeys =
        {
            "QuoteNumber",
            "InvoiceNumber",
            "ProcurementNumber",
            "ChequeNumber",
            "ArfNumber",
            "LeadNumber",
            "EmployeeNumber",
            "EmployeeName",
            "FullName",
            "CompanyName",
            "CustomerName",
            "Name",
            "Title",
            "Subject"
        };

        public Microsoft.EntityFrameworkCore.ChangeTracking.EntityEntry Entry { get; }
        public string EntityName { get; set; } = string.Empty;
        public string Action { get; set; } = string.Empty;
        public string UserId { get; set; } = string.Empty;
        public int TenantId { get; set; }
        public Dictionary<string, object?> OldValues { get; } = new Dictionary<string, object?>();
        public Dictionary<string, object?> NewValues { get; } = new Dictionary<string, object?>();
        public List<Microsoft.EntityFrameworkCore.ChangeTracking.PropertyEntry> TemporaryProperties { get; } = new List<Microsoft.EntityFrameworkCore.ChangeTracking.PropertyEntry>();

        public bool HasTemporaryProperties => TemporaryProperties.Any();

        public AuditEntry(Microsoft.EntityFrameworkCore.ChangeTracking.EntityEntry entry)
        {
            Entry = entry;
        }

        private string ResolveRecordLabel(int entityId)
        {
            foreach (var key in LabelKeys)
            {
                var prop = Entry.Properties.FirstOrDefault(p => string.Equals(p.Metadata.Name, key, StringComparison.OrdinalIgnoreCase));
                var val = prop?.CurrentValue?.ToString() ?? prop?.OriginalValue?.ToString();
                if (!string.IsNullOrWhiteSpace(val))
                    return val.Trim();
            }
            return entityId > 0 ? $"#{entityId}" : string.Empty;
        }

        public static string FriendlyEntityName(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "Record";
            return raw switch
            {
                "ApplicationUser" => "User Account",
                "AmountRequestForm" => "Amount Request (ARF)",
                "SupplyQuotation" => "Supply Quotation",
                "SalesInvoice" => "Sales Invoice",
                "ProcurementRequest" => "Procurement Requisition",
                "WorkOrder" => "Work Order",
                "SalesLead" => "Sales Lead",
                "EmployeeInfo" => "Employee Record",
                _ => System.Text.RegularExpressions.Regex.Replace(raw, "([a-z])([A-Z])", "$1 $2")
            };
        }

        public AuditLog ToAuditLog()
        {
            var idProp = Entry.Properties.FirstOrDefault(p => p.Metadata.IsPrimaryKey());
            int entityId = (idProp?.CurrentValue is int intId) ? intId : 0;

            var friendlyEntity = FriendlyEntityName(EntityName);
            var label = ResolveRecordLabel(entityId);
            var targetText = string.IsNullOrWhiteSpace(label) ? friendlyEntity : $"{friendlyEntity} ({label})";

            string details;
            if (Action == "Updated" && NewValues.TryGetValue("Status", out var newStatus))
            {
                OldValues.TryGetValue("Status", out var oldStatus);
                details = oldStatus != null
                    ? $"Updated {targetText} — Status changed from {oldStatus} to {newStatus}"
                    : $"Updated {targetText} — Status set to {newStatus}";
            }
            else if (Action == "Updated" && NewValues.Count > 0)
            {
                var changedCols = NewValues.Keys
                    .Where(k => !string.Equals(k, "Id", StringComparison.OrdinalIgnoreCase))
                    .Take(4)
                    .ToList();
                details = changedCols.Count > 0
                    ? $"Updated {targetText} ({string.Join(", ", changedCols)})"
                    : $"Updated {targetText}";
            }
            else if (Action == "Deleted")
            {
                details = $"Deleted {targetText}";
            }
            else
            {
                details = $"{Action} {targetText}";
            }

            return new AuditLog
            {
                EntityName = EntityName,
                Action = Action,
                UserId = UserId,
                TenantId = TenantId,
                Timestamp = DateTime.UtcNow,
                EntityId = entityId,
                Details = details,
                OldValue = OldValues.Count == 0 ? null : System.Text.Json.JsonSerializer.Serialize(OldValues),
                NewValue = NewValues.Count == 0 ? null : System.Text.Json.JsonSerializer.Serialize(NewValues)
            };
        }
    }
}
