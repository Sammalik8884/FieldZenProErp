using FieldZenPro.Domain.Common;
using FieldZenPro.Domain.Interfaces;

namespace FieldZenPro.Domain.Entities.HR
{
    public class VehicleTravelFormAttachment : BaseEntity
    {
        public string FileName { get; set; }
        public string FileUrl { get; set; }

        public int VehicleTravelFormId { get; set; }
        public VehicleTravelForm VehicleTravelForm { get; set; }
    }
}
