namespace MealPlanningService.Messaging;

public sealed class RabbitMqOptions
{
    public const string SectionName = "RabbitMq";

    // Events are not sent when the host is not set, for example when the service runs without RabbitMQ.
    public string? Host { get; set; }
    public int Port { get; set; } = 5672;
    public string User { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Exchange { get; set; } = "fitcontrol.events";
}
