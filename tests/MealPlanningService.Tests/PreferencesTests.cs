using MealPlanningService.DTOs;
using MealPlanningService.Entities;
using MealPlanningService.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using static MealPlanningService.Tests.TestHost;

namespace MealPlanningService.Tests;

public class PreferencesTests
{
    private const string Poultry = "Poultry Products";
    private static readonly DateOnly Day = new(2026, 11, 5);

    private readonly TestHost _host = new();

    private Task<ActionResult<DietaryPreferencesResponse>> SetAsync(
        Guid user,
        List<string>? categories = null,
        List<int>? foodIds = null) =>
        _host.Preferences(user).Replace(new DietaryPreferencesRequest(categories, foodIds), default);

    private async Task<Guid> CreateRecipeAsync(Guid owner, string title, params int[] foodIds)
    {
        var ingredients = foodIds.Select(id => new RecipeIngredientRequest(id, 100m)).ToList();
        return (await _host.Recipes(owner).Create(new RecipeRequest(title, null, null, 2, ingredients), default)).Body().Id;
    }

    private async Task<(Guid PlanId, Guid MealId)> CreateMealAsync(Guid owner)
    {
        var planId = (await _host.Plans(owner).Create(new MealPlanRequest(Day), default)).Body().Id;
        var meal = (await _host.Plans(owner).AddMeal(planId, new MealRequest(MealType.Dinner), default)).Body();
        return (planId, meal.Id);
    }

    private static DietaryConflictResponse Conflicts(ActionResult<MealItemResponse> result)
    {
        var unprocessable = Assert.IsType<UnprocessableEntityObjectResult>(result.Result);
        return Assert.IsType<DietaryConflictResponse>(unprocessable.Value);
    }

    // --- Storing preferences

    [Fact]
    public async Task Get_WithoutPreferencesIsEmpty()
    {
        var preferences = (await _host.Preferences(Alice).Get(default)).Body();

        Assert.Empty(preferences.ExcludedCategories);
        Assert.Empty(preferences.ExcludedFoods);
        Assert.Null(preferences.UpdatedAt);
    }

    [Fact]
    public async Task Replace_StoresCatalogSpellingWithoutDuplicatesAndNamesTheFoods()
    {
        await SetAsync(Alice, new List<string> { " poultry products", Poultry }, new List<int> { RiceId, RiceId });

        var preferences = (await _host.Preferences(Alice).Get(default)).Body();
        Assert.Equal(new[] { Poultry }, preferences.ExcludedCategories);
        var rice = Assert.Single(preferences.ExcludedFoods);
        Assert.Equal((RiceId, "Rice, white, raw", "Grains"), (rice.Id, rice.Name, rice.Category));
        Assert.NotNull(preferences.UpdatedAt);
    }

    [Fact]
    public async Task Replace_OverwritesEverythingAndMissingListsMeanNothingExcluded()
    {
        await SetAsync(Alice, new List<string> { Poultry }, new List<int> { RiceId });

        await SetAsync(Alice, foodIds: new List<int> { BeetsId });

        var preferences = (await _host.Preferences(Alice).Get(default)).Body();
        Assert.Empty(preferences.ExcludedCategories);
        Assert.Equal(BeetsId, Assert.Single(preferences.ExcludedFoods).Id);
        await using var db = _host.Db();
        Assert.Equal(1, await db.DietaryPreferences.CountAsync());
    }

    [Fact]
    public async Task Replace_RejectsUnknownCategoriesAndFoodsAndKeepsTheOldValues()
    {
        await SetAsync(Alice, new List<string> { Poultry });

        Assert.Equal(400, (await SetAsync(Alice, new List<string> { "Meat" })).Status());
        Assert.Equal(400, (await SetAsync(Alice, foodIds: new List<int> { 999 })).Status());

        var preferences = (await _host.Preferences(Alice).Get(default)).Body();
        Assert.Equal(new[] { Poultry }, preferences.ExcludedCategories);
    }

    [Fact]
    public async Task PreferencesArePerUser()
    {
        await SetAsync(Alice, new List<string> { Poultry });

        Assert.Empty((await _host.Preferences(Bob).Get(default)).Body().ExcludedCategories);
    }

    [Fact]
    public async Task Categories_ListsEveryCategoryWithItsFoodCount()
    {
        var categories = (await _host.Foods(Alice).Categories(default)).Body();

        Assert.Equal(new[] { "Grains", Poultry, "Vegetables" }, categories.Select(c => c.Name));
        Assert.All(categories, c => Assert.Equal(1, c.FoodCount));
    }

    // --- Filtering. Food search itself uses ILIKE, which needs PostgreSQL, so the filter is checked directly.

    [Fact]
    public async Task FoodFilter_DropsExcludedFoodsAndCategories()
    {
        await SetAsync(Alice, new List<string> { Poultry }, new List<int> { RiceId });

        await using var db = _host.Db();
        var rules = await DietaryRules.LoadAsync(db, Alice, default);
        var left = await rules.Filter(db.Foods).Select(f => f.Id).ToListAsync();

        Assert.Equal(new[] { BeetsId }, left);
    }

    [Fact]
    public async Task RecipeSearch_SuitableHidesRecipesWithExcludedIngredientsAndFlagsTheRest()
    {
        await CreateRecipeAsync(Bob, "Chicken and rice", ChickenId, RiceId);
        await CreateRecipeAsync(Bob, "Beet salad", BeetsId);
        await SetAsync(Alice, new List<string> { Poultry });

        var all = (await _host.Recipes(Alice).Search(null, suitable: false, cancellationToken: default)).Body();
        var suitable = (await _host.Recipes(Alice).Search(null, suitable: true, cancellationToken: default)).Body();

        Assert.Equal(
            new[] { ("Beet salad", true), ("Chicken and rice", false) },
            all.Items.Select(r => (r.Title, r.Suitable)));
        Assert.Equal("Beet salad", Assert.Single(suitable.Items).Title);
        Assert.Equal(1, suitable.Total);
    }

    [Fact]
    public async Task RecipeDetails_ListConflictsForTheReaderOnly()
    {
        var recipeId = await CreateRecipeAsync(Bob, "Chicken and rice", ChickenId, RiceId);
        await SetAsync(Alice, new List<string> { Poultry }, new List<int> { RiceId });

        var forAlice = (await _host.Recipes(Alice).GetById(recipeId, default)).Body();
        var forBob = (await _host.Recipes(Bob).GetById(recipeId, default)).Body();

        Assert.Equal(
            new[] { (RiceId, DietaryConflict.ExcludedFood), (ChickenId, DietaryConflict.ExcludedCategory) },
            forAlice.Conflicts.Select(c => (c.FoodId, c.Reason)).OrderBy(c => c.FoodId));
        Assert.Empty(forBob.Conflicts);
    }

    // --- Adding to a plan

    [Fact]
    public async Task AddItem_ExcludedCategoryIsRejectedWithTheConflict()
    {
        var (planId, mealId) = await CreateMealAsync(Alice);
        await SetAsync(Alice, new List<string> { Poultry });

        var result = await _host.Plans(Alice).AddItem(planId, mealId, new MealItemRequest(null, ChickenId, 150m), default);

        var conflict = Assert.Single(Conflicts(result).Conflicts);
        Assert.Equal((ChickenId, Poultry, DietaryConflict.ExcludedCategory), (conflict.FoodId, conflict.Category, conflict.Reason));
    }

    [Fact]
    public async Task AddItem_RecipeWithAnExcludedFoodIsRejected()
    {
        var recipeId = await CreateRecipeAsync(Bob, "Rice bowl", BeetsId, RiceId);
        var (planId, mealId) = await CreateMealAsync(Alice);
        await SetAsync(Alice, foodIds: new List<int> { RiceId });

        var result = await _host.Plans(Alice).AddItem(planId, mealId, new MealItemRequest(recipeId, null, 1m), default);

        var conflict = Assert.Single(Conflicts(result).Conflicts);
        Assert.Equal((RiceId, DietaryConflict.ExcludedFood), (conflict.FoodId, conflict.Reason));
    }

    [Fact]
    public async Task AddItem_RejectionChangesNothingInThePlan()
    {
        var (planId, mealId) = await CreateMealAsync(Alice);
        await SetAsync(Alice, new List<string> { Poultry });
        await using var before = _host.Db();
        var events = await before.OutboxMessages.CountAsync();

        await _host.Plans(Alice).AddItem(planId, mealId, new MealItemRequest(null, ChickenId, 150m), default);

        var plan = (await _host.Plans(Alice).GetById(planId, default)).Body();
        Assert.Equal(2, plan.Version);
        Assert.Empty(Assert.Single(plan.Meals).Items);
        await using var after = _host.Db();
        Assert.Equal(events, await after.OutboxMessages.CountAsync());
    }

    [Fact]
    public async Task AddItem_IgnorePreferencesAddsItAnyway()
    {
        var (planId, mealId) = await CreateMealAsync(Alice);
        await SetAsync(Alice, new List<string> { Poultry });

        var result = await _host.Plans(Alice).AddItem(
            planId, mealId, new MealItemRequest(null, ChickenId, 150m, IgnorePreferences: true), default);

        Assert.Equal(201, result.Status());
    }

    [Fact]
    public async Task AddItem_AllowedFoodAndOtherUsersPreferencesDoNotBlock()
    {
        var (planId, mealId) = await CreateMealAsync(Alice);
        await SetAsync(Alice, new List<string> { Poultry });
        await SetAsync(Bob, foodIds: new List<int> { BeetsId });

        var result = await _host.Plans(Alice).AddItem(planId, mealId, new MealItemRequest(null, BeetsId, 150m), default);

        Assert.Equal(201, result.Status());
    }
}
