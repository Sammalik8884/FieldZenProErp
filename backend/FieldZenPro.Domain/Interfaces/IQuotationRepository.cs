using FieldZenPro.Domain.Quotations;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Application.Interfaces; 
using FieldZenPro.Domain.Entities.CRM;

namespace FieldZenPro.Domain.Interfaces
{
    public interface IQuotationRepository 
    {
        Task<Quotation?> GetQuoteWithItemsAsync(int id);
        Task<Quotation> AddQuoteWithItemsAsync(Quotation quotation);
        Task<Quotation> UpdateQuoteWithItemsAsync( int id,Quotation quotation);
        Task DeleteQuoteWithItemsAsync(int id);
        Task<IEnumerable<Quotation>> GetAllAsync();
    }
}
