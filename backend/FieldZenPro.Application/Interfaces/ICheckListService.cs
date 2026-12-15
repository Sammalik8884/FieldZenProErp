using FieldZenPro.Application.DTOs;
using FieldZenPro.Domain.Entities;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface ICheckListService
    {
        public Task<ChecklistQuestion> CreateQuestionAsync(ChecklistQuestionRequestDto request);
        public Task<List<ChecklistQuestionResponseDto>> GetTemplateByCategoryAsync(int categoryId);
    }
}
