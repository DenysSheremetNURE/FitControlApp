namespace MealPlanningService.DTOs;

public record ShoppingListItem(
    int FoodId,
    string Name,
    decimal AmountG,
    IReadOnlyList<string> UsedIn);

public record ShoppingListCategory(
    string Category,
    IReadOnlyList<ShoppingListItem> Items);

// MissingRecipes: recipe items whose recipe was deleted, so their ingredients are unknown.
public record ShoppingListResponse(
    DateOnly From,
    DateOnly To,
    bool IncludeConsumed,
    int ItemCount,
    IReadOnlyList<ShoppingListCategory> Categories,
    IReadOnlyList<string> MissingRecipes);
