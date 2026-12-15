using System.Collections.Generic;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.CRM;

namespace FieldZenPro.Application.Interfaces
{
    public interface IDailyProgressReportService
    {
        Task<DailyProgressReportDto> CreateAsync(CreateDailyProgressReportDto dto);
        Task<List<DailyProgressReportDto>> GetBySiteIdAsync(int siteId);
        Task<DailyProgressReportDto> GetByIdAsync(int id);
        Task DeleteAsync(int id);
    }
}