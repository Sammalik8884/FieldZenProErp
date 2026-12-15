using System.IO;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Asset;

namespace FieldZenPro.Application.Interfaces
{
    public interface IAssetImportService
    {
        Task<AssetImportResultDto> ImportFromExcelOrCsvAsync(Stream fileStream, string fileName, bool isDryRun);
    }
}
