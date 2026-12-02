using MealPlanningService.Data;
using MealPlanningService.DTOs;
using MealPlanningService.Entities;
using MealPlanningService.Extensions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MealPlanningService.Controllers;

// The signed-in user's dietary preferences. Every user sees and changes only their own.
[ApiController]
[Route("api/meals/preferences")]
public sealed class PreferencesController : ControllerBase
{
    private readonly MealPlanningDbContext _dbContext;

    public PreferencesController(MealPlanningDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<DietaryPreferencesResponse>> Get(CancellationToken cancellationToken)
    {
        var preferences = await _dbContext.DietaryPreferences.AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == User.GetUserId(), cancellationToken);

        return Ok(await ToResponseAsync(preferences, cancellationToken));
    }

    [HttpPut]
    public async Task<ActionResult<DietaryPreferencesResponse>> Replace(
        [FromBody] DietaryPreferencesRequest request,
        CancellationToken cancellationToken)
    {
        var categories = await NormalizeCategoriesAsync(request.ExcludedCategories ?? new List<string>(), cancellationToken);
        var foodIds = await CheckFoodIdsAsync(request.ExcludedFoodIds ?? new List<int>(), cancellationToken);
        if (categories is null || foodIds is null)
        {
            return ValidationProblem(ModelState);
        }

        var userId = User.GetUserId();
        var preferences = await _dbContext.DietaryPreferences
            .FirstOrDefaultAsync(p => p.UserId == userId, cancellationToken);

        if (preferences is null)
        {
            preferences = new DietaryPreferences { UserId = userId };
            _dbContext.DietaryPreferences.Add(preferences);
        }

        preferences.ExcludedCategories = categories;
        preferences.ExcludedFoodIds = foodIds;
        preferences.UpdatedAt = DateTimeOffset.UtcNow;

        try
        {
            await _dbContext.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Another request created the row at the same moment.
            return Conflict(new { message = "Preferences were changed by another request. Try again." });
        }

        return Ok(await ToResponseAsync(preferences, cancellationToken));
    }

    // Accepts any letter case and stores the names as the catalog spells them.
    // Returns null and records a model error when a category does not exist.
    private async Task<List<string>?> NormalizeCategoriesAsync(List<string> requested, CancellationToken cancellationToken)
    {
        var known = await _dbContext.Foods.Select(f => f.Category).Distinct().ToListAsync(cancellationToken);
        var byName = known.ToDictionary(c => c, StringComparer.OrdinalIgnoreCase);

        var unknown = requested.Where(c => !byName.ContainsKey(c?.Trim() ?? string.Empty)).ToList();
        if (unknown.Count > 0)
        {
            ModelState.AddModelError(
                nameof(DietaryPreferencesRequest.ExcludedCategories),
                $"Unknown categories: {string.Join(", ", unknown)}. See GET /api/meals/foods/categories.");
            return null;
        }

        return requested.Select(c => byName[c.Trim()]).Distinct().Order().ToList();
    }

    // Returns null and records a model error when a food does not exist.
    private async Task<List<int>?> CheckFoodIdsAsync(List<int> requested, CancellationToken cancellationToken)
    {
        var ids = requested.Distinct().Order().ToList();
        var found = await _dbContext.Foods.Where(f => ids.Contains(f.Id)).Select(f => f.Id).ToListAsync(cancellationToken);

        var unknown = ids.Except(found).ToList();
        if (unknown.Count > 0)
        {
            ModelState.AddModelError(
                nameof(DietaryPreferencesRequest.ExcludedFoodIds),
                $"Unknown food ids: {string.Join(", ", unknown)}.");
            return null;
        }

        return ids;
    }

    private async Task<DietaryPreferencesResponse> ToResponseAsync(
        DietaryPreferences? preferences,
        CancellationToken cancellationToken)
    {
        if (preferences is null)
        {
            return new DietaryPreferencesResponse(Array.Empty<string>(), Array.Empty<ExcludedFoodResponse>(), null);
        }

        var ids = preferences.ExcludedFoodIds;
        var foods = await _dbContext.Foods.AsNoTracking()
            .Where(f => ids.Contains(f.Id))
            .OrderBy(f => f.Name)
            .Select(f => new ExcludedFoodResponse(f.Id, f.Name, f.Category))
            .ToListAsync(cancellationToken);

        return new DietaryPreferencesResponse(preferences.ExcludedCategories, foods, preferences.UpdatedAt);
    }
}
