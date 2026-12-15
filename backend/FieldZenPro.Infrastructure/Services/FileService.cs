using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using FieldZenPro.Application.Interfaces;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public  class FileService : IFileService
    {
        private readonly IWebHostEnvironment  _env;
        public FileService(IWebHostEnvironment env)
        {
            _env = env;
        }
        public async Task<string> SaveFileAsync(IFormFile file,string folderName)
        {
            UploadValidator.Validate(file);
            var uploadsFolder = Path.Combine(_env.WebRootPath, folderName);
            if (!Directory.Exists(uploadsFolder)) { 
            
            Directory.CreateDirectory(uploadsFolder);
            }
            var uniqueFileName = Guid.NewGuid().ToString("N") + "_" + UploadValidator.SafeFileName(file.FileName);
            var filePath=Path.Combine(uploadsFolder, uniqueFileName);
            using (var fileStream = new FileStream(filePath, FileMode.Create))
            {
               await file.CopyToAsync(fileStream);
            
            }

            return Path.Combine("/", folderName, uniqueFileName).Replace("\\", "/");


        }

    }
}
