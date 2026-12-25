using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using FieldZenPro.Application.DTOs.HR;
using FieldZenPro.Application.Interfaces.HR;
using FieldZenPro.Domain.Roles;
using System.Security.Claims;
using System.Threading.Tasks;

namespace FieldZenPro.Api.Controllers.HR
{
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.RegionalHead + "," + Roles.SiteSupervisor + "," + Roles.AccountsHead + ",Admin,Manager")]
    [Route("api/[controller]")]
    [ApiController]
    public class EmployeeInfoController : ControllerBase
    {
        private const string HrReadManageRoles = Roles.Admin + "," + Roles.Manager + "," + Roles.RegionalHead + "," + Roles.AccountsHead + ",Admin,Manager";
        private readonly IEmployeeInfoService _service;

        public EmployeeInfoController(IEmployeeInfoService service)
        {
            _service = service;
        }

        [HttpGet]
        [Authorize(Roles = HrReadManageRoles)]
        public async Task<IActionResult> GetAll([FromQuery] string? search)
        {
            var result = await _service.GetAllAsync(search);
            return Ok(result);
        }

        [HttpGet("{id}")]
        [Authorize(Roles = HrReadManageRoles)]
        public async Task<IActionResult> GetById(int id)
        {
            try
            {
                var result = await _service.GetByIdAsync(id);
                return Ok(result);
            }
            catch (System.Collections.Generic.KeyNotFoundException)
            {
                return NotFound();
            }
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] CreateEmployeeInfoDto dto)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;
            var result = await _service.CreateAsync(dto, userId);
            return CreatedAtAction(nameof(GetById), new { id = result.Id }, result);
        }

        [HttpPut("{id}")]
        [Authorize(Roles = HrReadManageRoles)]
        public async Task<IActionResult> Update(int id, [FromBody] CreateEmployeeInfoDto dto)
        {
            try
            {
                var result = await _service.UpdateAsync(id, dto);
                return Ok(result);
            }
            catch (System.Collections.Generic.KeyNotFoundException)
            {
                return NotFound();
            }
        }

        [HttpDelete("{id}")]
        [Authorize(Roles = HrReadManageRoles)]
        public async Task<IActionResult> Delete(int id)
        {
            var success = await _service.DeleteAsync(id);
            if (!success) return NotFound();
            return NoContent();
        }

        [HttpPost("{id}/attachments")]
        public async Task<IActionResult> UploadAttachments(
            int id,
            [FromForm] System.Collections.Generic.List<Microsoft.AspNetCore.Http.IFormFile> files,
            [FromServices] FieldZenPro.Application.Interfaces.IBlobService blobService)
        {
            if (files == null || files.Count == 0) return BadRequest("No files provided.");

            var urls = new System.Collections.Generic.List<string>();
            foreach (var file in files)
            {
                var url = await blobService.UploadAsync(file, file.FileName);
                urls.Add(url);
            }

            var result = await _service.AddAttachmentsAsync(id, urls);
            return Ok(result);
        }
    }
}
