using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.CRM;

namespace FieldZenPro.Application.Interfaces
{
    public interface IDailyProgressReportPdfService
    {
        Task<byte[]> GeneratePdfAsync(DailyProgressReportDto report);
    }
}
