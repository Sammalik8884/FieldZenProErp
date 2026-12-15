using System.Collections.Generic;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.CRM;

namespace FieldZenPro.Application.Interfaces
{
    public interface IIncidentRecordService
    {
        Task<IncidentRecordDto> CreateAsync(CreateIncidentRecordDto dto, string userId);
        Task<IncidentRecordDto> UpdateAsync(int id, CreateIncidentRecordDto dto, string userId);
        Task<IncidentRecordDto> GetByIdAsync(int id);
        Task<IEnumerable<IncidentRecordDto>> GetAllAsync();
        Task DeleteAsync(int id);
    }
}
