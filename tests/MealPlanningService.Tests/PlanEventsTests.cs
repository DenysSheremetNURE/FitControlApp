using System.Text.Json;
using MealPlanningService.DTOs;
using MealPlanningService.Entities;
using MealPlanningService.Messaging;
using Microsoft.EntityFrameworkCore;
using static MealPlanningService.Tests.TestHost;

namespace MealPlanningService.Tests;

// Events go to the outbox table in the same save as the change. These tests read the outbox, not RabbitMQ.
public class PlanEventsTests
{
    private static readonly DateOnly Day = new(2026, 11, 5);

    private readonly TestHost _host = new();

    private async Task<List<OutboxMessage>> OutboxAsync()
    {
        await using var db = _host.Db();
        return await db.OutboxMessages.OrderBy(m => m.Id).ToListAsync();
    }

    private static JsonElement Json(OutboxMessage message) => JsonDocument.Parse(message.Payload).RootElement;

    private async Task<Guid> CreatePlanAsync() =>
        (await _host.Plans(Alice).Create(new MealPlanRequest(Day), default)).Body().Id;

    [Fact]
    public async Task CreatingAPlanAddsAnUpdatedEvent()
    {
        var planId = await CreatePlanAsync();

        var message = Assert.Single(await OutboxAsync());
        Assert.Equal(PlanEvents.Updated, message.EventType);
        Assert.Null(message.PublishedAt);

        var json = Json(message);
        Assert.Equal(planId.ToString(), json.GetProperty("planId").GetString());
        Assert.Equal(Alice.ToString(), json.GetProperty("userId").GetString());
        Assert.Equal("2026-11-05", json.GetProperty("planDate").GetString());
        Assert.Equal(1, json.GetProperty("version").GetInt32());
        Assert.Equal(0, json.GetProperty("meals").GetArrayLength());
    }

    [Fact]
    public async Task UpdatedEventCarriesTheWholePlanInTheAgreedFormat()
    {
        var planId = await CreatePlanAsync();
        var meal = (await _host.Plans(Alice).AddMeal(planId, new MealRequest(MealType.Lunch), default)).Body();
        var item = (await _host.Plans(Alice).AddItem(planId, meal.Id, new MealItemRequest(null, BeetsId, 150m), default)).Body();
        await _host.Plans(Alice).Consume(planId, meal.Id, item.Id, default);

        var json = Json((await OutboxAsync()).Last());
        Assert.Equal(4, json.GetProperty("version").GetInt32());

        var lunch = Assert.Single(json.GetProperty("meals").EnumerateArray());
        Assert.Equal("lunch", lunch.GetProperty("mealType").GetString());

        // 150 g of beets: 43 kcal, 1.61 g protein, 0.17 g fat and 9.56 g carbs per 100 g.
        var beets = Assert.Single(lunch.GetProperty("items").EnumerateArray());
        Assert.Equal("Beets, raw", beets.GetProperty("name").GetString());
        Assert.True(beets.GetProperty("consumed").GetBoolean());

        var planned = beets.GetProperty("planned");
        Assert.Equal(64.5m, planned.GetProperty("kcal").GetDecimal());
        Assert.Equal(2.42m, planned.GetProperty("proteinG").GetDecimal());
        Assert.Equal(0.26m, planned.GetProperty("fatG").GetDecimal());
        Assert.Equal(14.34m, planned.GetProperty("carbsG").GetDecimal());
    }

    [Fact]
    public async Task EveryChangeAddsOneEventWithTheNewVersion()
    {
        var planId = await CreatePlanAsync();
        var plans = _host.Plans(Alice);
        var meal = (await plans.AddMeal(planId, new MealRequest(MealType.Dinner), default)).Body();
        var item = (await _host.Plans(Alice).AddItem(planId, meal.Id, new MealItemRequest(null, RiceId, 80m), default)).Body();
        await _host.Plans(Alice).UpdateItem(planId, meal.Id, item.Id, new MealItemAmountRequest(100m), default);
        await _host.Plans(Alice).Consume(planId, meal.Id, item.Id, default);
        await _host.Plans(Alice).Unconsume(planId, meal.Id, item.Id, default);
        await _host.Plans(Alice).DeleteItem(planId, meal.Id, item.Id, default);
        await _host.Plans(Alice).DeleteMeal(planId, meal.Id, default);
        await _host.Plans(Alice).Update(planId, new MealPlanRequest(Day.AddDays(1)), default);

        var versions = (await OutboxAsync()).Select(m => Json(m).GetProperty("version").GetInt32()).ToList();

        Assert.Equal(Enumerable.Range(1, 9), versions);
    }

    [Fact]
    public async Task DeletingAPlanAddsADeletedEventWithItsLastVersion()
    {
        var planId = await CreatePlanAsync();
        await _host.Plans(Alice).AddMeal(planId, new MealRequest(MealType.Snack), default);

        await _host.Plans(Alice).Delete(planId, default);

        var message = (await OutboxAsync()).Last();
        Assert.Equal(PlanEvents.Deleted, message.EventType);

        var json = Json(message);
        Assert.Equal(planId.ToString(), json.GetProperty("planId").GetString());
        Assert.Equal(Alice.ToString(), json.GetProperty("userId").GetString());
        Assert.Equal("2026-11-05", json.GetProperty("planDate").GetString());
        Assert.Equal(2, json.GetProperty("version").GetInt32());
        Assert.False(json.TryGetProperty("meals", out _));
    }

    [Fact]
    public async Task RequestsThatChangeNothingAddNoEvents()
    {
        var planId = await CreatePlanAsync();
        var meal = (await _host.Plans(Alice).AddMeal(planId, new MealRequest(MealType.Lunch), default)).Body();
        var item = (await _host.Plans(Alice).AddItem(planId, meal.Id, new MealItemRequest(null, BeetsId, 100m), default)).Body();
        await _host.Plans(Alice).Consume(planId, meal.Id, item.Id, default);
        var before = (await OutboxAsync()).Count;

        await _host.Plans(Alice).Consume(planId, meal.Id, item.Id, default);
        await _host.Plans(Alice).Update(planId, new MealPlanRequest(Day), default);
        await _host.Plans(Alice).Create(new MealPlanRequest(Day), default);
        await _host.Plans(Alice).AddMeal(planId, new MealRequest(MealType.Lunch), default);
        await _host.Plans(Alice).AddItem(planId, meal.Id, new MealItemRequest(null, 999, 100m), default);
        await _host.Plans(Bob).Delete(planId, default);

        Assert.Equal(before, (await OutboxAsync()).Count);
    }

    [Fact]
    public async Task RecipeChangesAddNoEvents()
    {
        var request = new RecipeRequest("Bowl", null, null, 2, new List<RecipeIngredientRequest> { new(BeetsId, 200m) });
        var recipe = (await _host.Recipes(Alice).Create(request, default)).Body();
        await _host.Recipes(Alice).Delete(recipe.Id, default);

        Assert.Empty(await OutboxAsync());
    }
}
