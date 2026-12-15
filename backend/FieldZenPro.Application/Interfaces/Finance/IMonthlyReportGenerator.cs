using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces.Finance
{
    public interface IMonthlyReportGenerator
    {
        Task GenerateAndSendMonthlyReportAsync();
    }
}
