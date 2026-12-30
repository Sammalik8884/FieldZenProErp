
using Azure.Core;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic;
using FieldZenPro.Application.DTOs.CRM;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Roles;
using FieldZenPro.Infrastructure.Persistence;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class CustomersController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        public CustomersController(ApplicationDbContext context)
        { _context = context; }
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.Salesman + "," + Roles.Estimation + "," + Roles.ProcurementHead + "," + Roles.ProcurementExecutive + "," + Roles.SiteSupervisor + "," + Roles.RegionalHead)]
        [HttpGet]
        public async Task<IActionResult> GetAll(
            [FromQuery] int? page = null,
            [FromQuery] int? pageSize = null,
            [FromQuery] string? search = null,
            [FromQuery] string? status = null)
        {
            if (!page.HasValue)
            {
                var customers = await _context.Customers.OrderByDescending(x => x.Id).Select(x => new CustomerDto
                {
                    Id = x.Id,
                    Name = x.Name,
                    Email = x.Email,
                    Phone = x.Phone,
                    Address = x.Address,
                    IsProspect = x.IsProspect,
                    ContactPersonName = x.ContactPersonName,
                    HasVisitingCard = x.HasVisitingCard,
                    ContractorCompanyName = x.ContractorCompanyName,
                    FurtherDetails = x.FurtherDetails,
                    RowVersionBytes = x.RowVersion
                }).ToListAsync();
                return Ok(customers);
            }

            int p = Math.Max(1, page.Value);
            int ps = Math.Clamp(pageSize ?? 50, 1, 200);

            var query = _context.Customers.AsNoTracking().AsQueryable();

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim().ToLower();
                query = query.Where(x =>
                    (x.Name != null && x.Name.ToLower().Contains(s)) ||
                    (x.CompanyName != null && x.CompanyName.ToLower().Contains(s)) ||
                    (x.Email != null && x.Email.ToLower().Contains(s)) ||
                    (x.Phone != null && x.Phone.ToLower().Contains(s)) ||
                    (x.ContactPersonName != null && x.ContactPersonName.ToLower().Contains(s)) ||
                    (x.ContractorCompanyName != null && x.ContractorCompanyName.ToLower().Contains(s)) ||
                    (x.Address != null && x.Address.ToLower().Contains(s)));
            }

            if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status.Trim(), "all", StringComparison.OrdinalIgnoreCase))
            {
                var st = status.Trim().ToLower();
                if (st == "prospect")
                    query = query.Where(x => x.IsProspect);
                else if (st == "customer" || st == "active")
                    query = query.Where(x => !x.IsProspect);
            }

            var totalCount = await query.CountAsync();
            var items = await query
                .OrderByDescending(x => x.Id)
                .Skip((p - 1) * ps)
                .Take(ps)
                .Select(x => new CustomerDto
                {
                    Id = x.Id,
                    Name = x.Name,
                    Email = x.Email,
                    Phone = x.Phone,
                    Address = x.Address,
                    IsProspect = x.IsProspect,
                    ContactPersonName = x.ContactPersonName,
                    HasVisitingCard = x.HasVisitingCard,
                    ContractorCompanyName = x.ContractorCompanyName,
                    FurtherDetails = x.FurtherDetails,
                    RowVersionBytes = x.RowVersion
                })
                .ToListAsync();

            return Ok(new { items, totalCount, page = p, pageSize = ps });
        }
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Salesman + "," + Roles.Estimation)]
        [HttpPost]
        public async Task<ActionResult> Create(CreateCustomerDto request)
        {
            var cleanName = (request.Name ?? string.Empty).Trim();
            var customer = new Customer
            {
                Name = cleanName,
                CompanyName = cleanName,
                Email = (request.Email ?? string.Empty).Trim(),
                Phone = (request.Phone ?? string.Empty).Trim(),
                Address = (request.Address ?? string.Empty).Trim(),
                TaxNumber = (request.TaxNumber ?? string.Empty).Trim(),
                IsProspect = request.IsProspect
            };

            var userRole = User.Claims.FirstOrDefault(c => c.Type == System.Security.Claims.ClaimTypes.Role)?.Value;
            if (userRole == Roles.Salesman)
            {
                customer.IsProspect = true;
            }
            _context.Customers.Add(customer);
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer Created Successfuly", Id = customer.Id });
        }
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.Salesman + "," + Roles.Estimation)]
        [HttpGet("{id}")]
        public async Task<ActionResult<CustomerDto>> GetById(int id)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) { return NotFound(); }
            var dto = new CustomerDto
            {
                Id = customer.Id,
                Name = customer.Name,
                Email = customer.Email,
                Phone = customer.Phone,
                Address = customer.Address,
                IsProspect = customer.IsProspect,
                ContactPersonName = customer.ContactPersonName,
                HasVisitingCard = customer.HasVisitingCard,
                ContractorCompanyName = customer.ContractorCompanyName,
                FurtherDetails = customer.FurtherDetails,
                RowVersionBytes = customer.RowVersion
            };
            return Ok(dto);

        }
        [HttpPut("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Salesman)]
        public async Task<IActionResult> Update(int id, CreateCustomerDto request)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) { return NotFound(); };
            _context.ApplyExpectedRowVersion(customer, request.RowVersion);

            var userRole = User.Claims.FirstOrDefault(c => c.Type == System.Security.Claims.ClaimTypes.Role)?.Value;
            if (userRole == Roles.Salesman && !customer.IsProspect)
            {
                return Forbid();
            }

            customer.Name = request.Name;
            customer.Email = request.Email;
            customer.Phone = request.Phone;
            customer.Address = request.Address;
            customer.TaxNumber = request.TaxNumber;
            if (userRole != Roles.Salesman) {
                customer.IsProspect = request.IsProspect;
            }

            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer updated Successfuly" });
        }
        [HttpDelete("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<ActionResult> Delete(int id)
        {
            Console.WriteLine($"[DEBUG] Attempting to delete Customer ID: {id}");
            try 
            {
                var customer = await _context.Customers.FindAsync(id);
                if (customer == null) { return NotFound(); }
                    _context.Customers.Remove(customer);
                    await _context.SaveChangesAsync();
                    return Ok(new { Message = "Customer deleted successfuly" });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] Failed to delete customer {id}. Exception Type: {ex.GetType().Name}. Message: {ex.Message}");
                if (ex.InnerException != null)
                {
                    Console.WriteLine($"[ERROR] Inner Exception: {ex.InnerException.Message}");
                }
                Console.WriteLine($"[ERROR] Stack Trace: {ex.StackTrace}");

                // Check if the error is related to foreign key constraints
                var isConstraintError = ex.InnerException?.Message.Contains("REFERENCE constraint") == true || 
                                        ex.Message.Contains("REFERENCE constraint") ||
                                        ex.InnerException?.Message.Contains("foreign key") == true ||
                                        ex.Message.Contains("foreign key");
                
                if (isConstraintError || ex is DbUpdateException)
                {
                    return BadRequest(new { Error = "Cannot delete this customer because they have linked records (e.g. sites, invoices, quotes). Please delete or reassign those associated records first." });
                }

                // If it's a completely different error, return it so the frontend can display it, avoiding the fallback
                return StatusCode(500, new { Error = "Server Error: " + (ex.InnerException?.Message ?? ex.Message) });
            }
        }


    }
}
