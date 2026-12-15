using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.Exceptions;

namespace FieldZenPro.Api.Middleware
{
    /// <summary>
    /// The single, final exception handler. It never leaks stack traces, SQL text or inner exceptions.
    /// Business-rule failures (thrown as plain Exception / InvalidOperationException / ArgumentException) keep their
    /// friendly message with a 400; everything else becomes a generic 500 with a trace id for support.
    /// </summary>
    public class GlobalExceptionHandler : IExceptionHandler
    {
        private readonly ILogger<GlobalExceptionHandler> _logger;

        public GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger)
        {
            _logger = logger;
        }

        public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken cancellationToken)
        {
            var traceId = context.TraceIdentifier;
            var (status, title, detail, code) = Map(exception);

            if (status >= 500)
                _logger.LogError(exception, "Unhandled exception. TraceId={TraceId} Path={Path}", traceId, context.Request.Path);
            else
                _logger.LogInformation("Request rejected ({Status}) {Type}: {Message} TraceId={TraceId}", status, exception.GetType().Name, exception.Message, traceId);

            var problem = new ProblemDetails
            {
                Status = status,
                Title = title,
                Detail = detail,
                Instance = context.Request.Path
            };
            problem.Extensions["traceId"] = traceId;
            problem.Extensions["error"] = detail;   // legacy shape the frontend already understands
            problem.Extensions["message"] = detail; // legacy shape the frontend already understands
            if (code != null) problem.Extensions["code"] = code;

            context.Response.StatusCode = status;
            await context.Response.WriteAsJsonAsync(problem, cancellationToken);
            return true;
        }

        private static bool IsFrameworkBug(Exception ex)
        {
            var source = ex.Source ?? string.Empty;
            if (source.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) ||
                source.StartsWith("System.Linq", StringComparison.Ordinal) ||
                source.StartsWith("Microsoft.Data.SqlClient", StringComparison.Ordinal))
                return true;
            // FormatException from the BCL (e.g. int.Parse) is a bug unless the app threw it on purpose.
            return ex is FormatException && source.StartsWith("System.Private.CoreLib", StringComparison.Ordinal);
        }

        private static (int Status, string Title, string Detail, string? Code) Map(Exception ex)
        {
            switch (ex)
            {
                case AuthFailureException af:
                    return (af.StatusCode, "Authentication failed", af.Message, af.Code);

                case KeyNotFoundException:
                    return (StatusCodes.Status404NotFound, "Not found", ex.Message, "not_found");

                case UnauthorizedAccessException:
                    return (StatusCodes.Status403Forbidden, "Forbidden", string.IsNullOrWhiteSpace(ex.Message) ? "You do not have permission to do that." : ex.Message, "forbidden");

                case DbUpdateConcurrencyException:
                    return (StatusCodes.Status409Conflict, "Conflict",
                        "This record was changed by someone else while you were editing it. Please reload and try again.", "concurrency_conflict");

                case BadHttpRequestException bad:
                    return (bad.StatusCode, "Bad request", "The request could not be processed.", "bad_request");

                case FluentValidation.ValidationException ve:
                    return (StatusCodes.Status400BadRequest, "Validation failed",
                        string.Join(" ", ve.Errors.Select(e => e.ErrorMessage).Distinct()), "validation_failed");

                case ArgumentException:
                case InvalidOperationException:
                case FormatException:
                case NullReferenceException:
                    // Framework-originated failures are bugs, not business messages - never show their text.
                    if (IsFrameworkBug(ex))
                        return (StatusCodes.Status500InternalServerError, "Server error",
                            "An unexpected error occurred. If this keeps happening, contact support and quote the reference below.", "server_error");
                    if (ex is NullReferenceException)
                        return (StatusCodes.Status500InternalServerError, "Server error",
                            "An unexpected error occurred. If this keeps happening, contact support and quote the reference below.", "server_error");
                    return (StatusCodes.Status400BadRequest, "Request rejected", ex.Message, "business_rule");
            }

            // Plain System.Exception is how the application layer reports business-rule failures.
            if (ex.GetType() == typeof(Exception))
                return (StatusCodes.Status400BadRequest, "Request rejected", ex.Message, "business_rule");

            return (StatusCodes.Status500InternalServerError, "Server error",
                "An unexpected error occurred. If this keeps happening, contact support and quote the reference below.", "server_error");
        }
    }
}
