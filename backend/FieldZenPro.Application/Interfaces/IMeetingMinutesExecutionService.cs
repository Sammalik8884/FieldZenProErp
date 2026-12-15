using System.Collections.Generic;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.CRM;

namespace FieldZenPro.Application.Interfaces
{
    public interface IMeetingMinutesExecutionService
    {
        Task<MeetingMinutesExecutionDto> GetMeetingByIdAsync(int id);
        Task<List<MeetingMinutesExecutionDto>> GetAllMeetingsAsync();
        Task<List<MeetingMinutesExecutionDto>> GetMeetingsBySiteIdAsync(int siteId);
        Task<MeetingMinutesExecutionDto> CreateMeetingAsync(CreateMeetingMinutesExecutionDto dto);
        Task<MeetingMinutesExecutionDto> UpdateMeetingAsync(int id, CreateMeetingMinutesExecutionDto dto);
        Task DeleteMeetingAsync(int id);
    }
}
