using System.Text.Json;
using System.Text.Json.Serialization;
using MealPlanningService.Entities;
using MealPlanningService.Services;

namespace MealPlanningService.Messaging;

// Events for the Analytics service. The format is agreed in services/analytics-service/EVENTS.md.
// An update carries the whole current plan, not only the change, so a repeated event does no harm,
// and consumers drop events whose version is not newer than the one they already have.
public static class PlanEvents
{
    public const string Updated = "meal-plan.updated";
    public const string Deleted = "meal-plan.deleted";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false) }
    };

    // Expects the meals and their items to be loaded.
    public static OutboxMessage ForUpdatedPlan(MealPlan plan, DateTimeOffset now) => New(
        Updated,
        new MealPlanUpdatedEvent(
            plan.Id,
            plan.OwnerUserId,
            plan.PlanDate,
            plan.Version,
            plan.Meals
                .OrderBy(m => m.MealType)
                .Select(m => new PlanMealEvent(
                    m.MealType,
                    m.Items
                        .Select(i => new PlanItemEvent(i.Name, NutritionFacts.ForItem(i).Rounded(), i.ConsumedAt is not null))
                        .ToList()))
                .ToList()),
        now);

    public static OutboxMessage ForDeletedPlan(MealPlan plan, DateTimeOffset now) => New(
        Deleted,
        new MealPlanDeletedEvent(plan.Id, plan.OwnerUserId, plan.PlanDate, plan.Version),
        now);

    private static OutboxMessage New<T>(string eventType, T payload, DateTimeOffset now) => new()
    {
        EventType = eventType,
        Payload = JsonSerializer.Serialize(payload, JsonOptions),
        CreatedAt = now
    };
}

public sealed record MealPlanUpdatedEvent(
    Guid PlanId,
    Guid UserId,
    DateOnly PlanDate,
    int Version,
    IReadOnlyList<PlanMealEvent> Meals);

public sealed record PlanMealEvent(MealType MealType, IReadOnlyList<PlanItemEvent> Items);

public sealed record PlanItemEvent(string Name, NutritionFacts Planned, bool Consumed);

public sealed record MealPlanDeletedEvent(Guid PlanId, Guid UserId, DateOnly PlanDate, int Version);
