using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;

namespace FieldZenPro.Api.Middleware
{
    public class ReadOnlyImpersonationMiddleware
    {
        private readonly RequestDelegate _next;

        public ReadOnlyImpersonationMiddleware(RequestDelegate next)
        {
            _next = next;
        }

        public async Task InvokeAsync(HttpContext context)
        {
            if (context.User.Identity?.IsAuthenticated == true &&
                context.User.FindFirst("impersonationReadOnly")?.Value == "true")
            {
                var method = context.Request.Method;
                bool isMutating = HttpMethods.IsPost(method) ||
                                  HttpMethods.IsPut(method) ||
                                  HttpMethods.IsPatch(method) ||
                                  HttpMethods.IsDelete(method);

                if (isMutating && !context.Request.Path.Equals("/api/Auth/logout", StringComparison.OrdinalIgnoreCase))
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    await context.Response.WriteAsJsonAsync(new
                    {
                        error = "Read-only support session: data modifications are disabled.",
                        code = "impersonation_readonly"
                    });
                    return;
                }
            }

            await _next(context);
        }
    }
}
