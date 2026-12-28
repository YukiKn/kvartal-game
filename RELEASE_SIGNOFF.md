# Kvartal Game · рішення щодо RC1

**NO-GO для відкритого запуску · 28.12.2026**

Відповідальний за перевірку — Codex, роль Release Manager. Прямий відкат на поточний live SHA несумісний із новим healthCheckPath. Немає підтвердження staging, актуального npm audit, Gitleaks, CI та відновлення робочої копії. Публікацію й зміни конфігурації не виконували.

## Що саме перевірено

| Критерій | Статус | Доказ і спосіб повторення |
|---|---|---|
| Базовий HEAD | PASS | `git rev-parse HEAD` перед комітом, GitHub API для main і Render list_deploys дали `1890fcffdec0c7f42c235f94b01ff4b6675f0ab3`. Live-деплой `dep-dcoqae49v7es73druutg`. |
| Склад RC1 | PASS | Гілка `release/2026-12-28-rc1`. Дерево Git до додавання двох релізних документів — `7fa65336ca3de974fb252826e8e91d30ab150f5b`. Повторний експорт індексу й побайтове порівняння 234 файлів з каталогом перевірки дали 0 розбіжностей. `git diff --cached --check` без помилок. |
| Звіти | PASS | Зіставлено [аудит](RELEASE_AUDIT.md), [безпеку](SECURITY_AUDIT.md), [QA](QA_REPORT.md), [продуктивність](PERFORMANCE_REPORT.md), [навантаження](LOAD_TEST_REPORT.md), [PostgreSQL](POSTGRES_REPORT.md), [відновлення](DEPLOYMENT.md), [механіки](GAMEPLAY_AUDIT.md), [економіку](ECONOMY_REPORT.md), [чекліст](RELEASE_CHECKLIST.md), README й AGENTS. Старі результати позначено окремо. |

У коміті RC1 виконати `git rev-parse HEAD` і `git diff --name-only 7fa65336ca3de974fb252826e8e91d30ab150f5b HEAD`. Очікуються лише RELEASE_NOTES.md та RELEASE_SIGNOFF.md. Якщо проміжне дерево недоступне після клонування, у чистій копії зіставити SHA дерева без цих двох документів наведеною нижче командою.

```sh
node -e "const g=(...args)=>require('node:child_process').execFileSync('git',args).toString(); const rows=g('ls-tree','HEAD').split('\n').filter(x=>!x.endsWith('\tRELEASE_NOTES.md')&&!x.endsWith('\tRELEASE_SIGNOFF.md')); console.log(require('node:child_process').execFileSync('git',['mktree'],{input:rows.join('\n')}).toString())"
```

## Повторна локальна перевірка

Windows, Node 24.24.0, npm 11.21.3, Vite 7.3.8, PostgreSQL 18.7, Playwright 1.62.1, Chromium 161.0.8219.4. Чиста копія з індексу, без .env і production-змінних. Інструменти БД, тестового браузера й OpenSSL задавалися через PG_BIN, PLAYWRIGHT_PATH, CHROMIUM_PATH, OPENSSL_BIN. Команди npm на Windows виконані через npm.cmd. PASS обмежений зазначеним середовищем. FAIL означає невиконаний критерій. NOT VERIFIED означає відсутність достатніх даних.

| Критерій | Статус | Доказ і команда |
|---|---|---|
| Встановлення | PASS | `npm ci --include=dev --no-fund --no-audit` встановив 267 пакетів із кешу. Попередження npm про install scripts для @firebase/util, esbuild, protobufjs. |
| TypeScript і build без секретів | PASS | `npm run typecheck`, `npm run build` двічі. Основний index-BQtwD6ld.js 471,40 кБ, gzip 150,15 кБ. База після чистого встановлення і тієї ж збірки 467,62 і 148,88 кБ. Ліміт Vite не змінювали. |
| Регресії | PASS | `npm test` двічі 142/142, 0 пропущених, 0 скасованих. 44,53 і 47,76 с. Зокрема D01–D04, D06, D07 у межах тестових сценаріїв. Див. tests/security.test.ts, tests/socket.test.ts, tests/socketLimits.test.ts. |
| PostgreSQL та повтор команд | PASS | `npm run test:postgres` пройшов 10 груп, включно з імпортом, конфліктом, двома вкладками, конкурентними гравцями, зупинкою до і після COMMIT до ACK, повтором без подвійної виплати, результатом «Дурня», покером, блекджеком і рулеткою. |
| Локальна копія і відновлення | PASS | Та сама команда, tests/postgres/run.mjs та verify.sql. Після аварійного перезапуску пройдено WAL recovery. pg_dump і перевірка 846 мс, 43 781 байт. pg_restore в окрему БД 855 мс, з читанням 1389 мс. Звірено 18 таблиць, 59 записів, торгівлю, аукціон, дедлайни та повтори. Час малої синтетичної копії не визначає production RTO. |
| Браузерний шлях | PASS | `npm run test:ux` — 6/6, 108 станів. 390×844, 768×1024, 1440×900, темна тема й світла зі зменшеним рухом. Два гравці, реєстрація, відмова до підтвердження, запрошення, хід, аукціон, обмін, reconnect, завершення виходом, повторне лобі та шість мініігор. Модель Firebase, контрольований кидок. |
| Меню й повернення | PASS | `node performance/browser.mjs` та `node performance/room.mjs` пройшли 390 і 1440 px після додавання підтримки CHROMIUM_PATH. Без цього параметра Playwright шукав відсутню ревізію 1234. |
| D08 | PASS | `npm run test:ux` перевірив перемикання. Додаткова перевірка Chromium на 390 px у двох чистих контекстах з colorScheme light і dark показала початкову темну тему. Вибір світлої відобразився у другій вкладці та після перезавантаження. README виправлено. |
| Health та відмови | PASS | `node --test tests/health.test.ts` — 3/3. `node tests/postgres/release.mjs` — live і ready 200. Під блокуванням таблиці ready 503 через 2014 мс при бюджеті 2 с, live 200. Після розблокування й розриву вільного підключення ready 200. Без конфігурації Firebase live 200, ready 503. |
| TLS і перезапуск локально | PASS | `node tests/postgres/release.mjs` — локальний сертифікат із SAN 127.0.0.1, перевірка довіри, TLS 1.3 у pg_stat_ssl для застосунку. Лобі не змінилося після перезапуску. Один проміжний прогін збігся з перебудовою dist і втратив index.html. Додано обробку раннього виходу процесу й повторено на стабільній збірці. |
| Залежності локально | PASS | `npm ls --all --json` завершився кодом 0. В усіх 343 записах пакетів lockfile є URL registry.npmjs.org через HTTPS та поле integrity SHA-512. |
| Доступність перевірки npm | FAIL | `npm audit --package-lock-only --include=dev --audit-level=high --json` та `npm audit --omit=dev --audit-level=high` не отримали advisory через ENOTFOUND registry.npmjs.org. |
| Відсутність high/critical · U05 | NOT VERIFIED | Повторити обидві команди з доступом до реєстру. Вимагати успішного завершення та перевірити install scripts на Linux з Node 24.22.1. |
| Локальний пошук секретів | PASS | `python tests/release/scan.py dist` — 10 правил, індекс, усі локальні Git refs і 104 файли збірки. Два початкові збіги були виразом автозаповнення new-password / current-password у вихідному коді та збірці. Після уточнення правила 0 збігів. |
| Обов’язковий Gitleaks | NOT VERIFIED | `gitleaks git --redact=100 --no-banner --log-opts="HEAD" .`. Gitleaks і Docker відсутні. Перевірити повну історію в Secret scan. Локальні шаблони мають обмежене покриття. |

## Відкат і зовнішні умови

| Критерій | Статус | Доказ, команда або дія для приймання |
|---|---|---|
| Попередній сервер на схемі RC1 | PASS | Окремо зібрано `git archive 1890fcf` після розпакування і npm ci. `node tests/postgres/release.mjs ../rc-base` перевірив запуск обох версій по черзі, TLS, /api/info та незмінність тестового лобі. Повна сумісність активних ігор з попереднім кодом не встановлена. |
| Прямий відкат після зміни healthCheckPath | FAIL | Та сама команда завершилась кодом 1. У 1890fcf `GET /health/ready` дає 404 HTML. Повернення RC1 дає 200 ready. Додано блокування несумісної цілі в тесті та процедуру в розділі 6 DEPLOYMENT.md. Потрібна сумісна резервна збірка, яка проходить цю команду і репетицію на staging. |
| Конфігурація Render · R01/R02 | FAIL | Render get_service показав один Free-процес, main, autoDeploy=yes, trigger=commit, порожній healthCheckPath. У render.yaml запропоновано checksPass і /health/ready. Звірити після окремого погодження. Push у main може запустити деплой. |
| CI та правила main | NOT VERIFIED | Переглянуто .github/workflows/ci.yml. Додано TLS і smoke на 390 та 1440 px. Після дозволеної публікації перевірити `gh run list --commit <SHA>`, `gh run view <ID>`, три успішні jobs і блокування негативного тесту на ізольованій гілці. |
| Ізольований staging | NOT VERIFIED | Render list_workspaces, list_services із includePreviews, list_projects та list_postgres_instances. Видно лише kvartal-lobby-game-ua і жодної керованої Render БД. Зовнішня БД можлива. Окремий стенд не ідентифіковано. |
| Firebase, сесії · U01/R03 | NOT VERIFIED | На окремому домені пройти реальне підтвердження листом, повторний лист, Google OAuth, скасування, logout, reset і блокування акаунта. У двох вкладках виміряти час відкликання HTTP і Socket.IO, погодити межу. |
| PostgreSQL TLS на staging | NOT VERIFIED | `SELECT ssl, version, cipher FROM pg_stat_ssl WHERE pid=pg_backend_pid()` через реальне підключення застосунку. Звірити ім’я сервера та довіру CA. Окремий сеанс psql не засвідчує TLS пулу гри. |
| Рестарт, підключення, ротація · D01/D02/U03/R04 | NOT VERIFIED | На staging перевірити дві кімнати, розрив вільного з’єднання, ротацію з двома сесіями, права власника, відмову старим паролем, перезапуск, дедлайни та єдину виплату. Звірити `curl -fsS "$BASE_URL/health/ready"` і /health/live, профіль, стару вкладку й reconnect. |
| Робочі копії та відкат · U02 | NOT VERIFIED | Власник БД має підтвердити вік і захист копії, виконати розділи 5–6 DEPLOYMENT.md на ізольованій цілі, зафіксувати останній підтверджений хід, RPO/RTO та відповідального. Не перезаписувати робочу БД. Відновлені сесії перевірити на відкликання. |
| Фізичні пристрої · U04 | NOT VERIFIED | iOS Safari і Android Chrome, обидві орієнтації, клавіатура, шість ігор, фон, зміна мережі та повернення без дублювання ходу. |
| Місткість · R06 | NOT VERIFIED | За LOAD_TEST_REPORT попередній локальний тест на 100 учасниках тривав 902 с, p95 138,96 мс, p99 233,22 мс, RSS до 282,79 МіБ, CPU близько 0,31 ядра. На еквіваленті 0,15 CPU і 512 МіБ повторити `npm run test:load -- all 0 3`, потім годину на прийнятному рівні. Зафіксувати ціль, холодний старт і затримки таймерів за чеклістом. |
| Статус акаунта · D05, P2 | FAIL | `git grep -n 'response.ok ? response.json()' -- src/App.tsx`. Обробка /api/auth/me досі зводить помилку до user=null. Потрібні явна помилка й повторна синхронізація після 503 → 200 або документоване прийняття ризику. |
| Політика зберігання · R05 | NOT VERIFIED | Узгодити строки для лобі, історії, сесій і повідомлень за POSTGRES_REPORT.md, спершу отримати підрахунок без видалення. |

## Умови перегляду рішення

1. Підготувати сумісний резервний артефакт і підтвердити відновлення копії та перехід між версіями на ізольованому стенді. При ризику пошкодження даних призупинити записи та зберегти знімок.
2. Закрити P1 за [чеклістом](RELEASE_CHECKLIST.md), отримати докази CI, advisory, Gitleaks, Firebase, TLS, мобільних перевірок і місткості на тому самому SHA. Для залишкових P2 зафіксувати рішення, власника й строк.
3. Після виправлень повторити перевірки й видати нове рішення. Для production потрібен окремий дозвіл. Нинішній статус його не надає.
