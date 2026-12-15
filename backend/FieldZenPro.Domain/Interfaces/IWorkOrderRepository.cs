using FieldZenPro.Domain.Entities;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Domain.Interfaces
{
    public interface IWorkOrderRepository
    {
        Task<WorkOrder> AddAsync(WorkOrder workOrder);
        Task<WorkOrder?> GetByIdAsync(int id);
        Task<List<WorkOrder>> GetAllAsync(FieldZenPro.Domain.Common.PaginationParams filter);
        Task UpdateAsync(WorkOrder workOrder);
        Task DeleteAsync(int id);

     
        Task<List<WorkOrder>> GetByTechnicianAsync(string technicianId);
        Task<List<WorkOrder>> GetByContractAsync(int contractId);

    }
}
