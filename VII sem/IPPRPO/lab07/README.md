```
mvn clean verify
java -jar target/lab07-1.0.jar --config config/dev.properties --check-config
java -jar target/lab07-1.0.jar --config config/test.properties --check-config
$env:CINEMA_CANCELLATION_KEY = "demo-secret"
java -jar target/lab07-1.0.jar --config config/dev.properties --check-cancellation-key
java -jar target/lab07-1.0.jar --config config/dev.properties
http://localhost:8081/api/reserve?seat=4&customer=John
http://localhost:8081/api/cancel?seat=1&key=demo-secret
```

## 1. Конфигурационные файлы

Настройки находятся вне исходного кода и JAR:

- `config/dev.properties` — 3 места в зале, удержание брони 2 минуты;
- `config/test.properties` — 5 мест в зале, удержание брони 10 минут.

Обязательные параметры:

```properties
cinema.hall.capacity=3
cinema.reservation.hold-minutes=2
```

Вместимость и время удержания должны быть целыми числами больше нуля. Если файл отсутствует, параметр не задан или значение неверное, приложение завершает работу с понятной ошибкой.

## 2. Сборка и проверка конфигураций

```powershell
mvn clean verify
java -jar target/lab07-1.0.jar --config config/dev.properties --check-config
java -jar target/lab07-1.0.jar --config config/test.properties --check-config
```

Параметр `--config` выбирает внешний файл. Если его не указать, приложение использует путь из переменной окружения `CINEMA_CONFIG`; если и она не задана — `config/dev.properties`.

## 3. Подтверждение независимости JAR от конфигурации

Соберите JAR один раз и сохраните его контрольную сумму:

```powershell
Get-FileHash target/lab07-1.0.jar
java -jar target/lab07-1.0.jar --config config/dev.properties --check-config
java -jar target/lab07-1.0.jar --config config/test.properties --check-config
Get-FileHash target/lab07-1.0.jar
```

Контрольная сумма должна остаться одинаковой, а вывод проверки должен отличаться: для `dev` — 3 места и 2 минуты, для `test` — 5 мест и 10 минут.

## 4. Запуск приложения и бронирование

В первом окне PowerShell задайте фиктивный секрет и запустите приложение:

```powershell
$env:CINEMA_CANCELLATION_KEY = "demo-secret"
java -jar target/lab07-1.0.jar --config config/dev.properties
```

Сервер работает на порту `8081`. Во втором окне PowerShell выполните бронирования для профиля `dev`:

```powershell
Invoke-WebRequest "http://localhost:8081/api/reserve?seat=1&customer=Anna"
Invoke-WebRequest "http://localhost:8081/api/reserve?seat=2&customer=Peter"
Invoke-WebRequest "http://localhost:8081/api/reserve?seat=3&customer=Maria"
Invoke-WebRequest "http://localhost:8081/api/reserve?seat=4&customer=John"
```

Первые три запроса успешны. Четвёртый отклоняется, потому что в `dev`-конфигурации всего 3 места. Бронь освобождается после времени из `cinema.reservation.hold-minutes`, когда выполняется следующая операция бронирования или отмены.

## 5. Отмена бронирования с секретом

Секрет хранится не в коде и не в `.properties`, а в переменной окружения `CINEMA_CANCELLATION_KEY`. Для отмены брони передайте тот же тестовый ключ:

```powershell
Invoke-WebRequest "http://localhost:8081/api/cancel?seat=1&key=demo-secret"
```

С неверным ключом отмена запрещается:

```powershell
Invoke-WebRequest "http://localhost:8081/api/cancel?seat=2&key=wrong-key"
```

Проверить, что приложение получает секрет, не выводя его значение, можно так:

```powershell
$env:CINEMA_CANCELLATION_KEY = "demo-secret"
java -jar target/lab07-1.0.jar --config config/dev.properties --check-cancellation-key
```

`demo-secret` — только фиктивное значение для локальной демонстрации.

## 6. Негативная проверка конфигурации

Временно укажите в `config/dev.properties` недопустимое значение:

```properties
cinema.hall.capacity=0
```

Затем выполните:

```powershell
java -jar target/lab07-1.0.jar --config config/dev.properties --check-config
```

Приложение завершится с ошибкой о том, что вместимость должна быть больше нуля. После проверки восстановите исходное значение `3`.

## 7. Jenkins

1. Создайте в Jenkins Credential типа **Secret text** с ID `cinema-cancellation-key` и фиктивным значением.
2. Убедитесь, что JDK 21 и Maven в Jenkins настроены; Maven должен называться `Maven`.
3. Создайте Pipeline Job, использующую `Jenkinsfile` из репозитория.
4. Запустите Job и выберите параметр `ENVIRONMENT`: `dev` или `test`.

Pipeline собирает JAR, проверяет выбранный внешний файл и получает секрет только внутри `withCredentials`. Значение секрета не находится в Git и не выводится в Console Output.

## 8. Git

Перед отправкой проверьте состояние проекта:

```powershell
git status
git add .
git commit -m "Add configuration management"
git push
```

Не добавляйте в Git `target/`, `.idea/`, `.env`, локальные файлы с секретами или `config/local.properties`.
