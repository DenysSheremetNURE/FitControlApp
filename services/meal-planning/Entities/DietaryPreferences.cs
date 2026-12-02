namespace MealPlanningService.Entities;

// What a user does not eat. A whole USDA category can be excluded, for example all meat for a vegetarian,
// or single foods, for example because of an allergy. A user without a row has no restrictions.
public class DietaryPreferences
{
    public Guid UserId { get; set; }

    // Category names exactly as in Food.Category.
    public List<string> ExcludedCategories { get; set; } = new();
    public List<int> ExcludedFoodIds { get; set; } = new();

    public DateTimeOffset UpdatedAt { get; set; }
}
