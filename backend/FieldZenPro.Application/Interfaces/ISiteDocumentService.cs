using Microsoft.AspNetCore.Http;
using FieldZenPro.Application.DTOs.CRM;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface ISiteDocumentService
    {
        Task<IEnumerable<SiteDocumentDto>> GetDocumentsBySiteIdAsync(int siteId);
        Task<IEnumerable<SiteDocumentDto>> GetAllDocumentsAsync();
        Task<IEnumerable<SiteDocumentDto>> UploadDocumentsAsync(int siteId, string documentType, int? customerId, int? secondaryCustomerId, List<IFormFile> files);
        Task DeleteDocumentAsync(int documentId);
    }
}
