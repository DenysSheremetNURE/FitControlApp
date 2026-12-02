using MealPlanningService.Data;
using MealPlanningService.Entities;
using Microsoft.EntityFrameworkCore;

namespace MealPlanningService.Services;

public sealed record DietaryConflict(int FoodId, string FoodName, string Category, string Reason)
{
    public const string ExcludedFood = "excludedFood";
    public const string ExcludedCategory = "excludedCategory";
}

// A user's dietary preferences, used to filter searches and to check what is added to a plan.
public sealed class DietaryRules
{
    private DietaryRules(IReadOnlyList<string> excludedCategories, IReadOnlyList<int> excludedFoodIds)
    {
        ExcludedCategories = excludedCategories;
        ExcludedFoodIds = excludedFoodIds;
    }

    public IReadOnlyList<string> ExcludedCategories { get; }
    public IReadOnlyList<int> ExcludedFoodIds { get; }

    public static async Task<DietaryRules> LoadAsync(
        MealPlanningDbContext db,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var preferences = await db.DietaryPreferences.AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId, cancellationToken);

        return new DietaryRules(
            preferences?.ExcludedCategories ?? new List<string>(),
            preferences?.ExcludedFoodIds ?? new List<int>());
    }

    // Lists every food that breaks the rules, once, naming the food itself when both rules apply.
    public IReadOnlyList<DietaryConflict> Check(IEnumerable<Food> foods) => foods
        .DistinctBy(f => f.Id)
        .Select(f => ExcludedFoodIds.Contains(f.Id)
            ? new DietaryConflict(f.Id, f.Name, f.Category, DietaryConflict.ExcludedFood)
            : ExcludedCategories.Contains(f.Category)
                ? new DietaryConflict(f.Id, f.Name, f.Category, DietaryConflict.ExcludedCategory)
                : null)
        .OfType<DietaryConflict>()
        .ToList();

    public IQueryable<Food> Filter(IQueryable<Food> foods)
    {
        var ids = ExcludedFoodIds.ToList();
        var categories = ExcludedCategories.ToList();

        return foods.Where(f => !ids.Contains(f.Id) && !categories.Contains(f.Category));
    }

    public IQueryable<Recipe> Filter(IQueryable<Recipe> recipes)
    {
        var ids = ExcludedFoodIds.ToList();
        var categories = ExcludedCategories.ToList();

        return recipes.Where(r => !r.Ingredients.Any(i => ids.Contains(i.FoodId) || categories.Contains(i.Food.Category)));
    }
}
