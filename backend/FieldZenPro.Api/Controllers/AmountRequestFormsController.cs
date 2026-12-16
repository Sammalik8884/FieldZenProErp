using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Api.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/[controller]")]
    public class AmountRequestFormsController : ControllerBase
    {
        private readonly IAmountRequestFormService _service;
        private readonly ITenantPermissionService _permissions;

        public AmountRequestFormsController(IAmountRequestFormService service, ITenantPermissionService permissions)
        {
            _service = service;
            _permissions = permissions;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll(
            [FromQuery] int? page = null,
            [FromQuery] int? pageSize = null,
            [FromQuery] string? search = null,
            [FromQuery] string? status = null)
        {
            if (!page.HasValue)
            {
                var forms = await _service.GetAllAsync();
                return Ok(forms);
            }

            int p = System.Math.Max(1, page.Value);
            int ps = System.Math.Clamp(pageSize ?? 50, 1, 200);
            var (items, totalCount) = await _service.GetPagedAsync(p, ps, search, status);
            return Ok(new { items, totalCount, page = p, pageSize = ps });
        }

        [HttpGet("accounts/pending")]
        [Authorize]
        public async Task<ActionResult<List<AmountRequestFormDto>>> GetPendingForAccounts()
        {
            var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
            var allowedRoles = new[] { "CEO", "Admin", "Manager", "Project Director", "Accounts Head", "Accounts Assistant" };

            if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess))
                return Forbid();

            var forms = await _service.GetPendingForAccountsAsync();
            return Ok(forms);
        }

        [HttpGet("accounts/history")]
        [Authorize]
        public async Task<ActionResult<List<AmountRequestFormDto>>> GetHistoryForAccounts()
        {
            var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
            var allowedRoles = new[] { "CEO", "Admin", "Manager", "Project Director", "Accounts Head", "Accounts Assistant" };

            if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess))
                return Forbid();

            var forms = await _service.GetHistoryForAccountsAsync();
            return Ok(forms);
        }

        [HttpGet("accounts/partial")]
        [Authorize]
        public async Task<ActionResult<List<AmountRequestFormDto>>> GetPartialForAccounts()
        {
            var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
            var allowedRoles = new[] { "CEO", "Admin", "Manager", "Project Director", "Accounts Head", "Accounts Assistant" };

            if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess))
                return Forbid();

            var forms = await _service.GetPartialForAccountsAsync();
            return Ok(forms);
        }

        [HttpGet("{id}")]
        public async Task<ActionResult<AmountRequestFormDto>> GetById(int id)
        {
            try
            {
                var form = await _service.GetByIdAsync(id);
                return Ok(form);
            }
            catch (System.Exception ex)
            {
                return NotFound(ex.Message);
            }
        }

        [HttpPost]
        public async Task<ActionResult<AmountRequestFormDto>> Create([FromBody] CreateAmountRequestFormDto dto)
        {
            try
            {
                var result = await _service.CreateAsync(dto);
                return CreatedAtAction(nameof(GetById), new { id = result.Id }, result);
            }
            catch (Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("{id}/approve")]
        public async Task<ActionResult<AmountRequestFormDto>> Approve(int id, [FromBody] ApproveAmountRequestDto dto)
        {
            try
            {
                var result = await _service.ApproveAsync(id, dto);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("{id}/release")]
        [Authorize]
        public async Task<ActionResult<AmountRequestFormDto>> ReleaseAmount(int id, [FromForm] AccountsReleaseAmountDto dto, List<IFormFile> paymentSlips)
        {
            try
            {
                var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
                var allowedRoles = new[] { "CEO", "Admin", "Manager", "Project Director", "Accounts Head", "Accounts Assistant" };

                if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess))
                    return Forbid();

                var result = await _service.ReleaseAmountAsync(id, dto, paymentSlips);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpDelete("{id}/payments/{paymentId}")]
        public async Task<IActionResult> DeletePayment(int id, int paymentId)
        {
            try
            {
                await _service.DeletePaymentAsync(id, paymentId);
                return NoContent();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPut("{id}/payments/{paymentId}")]
        public async Task<ActionResult<AmountRequestFormDto>> UpdatePayment(int id, int paymentId, [FromBody] CreateAmountRequestPaymentDto dto)
        {
            try
            {
                var result = await _service.UpdatePaymentAsync(id, paymentId, dto);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("{id}/payments")]
        public async Task<ActionResult<AmountRequestFormDto>> AddPayment(int id, [FromBody] CreateAmountRequestPaymentDto dto)
        {
            try
            {
                var result = await _service.AddPaymentAsync(id, dto);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("{id}/attachments")]
        public async Task<ActionResult<AmountRequestFormDto>> UploadAttachment(int id, Microsoft.AspNetCore.Http.IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest("No file provided");

            try
            {
                var result = await _service.UploadAttachmentAsync(id, file);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpDelete("{id}")]
        public async Task<IActionResult> Delete(int id)
        {
            try
            {
                await _service.DeleteAsync(id);
                return NoContent();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("bulk-delete")]
        public async Task<IActionResult> BulkDelete([FromBody] List<int> ids)
        {
            try
            {
                await _service.BulkDeleteAsync(ids);
                return NoContent();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }
    }
}
