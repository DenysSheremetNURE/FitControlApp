using System.ComponentModel.DataAnnotations;

namespace AuthService.DTOs;

public record ProfileResponse(
    Guid Id,
    string Email,
    string Role,
    DateTimeOffset CreatedAt,
    string? DisplayName,
    DateOnly? BirthDate,
    string? Sex,
    decimal? HeightCm,
    decimal? WeightKg,
    DateTimeOffset? ProfileUpdatedAt);

// Replaces the whole profile; null clears a field.
public record UpdateProfileRequest(
    [MaxLength(100)] string? DisplayName,
    DateOnly? BirthDate,
    [RegularExpression("^(male|female|other)$", ErrorMessage = "Sex must be male, female or other")] string? Sex,
    [Range(50, 260)] decimal? HeightCm,
    [Range(20, 400)] decimal? WeightKg);

public record ChangePasswordRequest(
    [Required, MaxLength(128)] string CurrentPassword,

    [Required,
     MinLength(8, ErrorMessage = "Password must be at least 8 characters long"),
     MaxLength(128, ErrorMessage = "Password must be at most 128 characters long")]
    string NewPassword)
{
    public override string ToString() => nameof(ChangePasswordRequest);
}
