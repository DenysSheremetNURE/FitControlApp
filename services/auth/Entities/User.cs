namespace AuthService.Entities;

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string Role { get; set; } = "User";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    // Profile (all optional, filled in by the user)
    public string? DisplayName { get; set; }
    public DateOnly? BirthDate { get; set; }
    public string? Sex { get; set; }
    public decimal? HeightCm { get; set; }
    public decimal? WeightKg { get; set; }
    public DateTimeOffset? ProfileUpdatedAt { get; set; }

    public List<RefreshToken> RefreshTokens { get; set; } = new();
    public List<GroupMember> GroupMemberships { get; set; } = new();
}
