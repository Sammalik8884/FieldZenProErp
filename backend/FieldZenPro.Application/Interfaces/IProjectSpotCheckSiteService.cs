using System.Collections.Generic;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.CRM;

namespace FieldZenPro.Application.Interfaces
{
    public interface IProjectSpotCheckSiteService
    {
        Task<ProjectSpotCheckSiteDto> CreateAsync(CreateProjectSpotCheckSiteDto dto, string userId);
        Task<ProjectSpotCheckSiteDto> UpdateAsync(int id, CreateProjectSpotCheckSiteDto dto, string userId);
        Task<ProjectSpotCheckSiteDto> GetByIdAsync(int id);
        Task<IEnumerable<ProjectSpotCheckSiteDto>> GetAllAsync();
        Task DeleteAsync(int id);
    }
}
