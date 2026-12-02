using System.ComponentModel.DataAnnotations;
using MealPlanningService.Services;

namespace MealPlanningService.DTOs;

// Replaces all preferences. A missing list means nothing of that kind is excluded.
public record DietaryPreferencesRequest(
    [MaxLength(50)] List<string>? ExcludedCategories,
    [MaxLength(500)] List<int>? ExcludedFoodIds);

public record ExcludedFoodResponse(int Id, string Name, string Category);

public record DietaryPreferencesResponse(
    IReadOnlyList<string> ExcludedCategories,
    IReadOnlyList<ExcludedFoodResponse> ExcludedFoods,
    DateTimeOffset? UpdatedAt);

public record FoodCategoryResponse(string Name, int FoodCount);

public record DietaryConflictResponse(string Message, IReadOnlyList<DietaryConflict> Conflicts);
