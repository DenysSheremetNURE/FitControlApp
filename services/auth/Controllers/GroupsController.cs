using System.Security.Cryptography;
using System.Text.Json;
using AuthService.Data;
using AuthService.DTOs;
using AuthService.Entities;
using AuthService.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AuthService.Controllers;

// Groups of users who share shopping lists and achievements.
// Access rules:
//   any member  - sees members and the feed, shares into the feed, deletes own shares, leaves the group;
//   admin       - additionally sees/regenerates the invite code, removes members, changes roles,
//                 deletes any share, renames and deletes the group.
// A group always keeps at least one admin.
[ApiController]
[Route("api/auth/groups")]
[Authorize]
public sealed class GroupsController : ControllerBase
{
    private const string InviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int InviteCodeLength = 8;
    private const int MaxPayloadBytes = 64 * 1024;
    private const int FeedSize = 50;

    private readonly AppDbContext _dbContext;

    public GroupsController(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<GroupSummaryResponse>>> MyGroups(CancellationToken cancellationToken)
    {
        var userId = User.GetUserId();

        var groups = await _dbContext.GroupMembers.AsNoTracking()
            .Where(m => m.UserId == userId)
            .OrderBy(m => m.Group.Name)
            .Select(m => new GroupSummaryResponse(
                m.GroupId,
                m.Group.Name,
                m.Role,
                m.Group.Members.Count,
                m.Group.CreatedAt))
            .ToListAsync(cancellationToken);

        return Ok(groups);
    }

    [HttpPost]
    public async Task<ActionResult<GroupDetailsResponse>> Create(
        [FromBody] CreateGroupRequest request,
        CancellationToken cancellationToken)
    {
        var name = request.Name.Trim();
        if (name.Length == 0)
        {
            ModelState.AddModelError(nameof(request.Name), "Name is required.");
            return ValidationProblem(ModelState);
        }

        var group = new Group
        {
            Name = name,
            InviteCode = await NewInviteCodeAsync(cancellationToken),
        };
        group.Members.Add(new GroupMember { UserId = User.GetUserId(), Role = GroupRoles.Admin });

        _dbContext.Groups.Add(group);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return CreatedAtAction(nameof(GetById), new { id = group.Id }, await LoadDetailsAsync(group.Id, cancellationToken));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<GroupDetailsResponse>> GetById(Guid id, CancellationToken cancellationToken)
    {
        if (await FindMembershipAsync(id, cancellationToken) is null)
        {
            return NotFound();
        }

        return Ok(await LoadDetailsAsync(id, cancellationToken));
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<GroupDetailsResponse>> Rename(
        Guid id,
        [FromBody] RenameGroupRequest request,
        CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }
        if (membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        var group = await _dbContext.Groups.FirstAsync(g => g.Id == id, cancellationToken);
        group.Name = request.Name.Trim();
        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(await LoadDetailsAsync(id, cancellationToken));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }
        if (membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        await _dbContext.Groups.Where(g => g.Id == id).ExecuteDeleteAsync(cancellationToken);
        return NoContent();
    }

    [HttpPost("join")]
    public async Task<ActionResult<GroupDetailsResponse>> Join(
        [FromBody] JoinGroupRequest request,
        CancellationToken cancellationToken)
    {
        var code = request.InviteCode.Trim().ToUpperInvariant();
        var group = await _dbContext.Groups.FirstOrDefaultAsync(g => g.InviteCode == code, cancellationToken);
        if (group is null)
        {
            return NotFound(new { message = "No group with this invite code." });
        }

        var userId = User.GetUserId();
        if (await _dbContext.GroupMembers.AnyAsync(m => m.GroupId == group.Id && m.UserId == userId, cancellationToken))
        {
            return Conflict(new { message = "You are already a member of this group." });
        }

        _dbContext.GroupMembers.Add(new GroupMember { GroupId = group.Id, UserId = userId, Role = GroupRoles.Member });
        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(await LoadDetailsAsync(group.Id, cancellationToken));
    }

    [HttpPost("{id:guid}/invite-code")]
    public async Task<ActionResult<GroupDetailsResponse>> RegenerateInviteCode(Guid id, CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }
        if (membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        var group = await _dbContext.Groups.FirstAsync(g => g.Id == id, cancellationToken);
        group.InviteCode = await NewInviteCodeAsync(cancellationToken);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(await LoadDetailsAsync(id, cancellationToken));
    }

    // Admin removes a member, or a member removes themselves (leaves).
    [HttpDelete("{id:guid}/members/{userId:guid}")]
    public async Task<IActionResult> RemoveMember(Guid id, Guid userId, CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }

        var leaving = userId == membership.UserId;
        if (!leaving && membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        var target = await _dbContext.GroupMembers
            .FirstOrDefaultAsync(m => m.GroupId == id && m.UserId == userId, cancellationToken);
        if (target is null)
        {
            return NotFound();
        }

        var members = await _dbContext.GroupMembers.CountAsync(m => m.GroupId == id, cancellationToken);
        if (members == 1)
        {
            // The last member leaves: nothing is left to keep.
            await _dbContext.Groups.Where(g => g.Id == id).ExecuteDeleteAsync(cancellationToken);
            return NoContent();
        }

        if (target.Role == GroupRoles.Admin && await IsLastAdminAsync(id, cancellationToken))
        {
            return Conflict(new { message = "Make another member an admin before the last admin leaves." });
        }

        _dbContext.GroupMembers.Remove(target);
        await _dbContext.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpPut("{id:guid}/members/{userId:guid}/role")]
    public async Task<ActionResult<GroupDetailsResponse>> ChangeRole(
        Guid id,
        Guid userId,
        [FromBody] ChangeRoleRequest request,
        CancellationToken cancellationToken)
    {
        if (!GroupRoles.IsValid(request.Role))
        {
            ModelState.AddModelError(nameof(request.Role), $"Role must be {GroupRoles.Admin} or {GroupRoles.Member}.");
            return ValidationProblem(ModelState);
        }

        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }
        if (membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        var target = await _dbContext.GroupMembers
            .FirstOrDefaultAsync(m => m.GroupId == id && m.UserId == userId, cancellationToken);
        if (target is null)
        {
            return NotFound();
        }

        if (target.Role == GroupRoles.Admin && request.Role == GroupRoles.Member
            && await IsLastAdminAsync(id, cancellationToken))
        {
            return Conflict(new { message = "A group needs at least one admin." });
        }

        target.Role = request.Role;
        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(await LoadDetailsAsync(id, cancellationToken));
    }

    [HttpGet("{id:guid}/shares")]
    public async Task<ActionResult<IReadOnlyList<GroupShareResponse>>> Feed(Guid id, CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }

        var rows = await _dbContext.GroupShares.AsNoTracking()
            .Where(s => s.GroupId == id)
            .OrderByDescending(s => s.CreatedAt)
            .Take(FeedSize)
            .Select(s => new
            {
                s.Id,
                s.Kind,
                s.Title,
                s.PayloadJson,
                s.AuthorUserId,
                AuthorName = s.Author.DisplayName ?? s.Author.Email,
                s.CreatedAt,
            })
            .ToListAsync(cancellationToken);

        var isAdmin = membership.Role == GroupRoles.Admin;
        return Ok(rows.Select(s => new GroupShareResponse(
            s.Id,
            s.Kind,
            s.Title,
            ParsePayload(s.PayloadJson),
            s.AuthorUserId,
            s.AuthorName,
            s.CreatedAt,
            isAdmin || s.AuthorUserId == membership.UserId)).ToList());
    }

    // Any member can share. The payload is a snapshot (e.g. a shopping list for some dates), not a live link.
    [HttpPost("{id:guid}/shares")]
    public async Task<ActionResult<GroupShareResponse>> Share(
        Guid id,
        [FromBody] CreateShareRequest request,
        CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }

        if (!ShareKinds.IsValid(request.Kind))
        {
            ModelState.AddModelError(nameof(request.Kind), $"Kind must be {ShareKinds.ShoppingList} or {ShareKinds.Achievements}.");
        }

        var payloadJson = request.Payload.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null
            ? "{}"
            : request.Payload.GetRawText();
        if (payloadJson.Length > MaxPayloadBytes)
        {
            ModelState.AddModelError(nameof(request.Payload), "Payload is too large.");
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        var share = new GroupShare
        {
            GroupId = id,
            AuthorUserId = membership.UserId,
            Kind = request.Kind,
            Title = request.Title.Trim(),
            PayloadJson = payloadJson,
        };
        _dbContext.GroupShares.Add(share);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var author = await _dbContext.Users.AsNoTracking()
            .Where(u => u.Id == membership.UserId)
            .Select(u => u.DisplayName ?? u.Email)
            .FirstAsync(cancellationToken);

        return Ok(new GroupShareResponse(
            share.Id, share.Kind, share.Title, ParsePayload(share.PayloadJson),
            share.AuthorUserId, author, share.CreatedAt, CanDelete: true));
    }

    [HttpDelete("{id:guid}/shares/{shareId:guid}")]
    public async Task<IActionResult> DeleteShare(Guid id, Guid shareId, CancellationToken cancellationToken)
    {
        var membership = await FindMembershipAsync(id, cancellationToken);
        if (membership is null)
        {
            return NotFound();
        }

        var share = await _dbContext.GroupShares
            .FirstOrDefaultAsync(s => s.Id == shareId && s.GroupId == id, cancellationToken);
        if (share is null)
        {
            return NotFound();
        }

        if (share.AuthorUserId != membership.UserId && membership.Role != GroupRoles.Admin)
        {
            return Forbid();
        }

        _dbContext.GroupShares.Remove(share);
        await _dbContext.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    // Non-members get 404 rather than 403, so group ids can't be probed.
    private Task<GroupMember?> FindMembershipAsync(Guid groupId, CancellationToken cancellationToken)
    {
        var userId = User.GetUserId();
        return _dbContext.GroupMembers.AsNoTracking()
            .FirstOrDefaultAsync(m => m.GroupId == groupId && m.UserId == userId, cancellationToken);
    }

    private async Task<bool> IsLastAdminAsync(Guid groupId, CancellationToken cancellationToken) =>
        await _dbContext.GroupMembers.CountAsync(m => m.GroupId == groupId && m.Role == GroupRoles.Admin, cancellationToken) <= 1;

    private async Task<GroupDetailsResponse> LoadDetailsAsync(Guid groupId, CancellationToken cancellationToken)
    {
        var userId = User.GetUserId();
        var group = await _dbContext.Groups.AsNoTracking()
            .Include(g => g.Members).ThenInclude(m => m.User)
            .FirstAsync(g => g.Id == groupId, cancellationToken);

        var myRole = group.Members.First(m => m.UserId == userId).Role;

        var members = group.Members
            .OrderBy(m => m.Role == GroupRoles.Admin ? 0 : 1)
            .ThenBy(m => m.JoinedAt)
            .Select(m => new GroupMemberResponse(m.UserId, m.User.Email, m.User.DisplayName, m.Role, m.JoinedAt))
            .ToList();

        return new GroupDetailsResponse(
            group.Id,
            group.Name,
            myRole,
            myRole == GroupRoles.Admin ? group.InviteCode : null,
            group.CreatedAt,
            members);
    }

    private async Task<string> NewInviteCodeAsync(CancellationToken cancellationToken)
    {
        while (true)
        {
            var code = RandomNumberGenerator.GetString(InviteAlphabet, InviteCodeLength);
            if (!await _dbContext.Groups.AnyAsync(g => g.InviteCode == code, cancellationToken))
            {
                return code;
            }
        }
    }

    private static JsonElement ParsePayload(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }
}
