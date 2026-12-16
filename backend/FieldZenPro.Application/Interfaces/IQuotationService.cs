using FieldZenPro.Application.DTOs.Quotations;
using FieldZenPro.Application.DTOs.sales;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface IQuotationService

    {
        Task<string> SubmitForApprovalAsync(int id);
        Task<string> ApproveAsync(int id, string userId);
        Task<string> RejectAsync(int id, string comment);
        Task UpdateQuotationAsync(int id, UpdateQuotationRequest request);
        Task<QuotationDto> CreateQuoteAsync(CreateQuotationDto dto);

        Task<QuotationDto?> GetQuoteByIdAsync(int id);

        Task<IEnumerable<QuotationDto>> GetAllQuotesAsync();
        Task<(List<QuotationDto> Items, int TotalCount)> GetPagedQuotesAsync(int page, int pageSize, string? search, string? status);

        Task<QuotationDto> UpdateQuoteAsync(int id, CreateQuotationDto dto);

        Task DeleteQuoteAsync(int id);
        Task<int> CreateQuoteFromFailureAsync(ConvertFailureToQuoteDto dto, string userId);
    }
}