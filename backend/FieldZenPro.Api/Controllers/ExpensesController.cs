using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Api.Controllers
{
    [Authorize]
    [Route("api/[controller]")]
    [ApiController]
    public class ExpensesController : ControllerBase
    {
        private readonly IExpenseService _expenseService;
        private readonly ITenantPermissionService _permissions;

        public ExpensesController(IExpenseService expenseService, ITenantPermissionService permissions)
        {
            _expenseService = expenseService;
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
                var expenses = await _expenseService.GetAllAsync();
                return Ok(expenses);
            }

            int p = System.Math.Max(1, page.Value);
            int ps = System.Math.Clamp(pageSize ?? 50, 1, 200);
            var (items, totalCount) = await _expenseService.GetPagedAsync(p, ps, search, status);
            return Ok(new { items, totalCount, page = p, pageSize = ps });
        }

        [HttpGet("{id}")]
        public async Task<IActionResult> GetById(int id)
        {
            var expense = await _expenseService.GetByIdAsync(id);
            return Ok(expense);
        }

        [HttpGet("site/{siteId}")]
        public async Task<IActionResult> GetBySiteId(int siteId)
        {
            var expenses = await _expenseService.GetBySiteIdAsync(siteId);
            return Ok(expenses);
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] CreateExpenseDto dto)
        {
            var expense = await _expenseService.CreateAsync(dto);
            return Ok(expense);
        }

        [HttpPut("{id}")]
        public async Task<IActionResult> Update(int id, [FromBody] CreateExpenseDto dto)
        {
            var expense = await _expenseService.UpdateAsync(id, dto);
            return Ok(expense);
        }

        [HttpDelete("{id}")]
        public async Task<IActionResult> Delete(int id, [FromQuery] bool deleteArf = false)
        {
            var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
            var allowedRoles = new[] { "CEO", "Admin" };

            if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.CeoOverride))
            {
                return Forbid();
            }

            await _expenseService.DeleteAsync(id, deleteArf);
            return Ok(new { message = "Expense deleted successfully" });
        }

        [HttpPost("{id}/review")]
        [Authorize]
        public async Task<IActionResult> Review(int id, [FromBody] ExpenseReviewDto dto)
        {
            var reviewerEmail = User.FindFirst(System.Security.Claims.ClaimTypes.Email)?.Value ?? "";
            var roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(r => r.Value).ToList();
            var allowedRoles = new[] { "CEO", "Admin", "Accounts Assistant", "Accounts Head" };

            if (!roles.Any(r => allowedRoles.Contains(r)) && !await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess))
            {
                return Forbid();
            }

            var expense = await _expenseService.ReviewExpenseAsync(id, dto, reviewerEmail);
            return Ok(expense);
        }

        [HttpPost("upload-attachment")]
        public async Task<IActionResult> UploadAttachment(Microsoft.AspNetCore.Http.IFormFile file, [FromServices] FieldZenPro.Application.Interfaces.IBlobService blobService)
        {
            if (file == null || file.Length == 0)
                return BadRequest("No file provided");
            
            var fileName = $"expense_{System.Guid.NewGuid()}_{file.FileName}";
            var url = await blobService.UploadAsync(file, fileName);
            return Ok(new { url });
        }
    }
}
