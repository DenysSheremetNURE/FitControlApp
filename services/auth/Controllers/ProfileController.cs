using AuthService.Data;
using AuthService.DTOs;
using AuthService.Entities;
using AuthService.Extensions;
using AuthService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AuthService.Controllers;

[ApiController]
[Route("api/auth/profile")]
[Authorize]
public sealed class ProfileController : ControllerBase
{
    private const string RefreshCookieName = "refresh_token";

    private readonly AppDbContext _dbContext;
    private readonly IPasswordHasher _passwordHasher;
    private readonly ITokenService _tokenService;

    public ProfileController(AppDbContext dbContext, IPasswordHasher passwordHasher, ITokenService tokenService)
    {
        _dbContext = dbContext;
        _passwordHasher = passwordHasher;
        _tokenService = tokenService;
    }

    [HttpGet]
    public async Task<ActionResult<ProfileResponse>> Get(CancellationToken cancellationToken)
    {
        var user = await _dbContext.Users.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == User.GetUserId(), cancellationToken);

        return user is null ? NotFound() : Ok(ToResponse(user));
    }

    [HttpPut]
    public async Task<ActionResult<ProfileResponse>> Update(
        [FromBody] UpdateProfileRequest request,
        CancellationToken cancellationToken)
    {
        if (request.BirthDate is { } birthDate
            && (birthDate > DateOnly.FromDateTime(DateTime.UtcNow) || birthDate.Year < 1900))
        {
            ModelState.AddModelError(nameof(request.BirthDate), "Birth date is not valid.");
            return ValidationProblem(ModelState);
        }

        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == User.GetUserId(), cancellationToken);
        if (user is null)
        {
            return NotFound();
        }

        user.DisplayName = string.IsNullOrWhiteSpace(request.DisplayName) ? null : request.DisplayName.Trim();
        user.BirthDate = request.BirthDate;
        user.Sex = request.Sex;
        user.HeightCm = request.HeightCm;
        user.WeightKg = request.WeightKg;
        user.ProfileUpdatedAt = DateTimeOffset.UtcNow;

        await _dbContext.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(user));
    }

    // Changes the password and signs out every other session (this one keeps its refresh token).
    [HttpPost("password")]
    public async Task<IActionResult> ChangePassword(
        [FromBody] ChangePasswordRequest request,
        CancellationToken cancellationToken)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == User.GetUserId(), cancellationToken);
        if (user is null)
        {
            return NotFound();
        }

        if (_passwordHasher.VerifyPassword(user, user.PasswordHash, request.CurrentPassword) == PasswordVerificationResult.Failed)
        {
            ModelState.AddModelError(nameof(request.CurrentPassword), "Current password is incorrect.");
            return ValidationProblem(ModelState);
        }

        user.PasswordHash = _passwordHasher.HashPassword(user, request.NewPassword);

        string? currentTokenHash = null;
        if (Request.Cookies.TryGetValue(RefreshCookieName, out var rawToken) && !string.IsNullOrEmpty(rawToken))
        {
            currentTokenHash = _tokenService.HashToken(rawToken);
        }

        var otherSessions = await _dbContext.RefreshTokens
            .Where(r => r.UserId == user.Id && !r.IsRevoked && r.TokenHash != currentTokenHash)
            .ToListAsync(cancellationToken);

        foreach (var token in otherSessions)
        {
            token.Revoke();
        }

        await _dbContext.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private static ProfileResponse ToResponse(User user) => new(
        user.Id,
        user.Email,
        user.Role,
        user.CreatedAt,
        user.DisplayName,
        user.BirthDate,
        user.Sex,
        user.HeightCm,
        user.WeightKg,
        user.ProfileUpdatedAt);
}
