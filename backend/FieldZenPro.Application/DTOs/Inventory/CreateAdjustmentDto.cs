using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.DTOs.Inventory
{
    public class CreateAdjustmentDto
    {
        public int WarehouseId { get; set; }
        public int ProductId { get; set; }

        public int Quantity { get; set; }

        public string Reason { get; set; } = string.Empty;
    }
}
