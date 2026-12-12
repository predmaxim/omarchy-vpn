.pragma library
// Interface text in other languages, keyed by the English text itself, so a
// string missing from a table shows in English. tr("Copied: %1", x) fills in
// %1, %2… after the lookup. Quickshell plugins get no .qm catalogues, so Qt's
// qsTr isn't used.
var TABLES = {
  ru: {
    "VPN service is not running": "Сервис VPN не запущен",
    "VPN: addresses are not protected — systemctl status vpn-guard@$USER": "VPN: адреса не защищены — systemctl status vpn-guard@$USER",
    "VPN: no subscriptions": "VPN: нет подписок",
    "VPN is off": "VPN выключен",
    "Off — agent traffic bypasses the gateway": "Выключен — трафик агентов идёт мимо шлюза",
    "VPN is off — agent traffic bypasses the gateway": "VPN выключен — трафик агентов идёт мимо шлюза",
    "no agents to intercept": "нет агентов для перехвата",
    "gateway unavailable, traffic is bypassing it": "шлюз недоступен, трафик идёт мимо",
    "gateway unavailable, agent LLM traffic is blocked": "шлюз недоступен, LLM-трафик агентов заблокирован",
    "host lists differ: routing in omarchy-vpn, decryption in the web interface": "списки хостов расходятся: маршрут — в omarchy-vpn, расшифровка — в интерфейсе",
    "Working": "Работает",
    "Working; findings in 24 hours: %1": "Работает; за сутки срабатываний: %1",
    "LLM firewall: settings changed (%1)": "LLM-файрвол: изменены настройки (%1)",
    "VPN: no servers in %1": "VPN: в %1 нет серверов",
    "VPN: no connection to %1": "VPN: нет связи с серверами %1",
    "VPN: %1 · %2 · %3 ms": "VPN: %1 · %2 · %3 мс", "VPN: %1 · %2 ms": "VPN: %1 · %2 мс",
    "Could not save VPN settings": "Не удалось сохранить настройки VPN",
    "VPN did not start with the new settings": "VPN не запустился с новыми настройками",
    "Going back to the previous ones": "Возвращаю прежние",
    "Fix %1 and apply it again": "Исправьте %1 и примените снова",
    "Could not restart the VPN service": "Не удалось перезапустить сервис VPN",
    "VPN is on": "VPN включён", "Check: systemctl status mihomo@%1": "Проверьте: systemctl status mihomo@%1",
    "Check the delay again": "Проверить отклик ещё раз",
    "Turn off": "Выключить", "Turn on": "Включить", "Settings": "Настройки", "Back": "Назад", "Subscriptions": "Подписки", "Rules": "Правила",
    "Delete %1?": "Удалить %1?", "Servers: %1": "Серверов: %1", "Delete": "Удалить", "Cancel": "Отмена",
    "No subscriptions yet: copy a link or a subscription URL and press “From clipboard”.":
      "Подписок пока нет: скопируйте ссылку или адрес подписки и нажмите «Из буфера».",
    "No link or subscription found": "Ссылка или подписка не найдена", "Already added": "Уже добавлена",
    "Added: %1": "Добавлена: %1", "Locations: %1": "Локаций: %1", "Auto (fastest)": "Авто (самая быстрая)",
    "Could not start Xray": "Не удалось запустить Xray", "See: journalctl --user -u mihomo-xray@%1": "Смотрите: journalctl --user -u mihomo-xray@%1", "No usable servers in %1": "В %1 нет подходящих серверов",
    "Could not download the subscription": "Не удалось скачать подписку",
    "No QR code found in the selected area": "В выделенной области нет QR-кода",
    "From clipboard": "Из буфера", "QR from screen": "QR с экрана",
    "Not a domain: %1": "Не домен: %1", "Domain…": "Домен…", "Direct: country": "Напрямую: страна",
    "Russia": "Россия", "Don't use": "Не использовать", "Block ads": "Блокировать рекламу",
    "Switch to a working subscription": "Переключаться на рабочую подписку",
    "Route": "Маршрут", "Always through VPN": "Всегда через VPN", "Always direct": "Всегда напрямую",
    "Russian sites go direct": "Сайты России — напрямую", "No country selected": "Страна не выбрана",
    "ads are blocked": "реклама блокируется", "ads are not blocked": "реклама не блокируется",
    "Switches to a working subscription on failure": "При сбое переключается на рабочую подписку",
    "Subscription changes only manually": "Подписка меняется только вручную",
    "%1 domain": "%1 домен", "%1 domains": ["%1 домен", "%1 домена", "%1 доменов"],
    "%1 network": "%1 сеть", "%1 networks": ["%1 сеть", "%1 сети", "%1 сетей"],
    "%1 and %2": "%1 и %2", "Empty": "Пусто",
    "LLM firewall": "LLM-файрвол", "Intercept agent traffic": "Перехватывать трафик агентов",
    "When the gateway fails": "При сбое шлюза", "Let through": "Пропускать", "Cut off": "Обрывать",
    "Open interface": "Открыть интерфейс", "Agents": "Агенты",
    "Domain, IP or network…": "Домен, IP или сеть…", "only VPN": "только VPN",
    "A domain's DNS goes through the VPN too. IPs and networks are only reachable through the VPN: while it is down, they are cut off.":
      "DNS доменов — тоже через VPN. IP и сети — только через VPN: пока он лежит, они недоступны.",
    "Not a domain, an IP or a network: %1": "Не домен, не IP и не сеть: %1",
    "A private network never goes through the VPN: %1": "Частная сеть через VPN не идёт: %1",
    "An IP or a network goes to ALWAYS THROUGH VPN": "IP и сети — в «ВСЕГДА ЧЕРЕЗ VPN»",
    "Could not hold ALWAYS THROUGH VPN": "Не удалось применить «ВСЕГДА ЧЕРЕЗ VPN»",
    "Check: systemctl status vpn-guard@%1": "Проверьте: systemctl status vpn-guard@%1",
    "ADD SUBSCRIPTION": "ДОБАВИТЬ ПОДПИСКУ",
    "VPN did not start": "VPN не запустился", "VPN settings file is damaged": "Файл настроек VPN повреждён",
    "Fix or delete %1": "Исправьте или удалите %1", "See: journalctl -u mihomo@%1": "Смотрите: journalctl -u mihomo@%1"
  }
}

// Text follows LC_MESSAGES, overridden by LC_ALL and defaulting to LANG, as
// the system splits it. env is name -> value (Quickshell.env in QML).
function textLanguage(env) {
  var names = ["LC_ALL", "LC_MESSAGES", "LANG"]
  for (var i = 0; i < names.length; i++) {
    var v = String(env(names[i]) || "").split(".")[0].split("@")[0]
    if (v && v !== "C" && v !== "POSIX") {
      var l = v.slice(0, 2).toLowerCase()
      return TABLES[l] ? l : "en"
    }
  }
  return "en"
}

function translator(lang) {
  var table = TABLES[lang] || {}
  return function(text) {
    var out = Object.prototype.hasOwnProperty.call(table, text) ? table[text] : text
    if (Array.isArray(out)) {
      var n = Math.abs(Number(arguments[1])) % 100, d = n % 10
      out = out[d === 1 && n !== 11 ? 0 : d >= 2 && d <= 4 && (n < 12 || n > 14) ? 1 : 2]
    }
    for (var i = 1; i < arguments.length; i++) out = out.split("%" + i).join(String(arguments[i]))
    return out
  }
}
