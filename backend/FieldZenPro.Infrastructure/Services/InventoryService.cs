using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.DTOs.Inventory;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Domain.Inventory;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using static FieldZenPro.Domain.Inventory.StockTransfer;

namespace FieldZenPro.Infrastructure.Services
{
    public class InventoryService : IInventoryService
    {
        private readonly IInventoryRepository _repo;
        private readonly ApplicationDbContext _context;
        public readonly ICurrentUserService _CurrentUserService;
        private readonly IDocumentNumberService _docNumbers;

        public InventoryService(IInventoryRepository repo, ApplicationDbContext context , ICurrentUserService currentUserService, IDocumentNumberService docNumbers)
        {
            _repo = repo;
            _context = context;
            _CurrentUserService = currentUserService;
            _docNumbers = docNumbers;
        }

        public async Task<bool> AddStockAsync(StockMovementDto dto)
        {
            var stock = await _repo.GetStockEntryAsync(dto.ProductId, dto.WarehouseId);

            if (stock == null)
            {
                stock = new InventoryStock
                {
                    ProductId = dto.ProductId,
                    WarehouseId = dto.WarehouseId,
                    QuantityOnHand = dto.Quantity,
                    BinLocation = "Receiving"
                };
                await _repo.AddStockAsync(stock);
            }
            else
            {
                stock.QuantityOnHand += dto.Quantity;
                await _repo.UpdateStockAsync(stock);
            }
            return true;
        }

        public async Task<bool> ConsumeStockAsync(StockMovementDto dto)
        {
            await DeductAtomicAsync(dto.ProductId, dto.WarehouseId, dto.Quantity, "Insufficient Stock.");
            return true;
        }

        public async Task<bool> UpdateExactStockAsync(StockMovementDto dto)
        {
            var stock = await _repo.GetStockEntryAsync(dto.ProductId, dto.WarehouseId);
            if (stock == null)
            {
                stock = new InventoryStock
                {
                    ProductId = dto.ProductId,
                    WarehouseId = dto.WarehouseId,
                    QuantityOnHand = dto.Quantity,
                    BinLocation = "Receiving" // Or pass in DTO if needed later
                };
                await _repo.AddStockAsync(stock);
            }
            else
            {
                stock.QuantityOnHand = dto.Quantity;
                await _repo.UpdateStockAsync(stock);
            }
            return true;
        }

        public async Task<bool> DeleteStockAsync(int productId, int warehouseId)
        {
            var stock = await _repo.GetStockEntryAsync(productId, warehouseId);
            if (stock != null)
            {
                _context.InventoryStocks.Remove(stock);
                await _context.SaveChangesAsync();
                return true;
            }
            return false;
        }

        public async Task<List<StockLevelDto>> GetStockLevelsAsync(int productId)
        {
            var stocks = await _repo.GetStockLevelsForProductAsync(productId);
            return stocks.Select(s => new StockLevelDto
            {
                WarehouseId = s.WarehouseId,
                WarehouseName = s.Warehouse?.Name ?? "Unknown",
                Quantity = s.QuantityOnHand,
                BinLocation = s.BinLocation
            }).ToList();
        }

        public async Task TransferStockAsync(int fromWarehouseId, int toWarehouseId, List<StockTransferItem> items)
        {
            using var transaction = await _context.Database.BeginTransactionAsync();

            try
            {
                foreach (var item in items)
                {
                    await DeductAtomicAsync(item.ProductId, fromWarehouseId, item.Quantity, $"Not enough stock for Product ID {item.ProductId} at Source Warehouse.");

                    var destStock = await _repo.GetStockEntryAsync(item.ProductId, toWarehouseId);

                    if (destStock == null)
                    {
                        destStock = new InventoryStock
                        {
                            ProductId = item.ProductId,
                            WarehouseId = toWarehouseId,
                            QuantityOnHand = 0,
                            BinLocation = "Transfer In" 
                        };
                        await _repo.AddStockAsync(destStock);
                    }

                    destStock.QuantityOnHand += item.Quantity;
                    await _repo.UpdateStockAsync(destStock);
                }

                var transferRecord = new StockTransfer
                {
                    TransferNumber = $"TRF-{DateTime.UtcNow:yyyyMMdd}-{await _docNumbers.NextAsync(_CurrentUserService.TenantId ?? throw new UnauthorizedAccessException("Tenant context required."), "TRANSFER", DateTime.UtcNow.ToString("yyyyMMdd")):D4}",
                    FromWarehouseId = fromWarehouseId,
                    ToWarehouseId = toWarehouseId,
                    Status = TransferStatus.Completed,
                    TransferDate = DateTime.UtcNow,
                    TenantId = _CurrentUserService.TenantId ?? throw new UnauthorizedAccessException("Tenant context required."), 
                    Items = items 
                };

                _context.stockTransfers.Add(transferRecord);
                await _context.SaveChangesAsync();

                await transaction.CommitAsync();
            }
            catch (Exception)
            {
                await transaction.RollbackAsync();
                throw;
            }
        }
        public async Task TransferStockAsync(CreateTransferDto dto)
        {
            using var transaction = await _context.Database.BeginTransactionAsync();

            try
            {
                var transferItems = new List<StockTransferItem>();

                foreach (var item in dto.Items)
                {
                    await DeductAtomicAsync(item.ProductId, dto.FromWarehouseId, item.Quantity, $"Insufficient stock for Product ID {item.ProductId}");

                    var destStock = await _repo.GetStockEntryAsync(item.ProductId, dto.ToWarehouseId);

                    if (destStock == null)
                    {
                        destStock = new InventoryStock
                        {
                            ProductId = item.ProductId,
                            WarehouseId = dto.ToWarehouseId,
                            QuantityOnHand = 0,
                            BinLocation = "Transfer In"
                        };
                        await _repo.AddStockAsync(destStock);
                    }

                    destStock.QuantityOnHand += item.Quantity;
                    await _repo.UpdateStockAsync(destStock);

                    transferItems.Add(new StockTransferItem
                    {
                        ProductId = item.ProductId,
                        Quantity = item.Quantity
                    });
                }

                var transferRecord = new StockTransfer
                {
                    TransferNumber = $"TRF-{DateTime.UtcNow:yyyyMMdd}-{await _docNumbers.NextAsync(_CurrentUserService.TenantId ?? throw new UnauthorizedAccessException("Tenant context required."), "TRANSFER", DateTime.UtcNow.ToString("yyyyMMdd")):D4}",
                    FromWarehouseId = dto.FromWarehouseId,
                    ToWarehouseId = dto.ToWarehouseId,
                    Status = TransferStatus.Completed,
                    TransferDate = DateTime.UtcNow,
                    Notes = dto.Notes,
                    TenantId = _CurrentUserService.TenantId.Value, 
                    Items = transferItems
                };

                await _repo.AddStockTransferAsync(transferRecord);

       
                await transaction.CommitAsync();
            }
            catch (Exception)
            {
                await transaction.RollbackAsync();
                throw;
            }
        }
        public async Task AdjustStockAsync(CreateAdjustmentDto dto)
        {
            var stock = await _repo.GetStockEntryAsync(dto.ProductId, dto.WarehouseId);

            if (stock == null)
            {
                if (dto.Quantity < 0)
                    throw new InvalidOperationException("Cannot reduce stock that does not exist.");

                stock = new InventoryStock
                {
                    ProductId = dto.ProductId,
                    WarehouseId = dto.WarehouseId,
                    QuantityOnHand = 0,
                    BinLocation = "Adjusted In"
                };
                await _repo.AddStockAsync(stock);
            }

            if (dto.Quantity < 0)
            {
                // Race-proof removal: only succeeds if enough is still on hand at this instant.
                await DeductAtomicAsync(dto.ProductId, dto.WarehouseId, Math.Abs(dto.Quantity), $"Insufficient stock. Trying to remove: {Math.Abs(dto.Quantity)}");
            }
            else
            {
                stock.QuantityOnHand += dto.Quantity;
                await _repo.UpdateStockAsync(stock);
            }

            var adj = new StockAdjustment
            {
                AdjustmentNumber = $"ADJ-{DateTime.UtcNow:yyyyMMdd}-{await _docNumbers.NextAsync(_CurrentUserService.TenantId ?? throw new UnauthorizedAccessException("Tenant context required."), "ADJUSTMENT", DateTime.UtcNow.ToString("yyyyMMdd")):D4}",
                WarehouseId = dto.WarehouseId,
                ProductId = dto.ProductId,
                QuantityAdjusted = dto.Quantity,
                Reason = dto.Reason,
                AdjustmentDate = DateTime.UtcNow,
                TenantId = _CurrentUserService.TenantId.Value
            };

            await _repo.AddStockAdjustmentAsync(adj);
        }

        /// <summary>
        /// Takes stock out in ONE conditional statement ("... WHERE QuantityOnHand >= qty"), so concurrent requests can never
        /// drive stock below zero. Throws when there is not enough on hand.
        /// </summary>
        private async Task DeductAtomicAsync(int productId, int warehouseId, int quantity, string errorMessage)
        {
            var affected = await _context.InventoryStocks
                .Where(s => s.ProductId == productId && s.WarehouseId == warehouseId && s.QuantityOnHand >= quantity)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.QuantityOnHand, x => x.QuantityOnHand - quantity));
            if (affected == 0)
            {
                var available = await _context.InventoryStocks.AsNoTracking()
                    .Where(s => s.ProductId == productId && s.WarehouseId == warehouseId)
                    .Select(s => (int?)s.QuantityOnHand).FirstOrDefaultAsync() ?? 0;
                throw new InvalidOperationException($"{errorMessage} Available: {available}");
            }
        }
    }
}

