using System.Security.Claims;

namespace AuthService.Extensions;

public static class ClaimsPrincipalExtensions
{
    // "sub" is mapped to NameIdentifier because MapInboundClaims = true.
    public static Guid GetUserId(this ClaimsPrincipal user) =>
        Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new InvalidOperationException("Access token has no subject claim."));
}
