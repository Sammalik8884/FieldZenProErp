using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.DTOs.SalesInvoices;

namespace FieldZenPro.Application.Interfaces
{
    public interface ISalesInvoicePdfService
    {
        byte[] GeneratePdf(SalesInvoiceDto invoice, TenantSettingsDto? settings = null);
    }
}
