# Події планів харчування (Meal Planning → Analytics)

Analytics Service слухає зміни планів харчування через RabbitMQ і на їх основі будує звіт
`GET /analytics/reports/plan-adherence` (наскільки користувач дотримується своїх планів).

## Куди надсилати

| Параметр | Значення |
|---|---|
| Exchange | `fitcontrol.events`, тип **topic**, `durable: true` |
| Routing key | `meal-plan.updated` або `meal-plan.deleted` |
| Тіло | JSON (UTF-8), `content-type: application/json` |
| Доставка | persistent (`DeliveryMode = 2`) |

Analytics сам створює свою чергу `analytics.meal-plans` і прив'язує її до exchange.
Від Meal Planning потрібно лише оголосити exchange і публікувати в нього.
Налаштування RabbitMQ для Meal Planning уже є в `docker-compose.blueprint.yml` (`RabbitMq__Host`, `RabbitMq__User`, ...).

## Коли надсилати

- **`meal-plan.updated`** — після кожного успішного збереження зміни плану: створення плану, зміна дати,
  додавання / видалення прийому їжі чи страви, зміна кількості, `consume` / `unconsume`.
  Тобто всюди, де викликається `Touch(plan)` або створюється план.
- **`meal-plan.deleted`** — після видалення плану.

Подія містить **повний поточний стан плану** (а не лише те, що змінилося).
Тому повтор або дублікат події нічого не ламає.

## `meal-plan.updated`

```json
{
  "planId": "3f2b8c1e-5d4a-4e1b-9c7f-2a6d8e0b1c3d",
  "userId": "d7353d03-4ed8-45a4-80c8-fcf4dca71dab",
  "planDate": "2026-11-29",
  "version": 5,
  "meals": [
    {
      "mealType": "breakfast",
      "items": [
        {
          "name": "Вівсянка з бананом",
          "planned": { "kcal": 420, "proteinG": 14, "fatG": 9, "carbsG": 70 },
          "consumed": true
        }
      ]
    }
  ]
}
```

| Поле | Звідки взяти в Meal Planning |
|---|---|
| `planId` | `MealPlan.Id` |
| `userId` | `MealPlan.OwnerUserId` (той самий `sub`, що в JWT) |
| `planDate` | `MealPlan.PlanDate` (`yyyy-MM-dd`) |
| `version` | `MealPlan.Version` **після** зміни |
| `meals[].mealType` | `Meal.MealType`: `breakfast`, `lunch`, `dinner`, `snack` |
| `items[].name` | `MealItem.Name` |
| `items[].planned` | `NutritionFacts.ForItem(item)`: поживність усієї порції, з урахуванням `Amount` |
| `items[].consumed` | `MealItem.ConsumedAt != null` |

## `meal-plan.deleted`

```json
{
  "planId": "3f2b8c1e-5d4a-4e1b-9c7f-2a6d8e0b1c3d",
  "userId": "d7353d03-4ed8-45a4-80c8-fcf4dca71dab",
  "planDate": "2026-11-29",
  "version": 5
}
```

`version` — останнє значення `MealPlan.Version` перед видаленням.

## Як Analytics обробляє події

- Analytics зберігає копію плану для звіту `plan-adherence`.
- Страви з `consumed: true` також потрапляють у звичайну статистику користувача
  (`stats/daily`, `stats/range`, звіти `progress` і `habits`) на дату плану.
  Якщо позначку «з'їдено» зняли або план видалили, страва зі статистики прибирається.
- Подія з `version`, меншою або рівною вже збереженій, **ігнорується**. Тому запізнілі повідомлення
  чи повторна доставка не повертають план у старий стан.
- Після `meal-plan.deleted` план зникає зі звітів, а старі `meal-plan.updated` для нього ігноруються.
- Некоректна подія (немає обов'язкового поля, неправильний тип прийому їжі, від'ємні калорії)
  записується в лог і відкидається, щоб не блокувати чергу.

## Приклад відправки (C#, RabbitMQ.Client 7)

```csharp
var factory = new ConnectionFactory { HostName = host, Port = port, UserName = user, Password = password };
await using var connection = await factory.CreateConnectionAsync();
await using var channel = await connection.CreateChannelAsync();
await channel.ExchangeDeclareAsync("fitcontrol.events", ExchangeType.Topic, durable: true);

var body = JsonSerializer.SerializeToUtf8Bytes(evt, jsonOptions); // camelCase, enum як рядок
var props = new BasicProperties { ContentType = "application/json", DeliveryMode = DeliveryModes.Persistent };
await channel.BasicPublishAsync("fitcontrol.events", "meal-plan.updated", mandatory: false, basicProperties: props, body: body);
```

На практиці з'єднання й канал варто створити один раз (singleton-сервіс), а не на кожну подію.

## Перевірка вручну, без Meal Planning

1. Відкрити панель RabbitMQ: http://localhost:15672 (логін і пароль — `RABBITMQ_USER` / `RABBITMQ_PASSWORD` з `.env`).
2. **Exchanges** → `fitcontrol.events` → **Publish message**.
3. Routing key: `meal-plan.updated`. Properties: `content_type` = `application/json`. Payload: JSON з прикладу вище
   (в `userId` вказати `sub` свого токена).
4. **Publish message**. У логах analytics з'явиться `meal-plan.updated: план ..., версія ... — збережено`.
5. `GET /analytics/reports/plan-adherence` покаже цей план.
