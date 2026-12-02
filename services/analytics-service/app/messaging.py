import asyncio
import logging

import aio_pika

from app.plan_events import PLAN_DELETED, PLAN_UPDATED, safe_handle_message

log = logging.getLogger("analytics.messaging")

EXCHANGE = "fitcontrol.events"
QUEUE = "analytics.meal-plans"
RETRY_SECONDS = 5


async def on_message(message: aio_pika.abc.AbstractIncomingMessage) -> None:
    async with message.process(requeue=True):
        await safe_handle_message(message.routing_key, message.body)


async def consume_forever(url: str) -> None:
    while True:
        try:
            connection = await aio_pika.connect_robust(url)
            async with connection:
                channel = await connection.channel()
                await channel.set_qos(prefetch_count=1)

                exchange = await channel.declare_exchange(EXCHANGE, aio_pika.ExchangeType.TOPIC, durable=True)
                queue = await channel.declare_queue(QUEUE, durable=True)
                for routing_key in (PLAN_UPDATED, PLAN_DELETED):
                    await queue.bind(exchange, routing_key)

                await queue.consume(on_message)
                log.info("Слухаю чергу %s (exchange %s)", QUEUE, EXCHANGE)
                await asyncio.Future()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("RabbitMQ недоступний, нова спроба через %s с", RETRY_SECONDS)
            await asyncio.sleep(RETRY_SECONDS)
