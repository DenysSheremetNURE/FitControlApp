using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace AuthService.DTOs;

public record CreateGroupRequest([Required, MaxLength(100)] string Name);

public record RenameGroupRequest([Required, MaxLength(100)] string Name);

public record JoinGroupRequest([Required, MaxLength(16)] string InviteCode);

public record ChangeRoleRequest([Required] string Role);

public record CreateShareRequest(
    [Required] string Kind,
    [Required, MaxLength(200)] string Title,
    JsonElement Payload);

public record GroupSummaryResponse(
    Guid Id,
    string Name,
    string MyRole,
    int MemberCount,
    DateTimeOffset CreatedAt);

public record GroupMemberResponse(
    Guid UserId,
    string Email,
    string? DisplayName,
    string Role,
    DateTimeOffset JoinedAt);

// InviteCode is filled only for admins.
public record GroupDetailsResponse(
    Guid Id,
    string Name,
    string MyRole,
    string? InviteCode,
    DateTimeOffset CreatedAt,
    IReadOnlyList<GroupMemberResponse> Members);

public record GroupShareResponse(
    Guid Id,
    string Kind,
    string Title,
    JsonElement Payload,
    Guid AuthorUserId,
    string AuthorName,
    DateTimeOffset CreatedAt,
    bool CanDelete);
