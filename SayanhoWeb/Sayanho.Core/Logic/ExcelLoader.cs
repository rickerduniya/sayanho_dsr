using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;

namespace Sayanho.Core.Logic
{
    public class ExcelLoader
    {
        public static void Initialize()
        {
        }

        public static (List<Dictionary<string, string>> Properties, string AlternativeCompany1, string AlternativeCompany2) LoadDefaultPropertiesFromExcel(string itemName, int condition)
        {
            return DatabaseLoader.LoadDefaultPropertiesFromDatabase(itemName, condition);
        }

        private static byte[]? ResolveEncryptionKey()
        {
            var b64 = Environment.GetEnvironmentVariable("SAYANHO_EXCEL_KEY");
            if (string.IsNullOrWhiteSpace(b64))
                return null;
            var decoded = Convert.FromBase64String(b64.Trim());
            if (decoded.Length != 32)
                throw new InvalidOperationException("SAYANHO_EXCEL_KEY must decode to 32 bytes (AES-256).");
            return decoded;
        }

        public static string EncryptExcelFile(string filePath)
        {
            if (!File.Exists(filePath))
            {
                Console.WriteLine($"File not found: {filePath}");
                return string.Empty;
            }

            try
            {
                var key = ResolveEncryptionKey();
                if (key == null)
                {
                    Console.WriteLine("SAYANHO_EXCEL_KEY environment variable is not configured.");
                    return string.Empty;
                }

                byte[] fileBytes = File.ReadAllBytes(filePath);
                using Aes aes = Aes.Create();
                aes.GenerateIV();
                byte[] iv = aes.IV;

                string directory = Path.GetDirectoryName(filePath) ?? string.Empty;
                string fileName = Path.GetFileNameWithoutExtension(filePath);
                string extension = Path.GetExtension(filePath);
                string encryptedFilePath = Path.Combine(directory, $"{fileName}_encrypted{extension}");

                using ICryptoTransform encryptor = aes.CreateEncryptor(key, iv);
                using FileStream fsOutput = new(encryptedFilePath, FileMode.Create);
                fsOutput.Write(iv, 0, iv.Length);
                using CryptoStream cs = new(fsOutput, encryptor, CryptoStreamMode.Write);
                cs.Write(fileBytes, 0, fileBytes.Length);

                return encryptedFilePath;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error encrypting file: {ex.Message}");
                return string.Empty;
            }
        }

        public static string DecryptExcelFile(string filePath)
        {
            if (!File.Exists(filePath))
            {
                Console.WriteLine($"File not found: {filePath}");
                return string.Empty;
            }

            try
            {
                var key = ResolveEncryptionKey();
                if (key == null)
                {
                    Console.WriteLine("SAYANHO_EXCEL_KEY environment variable is not configured.");
                    return string.Empty;
                }

                string tempDirectory = Path.GetTempPath();
                string fileName = Path.GetFileNameWithoutExtension(filePath);
                string extension = Path.GetExtension(filePath);
                string decryptedFilePath = Path.Combine(tempDirectory, $"{fileName}_{Guid.NewGuid():N}_decrypted{extension}");

                byte[] fileBytes = File.ReadAllBytes(filePath);
                if (fileBytes.Length <= 16)
                    return string.Empty;

                using Aes aes = Aes.Create();
                byte[] iv = new byte[16];
                Array.Copy(fileBytes, 0, iv, 0, iv.Length);

                using ICryptoTransform decryptor = aes.CreateDecryptor(key, iv);
                using FileStream fsOutput = new(decryptedFilePath, FileMode.Create);
                using CryptoStream cs = new(fsOutput, decryptor, CryptoStreamMode.Write);
                cs.Write(fileBytes, iv.Length, fileBytes.Length - iv.Length);

                return decryptedFilePath;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error decrypting file: {ex.Message}");
                return string.Empty;
            }
        }
    }
}
