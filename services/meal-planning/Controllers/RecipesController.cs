using System.ComponentModel.DataAnnotations;
using MealPlanningService.Data;
using MealPlanningService.DTOs;
using MealPlanningService.Entities;
using MealPlanningService.Extensions;
using MealPlanningService.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MealPlanningService.Controllers;

// Recipes form a shared catalog: every signed-in user can read them, only the author can change them.
[ApiController]
[Route("api/meals/recipes")]
public sealed class RecipesController : ControllerBase
{
    private readonly MealPlanningDbContext _dbContext;

    public RecipesController(MealPlanningDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<PagedResponse<RecipeSummaryResponse>>> Search(
        [FromQuery, MaxLength(100)] string? search,
        [FromQuery] bool mine = false,
        [FromQuery] bool suitable = false,
        [FromQuery, Range(0, 100000)] decimal? maxKcalPerServing = null,
        [FromQuery, Range(1, 100)] int limit = 20,
        [FromQuery, Range(0, int.MaxValue)] int offset = 0,
        CancellationToken cancellationToken = default)
    {
        var userId = User.GetUserId();

        var rules = await DietaryRules.LoadAsync(_dbContext, userId, cancellationToken);

        var query = _dbContext.Recipes.AsNoTracking();
        foreach (var word in LikeSearch.Words(search))
        {
            var pattern = $"%{word}%";
            query = query.Where(r => EF.Functions.ILike(r.Title, pattern, LikeSearch.Escape));
        }

        if (mine)
        {
            query = query.Where(r => r.OwnerUserId == userId);
        }

        // Only recipes without ingredients the user's dietary preferences exclude.
        if (suitable)
        {
            query = rules.Filter(query);
        }

        if (maxKcalPerServing is { } maxKcal)
        {
            query = query.Where(r =>
                r.Ingredients.Sum(i => i.Food.KcalPer100G * i.AmountG / 100m) / r.Servings <= maxKcal);
        }

        var total = await query.CountAsync(cancellationToken);

        var recipes = await query
            .Include(r => r.Ingredients)
            .ThenInclude(i => i.Food)
            .OrderBy(r => r.Title)
            .ThenBy(r => r.Id)
            .Skip(offset)
            .Take(limit)
            .ToListAsync(cancellationToken);

        var items = recipes
            .Select(r => new RecipeSummaryResponse(
                r.Id,
                r.Title,
                r.Description,
                r.Servings,
                r.OwnerUserId == userId,
                (NutritionFacts.ForRecipe(r) / r.Servings).Rounded(),
                rules.Check(r.Ingredients.Select(i => i.Food)).Count == 0))
            .ToList();

        return Ok(new PagedResponse<RecipeSummaryResponse>(items, total, limit, offset));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<RecipeResponse>> GetById(Guid id, CancellationToken cancellationToken)
    {
        var recipe = await _dbContext.Recipes.AsNoTracking()
            .Include(r => r.Ingredients)
            .ThenInclude(i => i.Food)
            .FirstOrDefaultAsync(r => r.Id == id, cancellationToken);

        return recipe is null ? NotFound() : Ok(await ToResponseAsync(recipe, cancellationToken));
    }

    [HttpPost]
    public async Task<ActionResult<RecipeResponse>> Create(
        [FromBody] RecipeRequest request,
        CancellationToken cancellationToken)
    {
        var foods = await LoadFoodsAsync(request, cancellationToken);
        if (foods is null)
        {
            return ValidationProblem(ModelState);
        }

        var now = DateTimeOffset.UtcNow;
        var recipe = new Recipe
        {
            OwnerUserId = User.GetUserId(),
            CreatedAt = now
        };
        Apply(recipe, request, foods, now);

        _dbContext.Recipes.Add(recipe);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return CreatedAtAction(nameof(GetById), new { id = recipe.Id }, await ToResponseAsync(recipe, cancellationToken));
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<RecipeResponse>> Update(
        Guid id,
        [FromBody] RecipeRequest request,
        CancellationToken cancellationToken)
    {
        var recipe = await _dbContext.Recipes
            .Include(r => r.Ingredients)
            .FirstOrDefaultAsync(r => r.Id == id, cancellationToken);

        if (recipe is null)
        {
            return NotFound();
        }

        if (recipe.OwnerUserId != User.GetUserId())
        {
            return Forbid();
        }

        var foods = await LoadFoodsAsync(request, cancellationToken);
        if (foods is null)
        {
            return ValidationProblem(ModelState);
        }

        Apply(recipe, request, foods, DateTimeOffset.UtcNow);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(await ToResponseAsync(recipe, cancellationToken));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        var recipe = await _dbContext.Recipes.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);

        if (recipe is null)
        {
            return NotFound();
        }

        if (recipe.OwnerUserId != User.GetUserId())
        {
            return Forbid();
        }

        _dbContext.Recipes.Remove(recipe);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    // Returns null and records a model error when the request refers to a food that does not exist.
    private async Task<Dictionary<int, Food>?> LoadFoodsAsync(
        RecipeRequest request,
        CancellationToken cancellationToken)
    {
        var foodIds = request.Ingredients.Select(i => i.FoodId).Distinct().ToList();

        var foods = await _dbContext.Foods
            .Where(f => foodIds.Contains(f.Id))
            .ToDictionaryAsync(f => f.Id, cancellationToken);

        var unknown = foodIds.Where(id => !foods.ContainsKey(id)).ToList();
        if (unknown.Count > 0)
        {
            ModelState.AddModelError(nameof(RecipeRequest.Ingredients), $"Unknown food ids: {string.Join(", ", unknown)}.");
            return null;
        }

        return foods;
    }

    private static void Apply(Recipe recipe, RecipeRequest request, Dictionary<int, Food> foods, DateTimeOffset now)
    {
        recipe.Title = request.Title.Trim();
        recipe.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        recipe.Instructions = string.IsNullOrWhiteSpace(request.Instructions) ? null : request.Instructions.Trim();
        recipe.Servings = request.Servings;
        recipe.UpdatedAt = now;

        recipe.Ingredients.Clear();
        recipe.Ingredients.AddRange(request.Ingredients.Select(i => new RecipeIngredient
        {
            Food = foods[i.FoodId],
            AmountG = i.AmountG
        }));
    }

    // Conflicts list the ingredients that the signed-in user's dietary preferences exclude.
    private async Task<RecipeResponse> ToResponseAsync(Recipe recipe, CancellationToken cancellationToken)
    {
        var total = NutritionFacts.ForRecipe(recipe);
        var rules = await DietaryRules.LoadAsync(_dbContext, User.GetUserId(), cancellationToken);

        return new RecipeResponse(
            recipe.Id,
            recipe.Title,
            recipe.Description,
            recipe.Instructions,
            recipe.Servings,
            recipe.OwnerUserId == User.GetUserId(),
            recipe.CreatedAt,
            recipe.UpdatedAt,
            recipe.Ingredients
                .Select(i => new RecipeIngredientResponse(
                    i.FoodId,
                    i.Food.Name,
                    i.AmountG,
                    NutritionFacts.ForFood(i.Food, i.AmountG).Rounded()))
                .ToList(),
            total.Rounded(),
            (total / recipe.Servings).Rounded(),
            rules.Check(recipe.Ingredients.Select(i => i.Food)));
    }
}
