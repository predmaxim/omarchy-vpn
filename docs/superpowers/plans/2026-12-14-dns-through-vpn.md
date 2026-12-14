# DNS через VPN — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Пока VPN включён, зарубежные имена разрешаются через DoH Quad9 внутри VPN, а русские — напрямую через
Яндекс. Встроенная в sing-tun настройка resolved для `Meta` начинает работать.

**Architecture:** Правило polkit пускает `mihomo@<user>.service` настраивать DNS только у интерфейса `Meta`. Тогда
вызовы `resolvectl` из sing-tun (`domain Meta ~.`, `dns Meta 198.18.0.2`) проходят. `buildConfig` получает
явные серверы вместо `system`, иначе DNS зациклится.

**Tech Stack:** QML/JS (`Model.js`, `.pragma library`), JS-правило polkit, node `test.js`.

**Spec:** `docs/superpowers/specs/2026-12-14-dns-through-vpn-design.md`

## Global Constraints

- Агент не перезапускает mihomo, не вызывает `vpn-ctl apply` и не меняет настройки виджета (память
  `no-mihomo-restart-from-agent`). Живая проверка — только у пользователя.
- В `dns` нигде нет `system`: иначе петля resolved → `Meta` → mihomo → `127.0.0.53`.
- Зарубежный сервер: `https://9.9.9.9/dns-query#VPN`. Прямой для России: `77.88.8.8`. Прямой без страны:
  `9.9.9.9`.
- polkit: действия `org.freedesktop.resolve1.{set-dns-servers,set-domains,set-default-route,revert}`, только
  `subject.system_unit == "mihomo@" + subject.user + ".service"` и `action.lookup("interface") == "Meta"`.
- Тесты запускать под лимитом памяти:
  `systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=0 -- node test.js`.
- Документация меняется в том же коммите, что и код. Push не делать.

## Review Focus

1. Правило polkit не должно открыть больше, чем DNS у `Meta`: чужой юнит, чужой пользователь в имени юнита,
   другой интерфейс, другое действие resolve1 (`set-dnssec`, `set-llmnr`) — отказ. Тест в задаче 1.
2. Страна «нет»: в политике нет geosite и суффиксов, прямой резолвер `9.9.9.9`, конфиг валиден. Тест в
   задаче 2.
3. Домены «всегда напрямую» разрешаются прямым резолвером. «Всегда через VPN» в политику не попадают: их держит
   глобальный Quad9 `9.9.9.9:9953` от vpn-guard. Тест в задаче 2.
4. Старое правило перезапуска (`manage-units` для `mihomo@<user>` и `vpn-guard@<user>`) работает как прежде. Тест
   в задаче 1.
5. Пустой `directDomains` не даёт пустых ключей в `nameserver-policy`. Покрыто тестом с `country: ""` и
   `defaults`.

---

### Task 1: правило polkit для DNS у `Meta`

**Files:**
- Modify: `systemd/50-mihomo-restart.rules`
- Test: `test.js` (новый блок в конце)
- Docs: `README.md:52` (абзац про `50-mihomo-restart.rules`)

**Interfaces:**
- Produces: файл правил, который в node выполняется как
  `new Function("polkit", src)(fakePolkit)`, где `fakePolkit = { Result: { YES: "yes" }, addRule(fn) }`.

- [ ] **Step 1: тест.** Загрузить `systemd/50-mihomo-restart.rules`, собрать правила через поддельный `polkit`.
  `check(id, details, subject)` возвращает первый не-`undefined` результат правил.
  `action = { id, lookup: k => details[k] }`, сервис:
  `{ user: "u", system_unit: "mihomo@u.service", local: false, active: false }`.
  - Каждое из четырёх действий с `{ interface: "Meta" }` даёт `"yes"`.
  - `set-domains` с `{ interface: "wlp0s20f3" }` даёт `undefined`.
  - `system_unit: "evil.service"` даёт `undefined`. `system_unit: "mihomo@root.service"` при `user: "u"` даёт
    `undefined`.
  - `org.freedesktop.resolve1.set-dnssec` с `Meta` даёт `undefined`.
  - Старое правило: `org.freedesktop.systemd1.manage-units`, `{ unit: "mihomo@u.service", verb: "restart" }`,
    `{ user: "u", local: true, active: true }` даёт `"yes"`. С `verb: "stop"` — `undefined`.
- [ ] **Step 2:** запустить `node test.js` под лимитом. Ожидание: падает на действиях resolve1.
- [ ] **Step 3:** второй `polkit.addRule` в том же файле. Список действий, проверка юнита и интерфейса — из Global
  Constraints. Шапку файла поправить: правило DNS даёт sing-tun в mihomo (`resolvectl` при поднятии TUN)
  направить DNS в mihomo, и только для `Meta`.
- [ ] **Step 4:** `node test.js` под лимитом. Ожидание: PASS (вывода нет, код 0).
- [ ] **Step 5:** README:52 — добавить, что правило ещё пускает `mihomo@<you>` настраивать DNS своего TUN `Meta`
  в resolved, и больше ничего. Коммит: `feat(polkit): mihomo may set DNS of its Meta link`.

### Task 2: явные DNS-серверы в `buildConfig`

**Files:**
- Modify: `Model.js:11-12` (`COUNTRIES.ru.dns`), `Model.js:512` (блок `dns`), комментарий у `tun`
- Test: `test.js:150` (замена `assert.deepStrictEqual(cfg.dns, …)`) и блок рядом с `country: ""` (`:170`)
- Docs: `README.md:20`, `:123`; `~/omarchy-dotfiles/docs/rules.md` §4 (строка про `tun.dns-mode`, :98);
  `~/omarchy-dotfiles/docs/changelog.md`

**Interfaces:**
- Consumes: ничего из задачи 1.
- Produces: `COUNTRIES.ru.dns = ["77.88.8.8"]`. `buildConfig(state).dns` — объект ниже.

- [ ] **Step 1: тест** (`cs`: страна `ru`, `directDomains: ["github.com"]`, `proxyDomains: ["kinopoisk.ru"]`):

```js
assert.deepStrictEqual(cfg.dns, { enable: true,
  nameserver: ["https://9.9.9.9/dns-query#VPN"],
  "proxy-server-nameserver": ["77.88.8.8"],
  "nameserver-policy": { "geosite:category-ru": ["77.88.8.8"], "+.ru": ["77.88.8.8"], "+.su": ["77.88.8.8"],
    "+.xn--p1ai": ["77.88.8.8"], "+.github.com": ["77.88.8.8"] } })
assert.ok(!JSON.stringify(cfg.dns).includes("system"))
```

  Рядом с `country: ""`:

```js
assert.deepStrictEqual(cfg.dns["nameserver-policy"], { "+.github.com": ["9.9.9.9"] })
assert.deepStrictEqual(cfg.dns["proxy-server-nameserver"], ["9.9.9.9"])
```

  И `M.buildConfig(M.patch(M.defaults("k"), { country: "" })).dns["nameserver-policy"]` равно `{}`.
- [ ] **Step 2:** `node test.js` под лимитом. Ожидание: падает на `cfg.dns`.
- [ ] **Step 3:** реализовать в `buildConfig`. `var direct = country ? country.dns : ["9.9.9.9"]`. Политика:
  geosite и суффиксы страны, затем `state.directDomains` — ключ `"+." + d`, значение `direct`. Комментарии в
  коде:
  - почему не `system` — петля через `127.0.0.53`;
  - почему `#VPN` — DoH только внутри туннеля;
  - `tun`: `dns-mode` пуст, на Linux это `hijack`, sing-tun ставит `Meta` в resolved через `resolvectl`, нужно
    правило polkit из `systemd/`;
  - `shortcut: xray резолвит адреса своих серверов через систему, то есть через VPN; сейчас все адреса — IP;
    подписка с доменами — направить их на direct`.
- [ ] **Step 4:** `node test.js` под лимитом. Ожидание: PASS.
- [ ] **Step 5:** документация.
  - README:20 — убрать «the router, nearer, usually wins». Вместо этого: пока VPN включён, остальные имена
    разрешает mihomo, а этот сервер точнее его `~.`.
  - README:123 — переписать: пока VPN включён, resolved отправляет имена в `Meta`; mihomo отвечает так:
    - страна и «всегда напрямую» — прямым резолвером;
    - остальное — DoH Quad9 через VPN;
    - VPN выключен или mihomo перезапускается — снова роутер.
  - README Install: правило polkit нужно и для DNS. После `git pull` его нужно поставить заново, а затем
    `vpn-ctl apply`.
  - `rules.md` §4: запись про `tun.dns-mode` исправить — пустой на Linux равен `hijack`; петлю снимают явные
    серверы; ссылка на спеку.
  - `changelog.md`: запись за 2026-12-14.

  Коммиты: плагин — `feat(dns): resolve through mihomo, DoH over VPN, country names direct`; dotfiles —
  отдельно.

### Task 3: живая проверка (пользователь)

Шаги — из спеки, раздел «Проверка вживую». После того как пользователь перезапустил mihomo, агент сам читает
`resolvectl status Meta`, повторяет `o-o.myaddr` десять раз и проверяет `resolvectl query -t AAAA google.com`:
AAAA не должно быть.
