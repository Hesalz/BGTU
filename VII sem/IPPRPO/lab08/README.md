```
mvn clean verify
java -jar target/lab08-1.0.jar --config config/dev.properties --check-config
java -jar target/lab08-1.0.jar --config config/test.properties --check-config
$env:CINEMA_CANCELLATION_KEY = "demo-secret"
java -jar target/lab08-1.0.jar --config config/dev.properties --check-cancellation-key
java -jar target/lab08-1.0.jar --config config/dev.properties
http://localhost:8081/api/reserve?seat=4&customer=John
http://localhost:8081/api/cancel?seat=1&key=demo-secret
```


# Лабораторная работа № 8 — автоматизированное развёртывание

**Вариант 2 — кинотеатр.** Pipeline собирает JAR, копирует его и выбранную конфигурацию в отдельный каталог, запускает приложение, выполняет smoke-проверку и восстанавливает предыдущую версию при неудаче.

## Структура развёртывания

После первого запуска Jenkins создаёт каталог:

```text
C:\\ProgramData\\Jenkins\\.jenkins\\deployments\\cinema-lab08
├── cinema.jar
├── cinema.pid
├── config\\app.properties
└── backup\\
    ├── cinema-previous.jar
    └── app-previous.properties
```

Это отдельный каталог: он не является каталогом проекта и не является Jenkins workspace. `cinema.jar` — собранный артефакт, а `app.properties` — отдельно скопированная внешняя конфигурация.

## Конфигурации

- `config/dev.properties`: вместимость 3 места, удержание 2 минуты;
- `config/test.properties`: вместимость 5 мест, удержание 10 минут.

Параметр Jenkins `ENVIRONMENT` выбирает, какой из этих файлов станет `config/app.properties` в каталоге развёртывания.

## Локальная сборка

```powershell
mvn clean verify
java -jar target/lab08-1.0.jar --config config/dev.properties --check-config
java -jar target/lab08-1.0.jar --config config/test.properties --check-config
```

## Jenkins: первоначальная настройка

1. Убедитесь, что в Jenkins настроены JDK 21 и Maven с именем `Maven`.
2. Создайте Credential типа **Secret text** с ID `cinema-cancellation-key` и фиктивным значением, например `demo-secret`.
3. Создайте Pipeline Job, которая получает `Jenkinsfile` из Git-репозитория.
4. Запустите Job через **Build with Parameters** и выберите `ENVIRONMENT`: `dev` или `test`.

При SCM-запуске, если Jenkins ещё не зарегистрировал параметр, Pipeline использует `dev` как безопасное значение по умолчанию.

## Что выполняет Pipeline

1. **Select Environment** — выбирает `dev` или `test`.
2. **Build** — компилирует исходный код.
3. **Static Analysis** — запускает Checkstyle.
4. **Test** — запускает JUnit-тесты.
5. **Package** — создаёт исполняемый `target/lab08-1.0.jar`.
6. **Configuration Check** — проверяет выбранный внешний файл до развёртывания.
7. **Cancellation Credential Check** — подтверждает наличие секрета без печати его значения.
8. **Deploy** — сохраняет текущие JAR и конфигурацию в `backup`, затем копирует новый JAR и выбранный `.properties` отдельно.
9. **Run and Verify** — запускает приложение из каталога развёртывания внутри `withCredentials`, поэтому Java получает `CINEMA_CANCELLATION_KEY` только от Jenkins, и выполняет smoke-проверку.

Если Build, Static Analysis, Test или проверка конфигурации завершаются ошибкой, Deploy не выполняется. Если ошибка возникла после Deploy, Pipeline останавливает новую версию, восстанавливает файлы из `backup` и запускает предыдущую версию.

## Smoke-проверка

Pipeline обращается к работающему приложению на `http://localhost:8081` и проверяет:

- `/api/config` возвращает вместимость и время удержания выбранного окружения;
- можно забронировать ровно столько мест, сколько указано в конфигурации;
- следующая попытка бронирования отклоняется.

Endpoint `/api/config` добавлен только для проверки развернутого приложения:

```text
capacity=3; hold-minutes=2
```

## Демонстрация для защиты

1. Запустите Pipeline с `dev`. В Console Output покажите этапы Deploy и Run and Verify, а в каталоге развёртывания — `cinema.jar` и `config/app.properties`.
2. Запустите Pipeline с `test`. Покажите, что тот же JAR использует `capacity=5; hold-minutes=10`.
3. Сравните контрольную сумму JAR до и после смены только окружения: она не меняется из-за выбора `dev` или `test`.
4. Для проверки ошибки конфигурации временно укажите в `config/dev.properties` значение `cinema.hall.capacity=0` и запустите Pipeline с `dev`.
5. Pipeline завершится ошибкой на Configuration Check и не заменит уже развёрнутую версию. После опыта восстановите значение `3`.
6. Для демонстрации отката после Deploy временно измените smoke-проверку так, чтобы она ожидала неверную конфигурацию. В Console Output появится `Previous version restored and started.` Затем отмените временное изменение.

## Git

```powershell
git status
git add .
git commit -m "Add automated deployment for lab 8"
git push
```

В Git не добавляются `target/`, `.idea/`, `.env`, `config/local.properties`, развёрнутый каталог и резервные копии.
