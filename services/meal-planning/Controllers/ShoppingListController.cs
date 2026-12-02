using MealPlanningService.Data;
using MealPlanningService.DTOs;
using MealPlanningService.Extensions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;

namespace MealPlanningService.Controllers;

// What to buy for the user's meal plans in a date range: foods are summed in grams,
// recipes are expanded into their ingredients scaled by the planned servings.
[ApiController]
[Route("api/meals/shopping-list")]
public sealed class ShoppingListController : ControllerBase
{
    private const int MaxDays = 31;

    private readonly MealPlanningDbContext _dbContext;

    public ShoppingListController(MealPlanningDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<ShoppingListResponse>> Get(
        [FromQuery, BindRequired] DateOnly from,
        [FromQuery, BindRequired] DateOnly to,
        [FromQuery] bool includeConsumed = false,
        CancellationToken cancellationToken = default)
    {
        if (to < from)
        {
            ModelState.AddModelError(nameof(to), "'to' must not be before 'from'.");
        }
        else if (to.DayNumber - from.DayNumber >= MaxDays)
        {
            ModelState.AddModelError(nameof(to), $"The period can be at most {MaxDays} days.");
        }
        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        var userId = User.GetUserId();

        var items = await _dbContext.MealPlans.AsNoTracking()
            .Where(p => p.OwnerUserId == userId && p.PlanDate >= from && p.PlanDate <= to)
            .SelectMany(p => p.Meals.SelectMany(m => m.Items))
            .Where(i => includeConsumed || i.ConsumedAt == null)
            .Select(i => new { i.FoodId, i.RecipeId, i.Name, i.Amount })
            .ToListAsync(cancellationToken);

        var recipeIds = items.Where(i => i.RecipeId != null).Select(i => i.RecipeId!.Value).Distinct().ToList();
        var recipes = await _dbContext.Recipes.AsNoTracking()
            .Where(r => recipeIds.Contains(r.Id))
            .Select(r => new
            {
                r.Id,
                r.Servings,
                Ingredients = r.Ingredients.Select(x => new { x.FoodId, x.AmountG }).ToList(),
            })
            .ToDictionaryAsync(r => r.Id, cancellationToken);

        // foodId -> (grams, names of plan items it comes from)
        var totals = new Dictionary<int, (decimal Grams, SortedSet<string> UsedIn)>();
        var missingRecipes = new SortedSet<string>();

        void Add(int foodId, decimal grams, string usedIn)
        {
            if (!totals.TryGetValue(foodId, out var entry))
            {
                entry = (0m, new SortedSet<string>());
            }
            entry.UsedIn.Add(usedIn);
            totals[foodId] = (entry.Grams + grams, entry.UsedIn);
        }

        foreach (var item in items)
        {
            if (item.FoodId is { } foodId)
            {
                Add(foodId, item.Amount, item.Name);
            }
            else if (item.RecipeId is { } recipeId && recipes.TryGetValue(recipeId, out var recipe) && recipe.Servings > 0)
            {
                foreach (var ingredient in recipe.Ingredients)
                {
                    Add(ingredient.FoodId, ingredient.AmountG / recipe.Servings * item.Amount, item.Name);
                }
            }
            else
            {
                missingRecipes.Add(item.Name);
            }
        }

        var foodIds = totals.Keys.ToList();
        var foods = await _dbContext.Foods.AsNoTracking()
            .Where(f => foodIds.Contains(f.Id))
            .Select(f => new { f.Id, f.Name, f.Category })
            .ToListAsync(cancellationToken);

        var categories = foods
            .GroupBy(f => f.Category)
            .OrderBy(g => g.Key)
            .Select(g => new ShoppingListCategory(
                g.Key,
                g.OrderBy(f => f.Name)
                    .Select(f => new ShoppingListItem(
                        f.Id,
                        f.Name,
                        Math.Round(totals[f.Id].Grams, 0, MidpointRounding.AwayFromZero),
                        totals[f.Id].UsedIn.ToList()))
                    .ToList()))
            .ToList();

        return Ok(new ShoppingListResponse(from, to, includeConsumed, foods.Count, categories, missingRecipes.ToList()));
    }
}
