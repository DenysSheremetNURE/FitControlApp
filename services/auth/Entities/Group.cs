namespace AuthService.Entities;

// A group of users who share shopping lists and achievements with each other.
public class Group
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = string.Empty;

    // Code a group admin gives to people so they can join.
    public string InviteCode { get; set; } = string.Empty;

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<GroupMember> Members { get; set; } = new();
    public List<GroupShare> Shares { get; set; } = new();
}

public static class GroupRoles
{
    // Manages the group: sees the invite code, removes members, changes roles, deletes any share or the group.
    public const string Admin = "Admin";

    // Reads the group feed and shares into it.
    public const string Member = "Member";

    public static bool IsValid(string role) => role is Admin or Member;
}

public class GroupMember
{
    public Guid GroupId { get; set; }
    public Group Group { get; set; } = null!;

    public Guid UserId { get; set; }
    public User User { get; set; } = null!;

    public string Role { get; set; } = GroupRoles.Member;
    public DateTimeOffset JoinedAt { get; set; } = DateTimeOffset.UtcNow;
}

// A snapshot a member posted to the group feed (their shopping list or achievements at that moment).
public class GroupShare
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid GroupId { get; set; }
    public Group Group { get; set; } = null!;

    public Guid AuthorUserId { get; set; }
    public User Author { get; set; } = null!;

    public string Kind { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;

    // Stored as jsonb; the frontend decides how to render each kind.
    public string PayloadJson { get; set; } = "{}";

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public static class ShareKinds
{
    public const string ShoppingList = "shopping-list";
    public const string Achievements = "achievements";

    public static bool IsValid(string kind) => kind is ShoppingList or Achievements;
}
