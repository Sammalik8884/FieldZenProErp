using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.DTOs.HR;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities.HR;
using FieldZenPro.Infrastructure.Persistence;

namespace FieldZenPro.Infrastructure.Services.HR
{
    public class VehicleTravelFormService : IVehicleTravelFormService
    {
        private readonly ApplicationDbContext _context;
        private readonly IBlobService _blobService;
        private readonly ITenantPermissionService _permissions;

        public VehicleTravelFormService(
            ApplicationDbContext context,
            IBlobService blobService,
            ITenantPermissionService permissions)
        {
            _context = context;
            _blobService = blobService;
            _permissions = permissions;
        }

        public async Task<VehicleTravelFormDto> CreateAsync(CreateVehicleTravelFormDto dto, string userId)
        {
            var entity = new VehicleTravelForm
            {
                EmployeeName = dto.EmployeeName,
                EmployeeId = dto.EmployeeId,
                Contact = dto.Contact,
                VehicleName = dto.VehicleName,
                RegistrationNumber = dto.RegistrationNumber,
                StartReading = dto.StartReading,
                EndReading = dto.EndReading,
                CurrentDate = dto.CurrentDate,
                CreatedByUserId = userId,
                Status = "PendingDirector"
            };

            if (dto.Attachments != null && dto.Attachments.Any())
            {
                foreach (var file in dto.Attachments)
                {
                    var fileUrl = await _blobService.UploadAsync(file, "vehicle-travel-forms/" + Guid.NewGuid() + "_" + file.FileName);
                    entity.Attachments.Add(new VehicleTravelFormAttachment
                    {
                        FileName = file.FileName,
                        FileUrl = fileUrl
                    });
                }
            }

            _context.VehicleTravelForms.Add(entity);
            await _context.SaveChangesAsync();

            var savedEntity = await _context.VehicleTravelForms
                .Include(v => v.CreatedByUser)
                .Include(v => v.Attachments)
                .FirstOrDefaultAsync(v => v.Id == entity.Id);

            return MapToDto(savedEntity!);
        }

        public async Task<List<VehicleTravelFormDto>> GetAllAsync(string userEmail, string userId)
        {
            var query = _context.VehicleTravelForms
                .Include(v => v.CreatedByUser)
                .Include(v => v.Attachments)
                .AsQueryable();

            bool canViewAll = await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess) ||
                              await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove);
            bool hasCeoOverride = await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            if (canViewAll)
            {
                // Accounts / Director / CEO with full view see all forms
            }
            else if (hasCeoOverride)
            {
                query = query.Where(v => v.Status == "PendingCEO" || v.Status == "PendingMunawar" || v.Status == "Approved");
            }
            else
            {
                query = query.Where(v => v.CreatedByUserId == userId);
            }

            var entities = await query.OrderByDescending(v => v.CurrentDate).ToListAsync();
            return entities.Select(MapToDto).ToList();
        }

        public async Task ApproveAsync(int id, string userEmail)
        {
            var entity = await _context.VehicleTravelForms.FindAsync(id);
            if (entity == null) return;

            bool isStage1Pending = string.IsNullOrEmpty(entity.Status) ||
                                   entity.Status == "Pending" ||
                                   entity.Status == "PendingDirector" ||
                                   entity.Status == "Pending Shahbaz";

            bool isStage2Pending = entity.Status == "PendingCEO" ||
                                   entity.Status == "PendingMunawar";

            if (isStage1Pending && await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove))
            {
                entity.Status = "PendingCEO";
                entity.ApprovedByShahbazAt = DateTime.UtcNow;
                entity.UpdatedAt = DateTime.UtcNow;
            }
            else if (isStage2Pending && await _permissions.HasCapabilityAsync(Capabilities.CeoOverride))
            {
                entity.Status = "Approved";
                entity.ApprovedByMunawarAt = DateTime.UtcNow;
                entity.UpdatedAt = DateTime.UtcNow;
            }

            await _context.SaveChangesAsync();
        }

        private VehicleTravelFormDto MapToDto(VehicleTravelForm entity)
        {
            return new VehicleTravelFormDto
            {
                Id = entity.Id,
                CreatedAt = entity.CreatedAt,
                EmployeeName = entity.EmployeeName,
                EmployeeId = entity.EmployeeId,
                Contact = entity.Contact,
                VehicleName = entity.VehicleName,
                RegistrationNumber = entity.RegistrationNumber,
                StartReading = entity.StartReading,
                EndReading = entity.EndReading,
                CurrentDate = entity.CurrentDate,
                CreatedByUserId = entity.CreatedByUserId,
                CreatedByUserName = entity.CreatedByUser?.FullName,
                Status = entity.Status,
                ApprovedByShahbazAt = entity.ApprovedByShahbazAt,
                ApprovedByMunawarAt = entity.ApprovedByMunawarAt,
                Attachments = entity.Attachments?.Select(a => new VehicleTravelFormAttachmentDto
                {
                    Id = a.Id,
                    FileName = a.FileName,
                    FileUrl = a.FileUrl
                }).ToList() ?? new List<VehicleTravelFormAttachmentDto>()
            };
        }
    }
}
