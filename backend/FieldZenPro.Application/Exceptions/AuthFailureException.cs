namespace FieldZenPro.Application.Exceptions
{
    /// <summary>
    /// Authentication failed. <see cref="Code"/> is a stable machine-readable reason the frontend reacts to
    /// (invalid_credentials, account_inactive, company_suspended, account_locked, session_revoked ...).
    /// </summary>
    public class AuthFailureException : Exception
    {
        public string Code { get; }
        public int StatusCode { get; }

        public AuthFailureException(string code, string message, int statusCode = 401) : base(message)
        {
            Code = code;
            StatusCode = statusCode;
        }

        public static AuthFailureException InvalidCredentials()
            => new("invalid_credentials", "Invalid Credentials");
    }
}
