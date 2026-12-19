using System.Text;
using MealPlanningService.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RabbitMQ.Client;
using RabbitMQ.Client.Exceptions;

namespace MealPlanningService.Messaging;

// Sends saved events to RabbitMQ in the order they were made and marks each one as sent after the broker confirms it.
// If the broker is down, or no queue is bound to receive an event yet, the event stays in the outbox and is retried.
// So an event can be delivered twice but is never lost; consumers ignore events with a version they already have.
// Replicas send their batches in parallel, so a later version of a plan can arrive first; the consumer then
// ignores the earlier one, and the stored state is still the latest.
public sealed class OutboxPublisher : BackgroundService
{
    private const int BatchSize = 50;
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(5);

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly RabbitMqOptions _options;
    private readonly ILogger<OutboxPublisher> _logger;

    public OutboxPublisher(
        IServiceScopeFactory scopeFactory,
        IOptions<RabbitMqOptions> options,
        ILogger<OutboxPublisher> logger)
    {
        _scopeFactory = scopeFactory;
        _options = options.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var factory = new ConnectionFactory
        {
            HostName = _options.Host!,
            Port = _options.Port,
            UserName = _options.User,
            Password = _options.Password,
            ClientProvidedName = "meal-planning-service",
            // Reconnecting is done by the loop below, so the client does not need to do it as well.
            AutomaticRecoveryEnabled = false
        };

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var connection = await factory.CreateConnectionAsync(stoppingToken);
                await using var channel = await connection.CreateChannelAsync(
                    new CreateChannelOptions(publisherConfirmationsEnabled: true, publisherConfirmationTrackingEnabled: true),
                    stoppingToken);

                await channel.ExchangeDeclareAsync(
                    _options.Exchange, ExchangeType.Topic, durable: true, cancellationToken: stoppingToken);

                _logger.LogInformation("Connected to RabbitMQ, publishing events to exchange {Exchange}.", _options.Exchange);

                while (!stoppingToken.IsCancellationRequested)
                {
                    if (await PublishBatchAsync(channel, stoppingToken) < BatchSize)
                    {
                        await Task.Delay(PollInterval, stoppingToken);
                    }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (PublishException ex) when (ex.IsReturn)
            {
                _logger.LogWarning("No queue is bound for an event yet. Retrying in {Delay}.", RetryDelay);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not publish events to RabbitMQ. Retrying in {Delay}.", RetryDelay);
            }

            try
            {
                await Task.Delay(RetryDelay, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }

    // Returns how many events were sent.
    private async Task<int> PublishBatchAsync(IChannel channel, CancellationToken cancellationToken)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<MealPlanningDbContext>();

        // With several replicas each one locks its own batch and skips rows another replica holds,
        // so an event is not sent by two replicas at once. The lock lasts until the batch is committed.
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        var messages = await db.OutboxMessages
            .FromSql($"""
                SELECT * FROM "OutboxMessages"
                WHERE "PublishedAt" IS NULL
                ORDER BY "Id"
                LIMIT {BatchSize}
                FOR UPDATE SKIP LOCKED
                """)
            .ToListAsync(cancellationToken);

        foreach (var message in messages)
        {
            var properties = new BasicProperties
            {
                ContentType = "application/json",
                DeliveryMode = DeliveryModes.Persistent,
                MessageId = message.Id.ToString(),
                Type = message.EventType,
                Timestamp = new AmqpTimestamp(message.CreatedAt.ToUnixTimeSeconds())
            };

            // Mandatory, so an event that no queue would receive comes back as an error instead of being dropped.
            await channel.BasicPublishAsync(
                _options.Exchange,
                message.EventType,
                mandatory: true,
                basicProperties: properties,
                body: Encoding.UTF8.GetBytes(message.Payload),
                cancellationToken: cancellationToken);

            message.PublishedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(cancellationToken);

            _logger.LogInformation("Published {EventType} #{Id}.", message.EventType, message.Id);
        }

        await transaction.CommitAsync(cancellationToken);
        return messages.Count;
    }
}
