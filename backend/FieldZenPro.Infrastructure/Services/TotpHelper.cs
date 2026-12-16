using System;
using System.Buffers.Binary;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace FieldZenPro.Infrastructure.Services
{
    /// <summary>
    /// Pure .NET RFC 6238 (TOTP) and RFC 4648 (Base32) helper with recovery-code generation/hashing.
    /// </summary>
    public static class TotpHelper
    {
        private const string Base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        private const string RecoveryAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        private const int StepSeconds = 30;

        public static string GenerateSecretBase32(int byteLength = 20)
        {
            var bytes = RandomNumberGenerator.GetBytes(byteLength);
            return Base32Encode(bytes);
        }

        public static string Base32Encode(ReadOnlySpan<byte> data)
        {
            if (data.IsEmpty) return string.Empty;

            var sb = new StringBuilder((data.Length * 8 + 4) / 5);
            int buffer = data[0];
            int next = 1;
            int bitsLeft = 8;

            while (bitsLeft > 0 || next < data.Length)
            {
                if (bitsLeft < 5)
                {
                    if (next < data.Length)
                    {
                        buffer <<= 8;
                        buffer |= data[next++] & 0xFF;
                        bitsLeft += 8;
                    }
                    else
                    {
                        int pad = 5 - bitsLeft;
                        buffer <<= pad;
                        bitsLeft += pad;
                    }
                }

                int index = 0x1F & (buffer >> (bitsLeft - 5));
                bitsLeft -= 5;
                sb.Append(Base32Alphabet[index]);
            }

            return sb.ToString();
        }

        public static byte[] Base32Decode(string base32)
        {
            if (string.IsNullOrWhiteSpace(base32)) return Array.Empty<byte>();

            var cleaned = base32.Trim().TrimEnd('=');
            var output = new List<byte>(cleaned.Length * 5 / 8);
            int buffer = 0;
            int bitsLeft = 0;

            foreach (char rawChar in cleaned)
            {
                if (rawChar == ' ' || rawChar == '-') continue;
                char c = char.ToUpperInvariant(rawChar);
                int val = Base32Alphabet.IndexOf(c);
                if (val < 0) throw new FormatException($"Invalid Base32 character '{rawChar}'.");

                buffer = (buffer << 5) | val;
                bitsLeft += 5;
                if (bitsLeft >= 8)
                {
                    bitsLeft -= 8;
                    output.Add((byte)((buffer >> bitsLeft) & 0xFF));
                }
            }

            return output.ToArray();
        }

        public static string GenerateCode(string base32Secret, DateTime? utcNow = null)
        {
            var key = Base32Decode(base32Secret);
            if (key.Length == 0) throw new ArgumentException("TOTP secret cannot be empty.", nameof(base32Secret));

            var time = DateTime.SpecifyKind(utcNow ?? DateTime.UtcNow, DateTimeKind.Utc);
            long step = new DateTimeOffset(time).ToUnixTimeSeconds() / StepSeconds;
            return ComputeCodeForStep(key, step);
        }

        public static bool VerifyCode(string base32Secret, string? code, DateTime? utcNow = null)
        {
            if (string.IsNullOrWhiteSpace(base32Secret) || string.IsNullOrWhiteSpace(code))
                return false;

            var cleanCode = code.Trim().Replace(" ", "");
            if (cleanCode.Length != 6) return false;
            for (int i = 0; i < 6; i++)
            {
                if (!char.IsDigit(cleanCode[i])) return false;
            }

            byte[] key;
            try
            {
                key = Base32Decode(base32Secret);
            }
            catch (FormatException)
            {
                return false;
            }
            if (key.Length == 0) return false;

            var time = DateTime.SpecifyKind(utcNow ?? DateTime.UtcNow, DateTimeKind.Utc);
            long currentStep = new DateTimeOffset(time).ToUnixTimeSeconds() / StepSeconds;
            var providedBytes = Encoding.UTF8.GetBytes(cleanCode);

            for (long offset = -1; offset <= 1; offset++)
            {
                var candidate = ComputeCodeForStep(key, currentStep + offset);
                var candidateBytes = Encoding.UTF8.GetBytes(candidate);
                if (CryptographicOperations.FixedTimeEquals(providedBytes, candidateBytes))
                    return true;
            }

            return false;
        }

        public static string[] GenerateRecoveryCodes(int count = 10)
        {
            var codes = new string[count];
            for (int i = 0; i < count; i++)
            {
                Span<char> chars = stackalloc char[9];
                for (int j = 0; j < 4; j++)
                    chars[j] = RecoveryAlphabet[RandomNumberGenerator.GetInt32(RecoveryAlphabet.Length)];
                chars[4] = '-';
                for (int j = 5; j < 9; j++)
                    chars[j] = RecoveryAlphabet[RandomNumberGenerator.GetInt32(RecoveryAlphabet.Length)];
                codes[i] = new string(chars);
            }
            return codes;
        }

        public static string HashRecoveryCode(string code)
        {
            var normalized = (code ?? string.Empty).Trim().Replace("-", "").Replace(" ", "").ToUpperInvariant();
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes(normalized));
            return Convert.ToHexString(hash);
        }

        private static string ComputeCodeForStep(byte[] key, long step)
        {
            Span<byte> stepBytes = stackalloc byte[8];
            BinaryPrimitives.WriteInt64BigEndian(stepBytes, step);

            Span<byte> hash = stackalloc byte[20];
            HMACSHA1.HashData(key, stepBytes, hash);

            int offset = hash[19] & 0x0F;
            int binary = ((hash[offset] & 0x7F) << 24)
                       | ((hash[offset + 1] & 0xFF) << 16)
                       | ((hash[offset + 2] & 0xFF) << 8)
                       | (hash[offset + 3] & 0xFF);

            int otp = binary % 1_000_000;
            return otp.ToString("D6", CultureInfo.InvariantCulture);
        }
    }
}
