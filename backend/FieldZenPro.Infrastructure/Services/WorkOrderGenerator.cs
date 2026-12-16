using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class WorkOrderGenerator : IWorkOrderGenerator
    {
        
            private readonly ApplicationDbContext _context;
            private readonly ITenantScope _tenantScope;
            private readonly IDocumentNumberService _docNumbers;
            private readonly ITenantBrandingService _branding;

            public WorkOrderGenerator(
                ApplicationDbContext context,
                ITenantScope tenantScope,
                IDocumentNumberService docNumbers,
                ITenantBrandingService branding)
            {
                _context = context;
                _tenantScope = tenantScope;
                _docNumbers = docNumbers;
                _branding = branding;
            }

            public async Task GenerateMonthlyJobs()
            {
                // Each company is processed on its own, so one company's contracts can never leak into another's jobs.
                var tenantIds = await _context.Tenants.AsNoTracking().Where(t => t.IsActive).Select(t => t.Id).ToListAsync();
                foreach (var tenantId in tenantIds)
                {
                    using (_tenantScope.Begin(tenantId))
                    {
                        await GenerateMonthlyJobsForCurrentTenant();
                    }
                    _context.ChangeTracker.Clear();
                }
            }

            private async Task GenerateMonthlyJobsForCurrentTenant()
            {
                var activeContracts = await _context.Contracts
                    .Where(c => c.StartDate <= DateTime.UtcNow && c.EndDate >= DateTime.UtcNow)
                    .ToListAsync();

                foreach (var contract in activeContracts)
                {
                  
                    var lastJob = await _context.WorkOrders
                        .Where(w => w.ContractId == contract.Id)
                        .OrderByDescending(w => w.ScheduledDate)
                        .FirstOrDefaultAsync();

                    DateTime nextDueDate;

                    if (lastJob == null)
                    {
               
                        nextDueDate = contract.StartDate;
                    }
                    else
                    {
                        
                        nextDueDate = lastJob.ScheduledDate.AddMonths(contract.VisitFrequencyMonths);
                    }

                    if (nextDueDate <= DateTime.UtcNow)
                    {
                        await CreateJobForContract(contract, nextDueDate);
                    }
                }
            }

            private async Task CreateJobForContract(Contract contract, DateTime date)
            {
                var today = DateTime.UtcNow;
                var rawWoPrefix = (await _branding.GetForTenantAsync(contract.TenantId)).WorkOrderPrefix;
                var woPrefix = string.IsNullOrWhiteSpace(rawWoPrefix) ? "JOB" : rawWoPrefix.Trim().TrimEnd('-');
                var prefix = $"{woPrefix}-{today:yyMM}";
                var prefixWithDash = prefix + "-";
                
                // Atomic per-company, per-month counter; the first time it continues after the newest existing job number.
                var sequence = await _docNumbers.NextAsync(contract.TenantId, "WORK_ORDER", $"{today:yyMM}", async () =>
                {
                    var lastJob = await _context.WorkOrders
                        .Where(w => w.TenantId == contract.TenantId && w.JobNumber.StartsWith(prefixWithDash))
                        .OrderByDescending(w => w.JobNumber)
                        .FirstOrDefaultAsync();
                    if (lastJob != null && lastJob.JobNumber.Length > prefixWithDash.Length &&
                        int.TryParse(lastJob.JobNumber.Substring(prefixWithDash.Length), out int lastSeq))
                        return lastSeq;
                    return 0;
                });

                var jobNumber = $"{prefix}-{sequence:D4}";

                var newJob = new WorkOrder
                {
                    JobNumber = jobNumber,
                    ContractId = contract.Id,
                    TenantId = contract.TenantId,
                    ScheduledDate = date,
                    Status = WorkOrderStatus.Created,
                    Description = $"Auto-Generated Maintenance: {date:MMMM yyyy}",
                    TechnicianId = null 
                };

                _context.WorkOrders.Add(newJob);
                await _context.SaveChangesAsync();
            }
        }
    }

