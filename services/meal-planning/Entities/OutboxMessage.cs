namespace MealPlanningService.Entities;

// An event waiting to be sent to RabbitMQ. It is saved in the same transaction as the change it describes,
// so a change is never lost, even when RabbitMQ is down at that moment. OutboxPublisher sends it later.
public class OutboxMessage
{
    public long Id { get; set; }

    // Also used as the RabbitMQ routing key, for example "meal-plan.updated".
    public string EventType { get; set; } = string.Empty;

    public string Payload { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? PublishedAt { get; set; }
}
