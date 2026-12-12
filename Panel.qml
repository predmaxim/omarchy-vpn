import QtQuick
import QtQuick.Controls as QQC
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model
import "I18n.js" as I18n

// VPN through mihomo (TUN). This widget owns every change: it writes
// ~/.config/mihomo (state.json, config.yaml, link files) and drives mihomo's
// API. Its window is a panel under the bar icon, like the stock Wi-Fi one.
Panel {
  id: root
  // Fixed status colours (FixedColors.qml): a theme's red can be any colour.
  readonly property QtObject fixedColors: FixedColors {}
  moduleName: "predmaxim.vpn"
  ipcTarget: "predmaxim.vpn"

  readonly property var tr: I18n.translator(I18n.textLanguage(function(name) { return Quickshell.env(name) }))
  readonly property var llmService: root.bar && root.bar.shell ? root.bar.shell.serviceFor("predmaxim.vpn") : null
  readonly property var llmFirewallView: vpn.saved.llmFirewall && root.llmService ? root.llmService.llmFirewallView : null
  // The window's text: the theme's. barForeground (the icon's) follows the
  // wallpaper on a transparent bar (dark on a light one) while the window stays dark.
  readonly property color fg: root.bar ? root.bar.foreground : Commons.Color.foreground
  readonly property color muted: Qt.darker(root.fg, 1.4)
  readonly property string fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
  // The globe (bar and window header) is orange between states, as
  // predmaxim.power's charging: the theme has no such role.
  // A change in the background (a location of a subscription not in use, a
  // fresh download) is no new connection: the globe stays as it is.
  readonly property bool connecting: Model.isConnecting(vpn.view, root.busy && !(root.pending && root.pending.options.background), root.retryAttempt)
  readonly property color orange: fixedColors.values.orange || "#e0823d"

  // Page: "subs" (main) or "rules" (settings, behind the header gear).
  property string tab: "subs"
  property string pendingId: ""
  // The subscription row under the keyboard/mouse cursor (subs page);
  // -2: the header, where headCol picks the status line (-1), the gear/Back (0) or the switch (1);
  // addRow (one past the last subscription): the two add buttons, addCol picks one.
  property int cursor: -1
  property int headCol: 0
  property int addCol: 0
  readonly property int addRow: vpn.saved.subscriptions.length
  // Rules page rows for the keyboard, in screen order; cursor indexes them there.
  readonly property var ruleRows: Model.settingsRows(vpn.saved)
  readonly property int blockIcon: Math.round(Style.font.iconLarge * 1.6)
  readonly property int settingsInset: Style.spacing.rowPaddingX + root.blockIcon
  onRuleRowsChanged: if (root.tab === "rules" && root.cursor >= root.ruleRows.length) root.cursor = root.ruleRows.length - 1
  signal focusFieldRequested(string list)
  function ruleAt(kind, list, value) {
    var r = root.tab === "rules" && root.cursor >= 0 ? root.ruleRows[root.cursor] : null
    return !!r && r.kind === kind && (list === undefined || r.list === list) && (value === undefined || r.value === value)
  }
  // The header's status line, while on or failing; a click on it re-checks,
  // and "…" stands in for the delay until the answer.
  property bool testing: false
  readonly property string statusText: vpn.view.kind === "on" || Model.isError(vpn.view)
    ? Model.tooltip(root.testing ? Model.patch(vpn.view, { delay: -1 }) : vpn.view, root.tr) : ""
  // The domain field being typed into: the key catcher steps aside for it.
  property Item editor: null
  property bool busy: false
  property var pending: null
  // Changes that arrived while another one was being written: they wait their turn.
  property var queue: []
  property int retryAttempt: 0
  // Xray subscriptions: id -> when the widget last downloaded each (ms).
  property var refreshedAt: ({})
  // A location dropdown is open: its popup has the keys.
  property bool locationsOpen: false

  // The plugin's own icon: the notification center shows -i, and "VPN" has no .desktop to look one up in.
  readonly property string notifyIcon: String(Qt.resolvedUrl("globe.svg")).replace(/^file:\/\//, "")

  function notify(summary, body) {
    Quickshell.execDetached(["omarchy-notification-send", "--app-name", "VPN", "-u", "normal", "-i", root.notifyIcon, summary, body || ""])
  }

  // Applies change(saved) -> next: writes its files; with `reload`, mihomo is
  // restarted on them, and a config it does not come up with rolls back. `after`
  // runs once everything went through. A change arriving while another is written
  // waits its turn and is computed from the state at its turn, so it never
  // undoes the one before. A broken state.json is never written over: it holds
  // the only copy of the subscription keys. options: { rollback, firstRun, background }.
  function commit(change, reload, after, options) {
    options = options || {}
    if (vpn.broken) {
      root.notify(root.tr("VPN settings file is damaged"), root.tr("Fix or delete %1", vpn.dir + "/state.json"))
      return
    }
    if (root.busy) { root.queue = root.queue.concat([[change, reload, after, options]]); return }
    var prev = vpn.saved
    var next = change(prev)
    root.busy = true
    root.pending = { next: next, prev: prev, reload: reload, after: after || null, options: options }
    var env = Model.writerEnv(next)
    if (options.firstRun) env.FIRST_RUN = "1"
    writer.environment = env
    writer.running = true
  }

  function written(code) {
    var p = root.pending
    if (code !== 0) { root.done(); root.notify(root.tr("Could not save VPN settings"), ""); return }
    // A first run may have found another widget's state.json: read the file back.
    if (p.options.firstRun) vpn.reread(); else vpn.saved = p.next
    // The guard re-reads its lists before mihomo restarts: a new address is shut out during the
    // restart too. Domains do without it (mihomo's rule alone), so only an installed guard gets them.
    var same = function(list) { return JSON.stringify(p.prev[list]) === JSON.stringify(p.next[list]) }
    if (!same("vpnAddresses") || !same("proxyDomains") && vpn.guardActive) guardReloader.running = true
    else root.startXray()
  }

  // A failed reload is no reason to stop: the rest of the change still goes in.
  function guardReloaded(code) {
    vpn.guardFailed = code !== 0
    if (code !== 0) root.notify(root.tr("Could not hold ALWAYS THROUGH VPN"), root.tr("Check: systemctl status vpn-guard@%1", Quickshell.env("USER")))
    vpn.checkGuard()
    root.startXray()
  }

  function startXray() {
    var p = root.pending
    var x = Model.xrayChanges(p.prev, p.next)
    if (!x.restart.length && !x.stop.length) { root.applied(); return }
    xrayctl.command = ["sh", "-c", xrayctl.script, "sh", x.restart.join(" "), x.stop.join(" ")]
    xrayctl.running = true
  }

  // Files written and Xray (re)started where its config changed: now mihomo.
  function applied() {
    var p = root.pending
    if (!p.reload || !vpn.apiUp) { root.done(); if (p.after) p.after(); return }
    vpn.quiet = true
    restarter.running = true
  }

  // A restart, not PUT /configs: a hot reload of the TUN at times leaves mihomo
  // unable to reach anything, direct or VPN, until the service restarts.
  function restarted(code) {
    if (code !== 0) { vpn.quiet = false; root.notify(root.tr("Could not restart the VPN service"), ""); root.done(); return }
    var p = root.pending
    root.waitUp(20, !!p.next.enabled && p.next.subscriptions.length > 0, function(up) {
      vpn.quiet = false
      if (up) { root.done(); if (p.after) p.after(); root.probe(); return }
      root.notify(root.tr("VPN did not start with the new settings"), root.tr("Going back to the previous ones"))
      root.busy = false
      root.pending = null
      // The rollback goes before anything queued.
      if (!p.options.rollback) root.commit(function() { return p.prev }, true, null, { rollback: true })
      else root.done()
    })
  }

  // Within `tries` seconds the API answers and, with `tun`, TUN is up -> done(true).
  // The API comes up about a second before TUN: asking once would see it off.
  function waitUp(tries, tun, done) {
    vpn.call("GET", "/configs", null, function(ok, configs) {
      if (ok && (!tun || (configs && configs.tun && configs.tun.enable))) done(true)
      else if (tries <= 1) done(false)
      else root.later(1000, function() { root.waitUp(tries - 1, tun, done) })
    })
  }

  function done() {
    root.busy = false
    root.pending = null
    if (!root.queue.length) return
    var next = root.queue[0]
    root.queue = root.queue.slice(1)
    Qt.callLater(function() { root.commit(next[0], next[1], next[2], next[3]) })
  }

  // fn after ms, one timer per call (several checks may be waiting at once).
  function later(ms, fn) {
    var timer = Qt.createQmlObject("import QtQuick; Timer {}", root)
    timer.interval = ms
    timer.triggered.connect(function() { timer.destroy(); fn() })
    timer.start()
  }

  // On: a config reload, not PATCH /configs — a runtime PATCH leaves
  // Hysteria2's QUIC socket unbound to the uplink, and its packets loop into
  // the tunnel. Off: PATCH — a reload leaves the "Meta" device behind, and the
  // next start then fails with "device or resource busy".
  function setEnabled(on) {
    var next = Model.setEnabled(vpn.saved, on)
    if (next.enabled === vpn.saved.enabled || root.busy) return
    if (!vpn.apiUp) { root.notify(root.tr("VPN service is not running"), ""); return }
    if (next.enabled) { root.commit(function(s) { return Model.setEnabled(s, true) }, true, root.checkStarted); return }
    vpn.call("PATCH", "/configs", { tun: { enable: false } }, function(ok) {
      if (!ok) { root.notify(root.tr("VPN service is not running"), ""); return }
      root.commit(function(s) { return Model.setEnabled(s, false) }, false, function() { vpn.poll() })
    })
  }

  // mihomo answers a reload with success even when TUN failed to start: look,
  // and if it is not up, say so and save "off" again.
  function checkStarted() {
    vpn.call("GET", "/configs", null, function(ok, configs) {
      if (ok && configs && configs.tun && configs.tun.enable) return
      root.notify(root.tr("VPN did not start"), root.tr("See: journalctl -u mihomo@%1", Quickshell.env("USER")))
      root.commit(function(s) { return Model.setEnabled(s, false) }, false, function() { vpn.poll() })
    })
  }

  function use(id) {
    var next = Model.useSubscription(vpn.saved, id)
    if (next === vpn.saved || root.busy) return
    // PUT alone doesn't hold: a group test (probe) makes mihomo drop a fallback's pick, and the
    // running config still has the old order. The restart puts the picked one first; the PUT
    // keeps mihomo's cached pick (restored on start) the same.
    vpn.call("PUT", "/proxies/VPN", { name: id }, function(ok) {
      if (ok) root.commit(function(s) { return Model.useSubscription(s, id) }, true)
    })
  }

  // Tests every subscription now: until its first check (a minute) mihomo's
  // fallback takes a dead subscription for live and stays on it. A new
  // connection starts the retries (and the orange icon) over.
  function probe() {
    root.retryAttempt = 0
    retryTimer.stop()
    root.testGroup("VPN", function() { vpn.poll() })
    vpn.poll()
  }

  function testGroup(group, done) {
    vpn.call("GET", "/group/" + group + "/delay?url=" + encodeURIComponent(Model.TEST_URL) + "&timeout=5000", null, done)
  }

  // The status line: test the current subscription's servers now (url-test
  // keeps the fastest) — or download it again when it has none.
  function retest() {
    if (root.testing || !root.statusText) return
    root.testing = true
    root.recheck(function() { root.testing = false; vpn.poll() })
  }

  function moveCursor(dy) {
    if (dy < 0 && root.cursor <= 0) { root.cursor = -2; return }
    // Subs: the rows, then the add buttons under them (addRow). Rules: ruleRows.
    var last = root.tab === "subs" ? root.addRow : root.ruleRows.length - 1
    root.cursor = Math.max(0, Math.min(last, root.cursor < 0 ? 0 : root.cursor + dy))
  }
  // ←/→ on a rules row changes its value; Enter does that too, focuses the
  // field, or deletes the domain.
  function ruleChange(dx) {
    var r = root.ruleRows[root.cursor]
    if (!r || Model.rowDimmed(r, vpn.saved)) return
    if (r.kind === "country") {
      var next = vpn.saved.country ? "" : "ru"
      root.commit(function(s) { return Model.patch(s, { country: next }) }, true, null)
    }
    else if (r.kind === "ads") root.commit(function(s) { return Model.patch(s, { blockAds: !s.blockAds }) }, true, null)
    else if (r.kind === "auto") root.commit(function(s) { return Model.patch(s, { autoSwitch: !s.autoSwitch }) }, true, null)
    else if (r.kind === "llm_enabled") root.toggleLlmFirewall()
    else if (r.kind === "llm_mode") root.setLlmMode(dx ? dx < 0 : !vpn.saved.llmFirewallFailOpen)
  }
  function ruleActivate() {
    var r = root.ruleRows[root.cursor]
    if (!r) return
    if (r.kind === "field") root.focusFieldRequested(r.list)
    else if (r.kind === "domain") root.removeDomain(r.list, r.value)
    else if (r.kind === "llm_ui") root.openLlmInterface()
    else root.ruleChange()
  }
  function toggleLlmFirewall() {
    if (!vpn.apiUp || root.busy) return
    root.commit(function(s) { return Model.patch(s, {llmFirewall: !s.llmFirewall}) }, true, null)
  }
  function setLlmMode(failOpen) {
    if (!vpn.apiUp || root.busy || !vpn.saved.llmFirewall || vpn.saved.llmFirewallFailOpen === failOpen) return
    root.commit(function(s) { return Model.patch(s, {llmFirewallFailOpen: failOpen}) }, true, null)
  }
  function openLlmInterface() {
    if (vpn.apiUp && !root.busy && vpn.saved.llmFirewall)
      Quickshell.execDetached(["xdg-open", "http://127.0.0.1:47081/"])
  }
  // Keep the rules row under the cursor in view (the page scrolls past 440).
  function showRuleRow(item) {
    var y = item.mapToItem(rulesColumn, 0, 0).y
    if (y < rulesTab.contentY) rulesTab.contentY = y
    else if (y + item.height > rulesTab.contentY + rulesTab.height) rulesTab.contentY = y + item.height - rulesTab.height
  }
  function removeDomain(list, domain) {
    root.commit(function(s) { return list === "vpnAddresses" ? Model.removeAddress(s, domain) : Model.removeDomain(s, list, domain) }, true, null)
  }
  function activateAdd() {
    if (root.addCol === 0) paste.running = true
    else root.scanQr()
  }
  function showPage(page) {
    root.tab = page
    root.headCol = 0
  }
  // Enter on the header: the status line, the gear/Back or the switch.
  function activateHeader() {
    if (root.headCol === -1) root.retest()
    else if (root.headCol === 1) root.setEnabled(!vpn.saved.enabled)
    else root.showPage(root.tab === "subs" ? "rules" : "subs")
  }

  function cursorId() {
    var sub = vpn.saved.subscriptions[root.cursor]
    return root.tab === "subs" && sub ? sub.id : ""
  }

  function askRemove(id) {
    if (!id || !vpn.apiUp || root.busy) return
    root.pendingId = id
    confirm.selectedIndex = 0   // never preselect the destructive button
    confirm.opened = true
  }

  // Esc step by step: dialog -> domain field (clear, then leave) -> panel.
  function back() {
    if (confirm.opened) { confirm.opened = false; return }
    if (root.editor) {
      if (root.editor.text !== "") root.editor.text = ""
      else keyCatcher.forceActiveFocus()
      return
    }
    if (root.tab === "rules") { root.showPage("subs"); return }
    root.close()
  }

  function remove(id) {
    root.commit(function(s) { return Model.removeSubscription(s, id) }, true, null)
  }

  // Pasted or scanned text -> a new subscription. A URL is downloaded once for
  // its name and to see it answers; links go straight in.
  function addText(text) {
    var found = Model.classify(text)
    if (!found) { root.notify(root.tr("No link or subscription found"), ""); return }
    if (found.kind === "links") { root.addSubscription(Model.linksSubscription(found.links)); return }
    fetcher.url = found.url
    fetcher.running = true
  }

  function addSubscription(sub) {
    if (Model.addSubscription(vpn.saved, sub).error) { root.notify(root.tr("Already added"), sub.name); return }
    if (sub.kind === "xray") root.refreshedAt[sub.id] = Date.now()   // just downloaded
    root.commit(function(s) { return Model.addSubscription(s, sub).state }, true, function() { root.verifyAdded(sub, 0) })
  }

  // mihomo loads a provider in the background: look for its servers three
  // times, 2 s apart; none — the subscription goes again.
  function verifyAdded(sub, attempt) {
    vpn.call("GET", "/providers/proxies/" + sub.id, null, function(ok, data) {
      var count = ok && data && data.proxies ? data.proxies.length : 0
      if (count > 0) {
        root.notify(root.tr("Added: %1", sub.name), sub.locations ? root.tr("Locations: %1", sub.locations.length) : root.tr("Servers: %1", count))
        return
      }
      if (attempt < 2) { root.later(2000, function() { root.verifyAdded(sub, attempt + 1) }); return }
      root.notify(root.tr("No usable servers in %1", sub.name), "")
      root.commit(function(s) { return Model.removeSubscription(s, sub.id) }, true, null)
    })
  }

  // A location of an xray subscription ("" — any, the fastest): Xray runs them
  // all, so only mihomo's file of the subscription changes — no restart.
  function setLocation(id, name) {
    if (Model.setLocation(vpn.saved, id, name) === vpn.saved || root.busy) return
    root.commit(function(s) { return Model.setLocation(s, id, name) }, false, function() { root.reloadProvider(id) },
      { background: id !== vpn.st.group })
  }

  // mihomo re-reads a file provider on PUT; then the subscription's servers are
  // tested (after a fresh download Xray takes a moment to listen again). The
  // subscription in use starts the retries over, like a new connection.
  function reloadProvider(id) {
    vpn.call("PUT", "/providers/proxies/" + id, null, function() {
      root.later(1000, function() { root.testGroup(id, id === vpn.st.group ? root.probe : function() { vpn.poll() }) })
    })
  }

  // Xray subscriptions: mihomo doesn't download them, so the widget does —
  // every profile-update-interval (an hour by default), one at a time. A failed
  // download waits its interval too.
  function refreshDue() {
    if (refresher.running) return
    var now = Date.now()
    var sub = vpn.saved.subscriptions.filter(function(s) {
      return s.kind === "xray" && now - (root.refreshedAt[s.id] || 0) >= s.interval * 1000 })[0]
    if (!sub) return
    root.refreshedAt[sub.id] = now
    refresher.subId = sub.id
    refresher.url = sub.url
    refresher.running = true
  }

  function refreshed(id, raw) {
    var locations = Model.xrayLocations(Model.splitResponse(raw).body)
    var sub = vpn.saved.subscriptions.filter(function(s) { return s.id === id })[0]
    if (!sub || !locations || JSON.stringify(locations) === JSON.stringify(sub.locations)) return
    root.commit(function(s) { return Model.setLocations(s, id, locations) }, false, function() { root.reloadProvider(id) },
      { background: id !== vpn.st.group })
  }

  // The panel hides first, or slurp would select over it.
  function scanQr() {
    root.close()
    qrDelay.start()
  }

  // A rules section's field: a domain; "always through VPN" also an IP or a network (vpnAddresses).
  function addDomain(list, text) {
    var add = function(s) { return Model.addRule(s, list, text) }
    var r = add(vpn.saved)
    if (r.error === "invalid") {
      root.notify(list === "proxyDomains" ? root.tr("Not a domain, an IP or a network: %1", text.trim()) : root.tr("Not a domain: %1", text.trim()), "")
      return false
    }
    if (r.error === "address") { root.notify(root.tr("Not a domain: %1", text.trim()), root.tr("An IP or a network goes to ALWAYS THROUGH VPN")); return false }
    if (r.error === "private") { root.notify(root.tr("A private network never goes through the VPN: %1", Model.normalizeAddress(text)), ""); return false }
    if (!r.error) root.commit(function(s) { return add(s).state }, true, null)
    return true
  }

  // Retries (spec "Повторы"): a dead current server — re-test its group; an
  // empty subscription — re-download it. 5 s, 15 s, 60 s, then every 5 min.
  function checkRetry() {
    var kind = vpn.linkView.kind
    if (kind !== "dead" && kind !== "nosrv") { root.retryAttempt = 0; retryTimer.stop(); return }
    if (!retryTimer.running) { retryTimer.interval = Model.retryDelay(root.retryAttempt); retryTimer.start() }
  }

  function retryNow() {
    root.retryAttempt++
    root.recheck(null)
  }

  // An empty subscription — download it again; otherwise — test its servers.
  function recheck(done) {
    var group = vpn.st.group
    if (!group) { if (done) done(); return }
    if (vpn.linkView.kind === "nosrv") vpn.call("PUT", "/providers/proxies/" + group, null, done)
    else root.testGroup(group, done)
  }

  Status {
    id: vpn
    onPolled: root.checkRetry()
    // First run: a state with a new API secret.
    // First run: a state with a new API secret (FIRST_RUN: unless another widget made one).
    onMissingChanged: if (missing) root.commit(function() { return Model.defaults(Model.randomSecret(Math.random)) }, false, null, { firstRun: true })
    // An empty secret would leave mihomo's API open to any local process: make one.
    onLoadedFile: if (!vpn.broken && !vpn.saved.secret) root.commit(function(s) { return Model.patch(s, { secret: Model.randomSecret(Math.random) }) }, true, null)
  }

  // polkit lets the user restart only their own mihomo@ unit (systemd/50-mihomo-restart.rules).
  Process {
    id: restarter
    command: ["systemctl", "--no-ask-password", "restart", "mihomo@" + Quickshell.env("USER") + ".service"]
    onExited: function(code) { root.restarted(code) }
  }

  // polkit lets the user only reload their own vpn-guard@ unit (systemd/50-mihomo-restart.rules).
  Process {
    id: guardReloader
    command: ["systemctl", "--no-ask-password", "reload", "vpn-guard@" + Quickshell.env("USER") + ".service"]
    onExited: function(code) { root.guardReloaded(code) }
  }

  Process {
    id: writer
    command: ["sh", "-c", Model.WRITE_SCRIPT, "sh", vpn.dir]
    onExited: function(code) { root.written(code) }
  }

  Timer { id: retryTimer; onTriggered: root.retryNow() }

  Timer { id: qrDelay; interval: 250; onTriggered: qr.running = true }

  // Xray of xray subscriptions: user units (systemd/mihomo-xray@.service), no
  // polkit. $1 — ids to (re)start, $2 — ids to stop; ids are [a-z0-9].
  Process {
    id: xrayctl
    readonly property string script: 'for id in $1; do systemctl --user enable -q "mihomo-xray@$id" && systemctl --user restart "mihomo-xray@$id" || r=1; done; ' +
      'for id in $2; do systemctl --user disable -q --now "mihomo-xray@$id"; done; exit ${r:-0}'
    onExited: function(code) {
      if (code !== 0) root.notify(root.tr("Could not start Xray"), root.tr("See: journalctl --user -u mihomo-xray@%1", xrayctl.command[4]))
      root.applied()
    }
  }

  // curl for a subscription URL. The URL goes through curl's --variable from
  // the environment: argv is readable by every user, and subscription URLs carry keys.
  component Fetcher: Process {
    property string url: ""
    readonly property alias text: fetched.text
    readonly property alias errors: fetchErrors.text
    environment: ({ VPN_URL: url })
    command: ["curl", "-sSL", "--max-time", "15", "--retry", "2", "--retry-delay", "3", "--retry-all-errors",
      "-D", "-", "--variable", "%VPN_URL", "--expand-url", "{{VPN_URL}}"]
    stdout: StdioCollector { id: fetched }
    stderr: StdioCollector { id: fetchErrors }
  }

  Fetcher {
    id: fetcher
    onExited: function(code) {
      if (code !== 0) root.notify(root.tr("Could not download the subscription"), fetcher.errors.trim())
      else root.addSubscription(Model.urlSubscription(fetcher.url, fetcher.text))
    }
  }

  Fetcher {
    id: refresher
    property string subId: ""
    onExited: function(code) { if (code === 0) root.refreshed(refresher.subId, refresher.text) }
  }

  Timer { interval: 60000; running: true; repeat: true; onTriggered: { root.refreshDue(); vpn.checkGuard() } }

  Process {
    id: paste
    command: ["wl-paste", "-n", "-t", "text/plain"]
    stdout: StdioCollector { id: pasted }
    onExited: function(code) { root.addText(code === 0 ? pasted.text : "") }
  }

  // Exit 2 — the selection was cancelled: nothing to say. slurp gets /dev/null:
  // with a pipe on stdin it waits there for ready-made boxes and never shows.
  Process {
    id: qr
    command: ["sh", "-c", 'g=$(slurp </dev/null) || exit 2; grim -g "$g" - | zbarimg -q --raw -']
    stdout: StdioCollector { id: scanned }
    onExited: function(code) {
      root.open()
      if (code === 0 && scanned.text.trim()) root.addText(scanned.text)
      else if (code !== 2) root.notify(root.tr("No QR code found in the selected area"), "")
    }
  }

  IpcHandler {
    target: "predmaxim.vpn-ctl"
    function power(): void { root.setEnabled(!vpn.saved.enabled) }
    function use(id: string): void { root.use(id) }
    function add(text: string): void { root.addText(text) }
    // Applies state.json edited by hand (LLM firewall lists, directPorts, directApps):
    // FileView has already re-read it (Status.qml), commit writes the files and restarts mihomo.
    function apply(): void { root.commit(function(s) { return s }, true, null) }
  }

  onOpenedChanged: if (opened) { root.showPage("subs"); vpn.poll() } else { confirm.opened = false; root.cursor = -1 }

  implicitWidth: icon.implicitWidth
  implicitHeight: icon.implicitHeight

  BarIconButton {
    id: icon
    bar: root.bar
    text: Model.glyph(vpn.view)
    tooltipText: Model.tooltip(vpn.view, root.tr)
    foreground: root.connecting ? root.orange : Model.isError(vpn.view) ? fixedColors.red : (vpn.view.kind === "on" ? root.barForeground : Qt.darker(root.barForeground, 1.4))
    onPressed: function(button) {
      if (button === Qt.RightButton && vpn.saved.subscriptions.length) root.setEnabled(!vpn.saved.enabled)
      else root.toggle()
    }
  }

  component SettingsBlock: BorderSurface {
    id: settingsBlock
    required property string block
    readonly property var info: Model.SETTINGS_BLOCKS.find(function(b) { return b.key === settingsBlock.block })
    default property alias rows: blockRows.data
    width: parent.width
    height: blockContent.implicitHeight + Style.spacing.sm * 2
    color: Style.normalFillFor(root.fg, Commons.Color.accent)
    borderSpec: Border.controlSpec("normal", root.fg, Commons.Color.accent)
    radius: Style.cornerRadius

    Column {
      id: blockContent
      x: Style.spacing.sm
      y: Style.spacing.sm
      width: parent.width - Style.spacing.sm * 2

      Item {
        width: parent.width
        height: blockHeading.implicitHeight + Style.spacing.lg * 2

        Text {
          x: Style.spacing.rowPaddingX
          width: root.blockIcon
          horizontalAlignment: Text.AlignHCenter
          anchors.verticalCenter: parent.verticalCenter
          text: settingsBlock.info.icon
          color: root.fg
          font.family: root.fontFamily
          font.pixelSize: Style.font.iconLarge
        }

        Column {
          id: blockHeading
          x: root.settingsInset
          width: parent.width - x - Style.spacing.rowPaddingX
          anchors.verticalCenter: parent.verticalCenter

          Text {
            width: parent.width
            textFormat: Text.PlainText
            text: root.tr(settingsBlock.info.title)
            color: root.fg
            font.family: root.fontFamily
            font.pixelSize: Style.font.heading
            font.bold: true
            elide: Text.ElideRight
          }

          Text {
            width: parent.width
            textFormat: Text.PlainText
            text: Model.blockSummary(settingsBlock.block, vpn.saved, root.llmFirewallView, root.tr)
            color: root.muted
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            elide: Text.ElideRight
          }
        }
      }

      Column {
        id: blockRows
        width: parent.width
      }
    }
  }

  component SettingRow: CursorSurface {
    id: settingRow
    required property string key
    readonly property string kind: key.split(":")[0]
    property string entryList: key.split(":")[1] || ""
    property string entryValue: ""
    readonly property bool dimmed: Model.rowDimmed(settingRow, vpn.saved)
    property string label: ""
    property string badge: ""
    property var activate: null
    default property alias control: rowControls.data
    width: parent.width
    height: Math.max(Style.spacing.controlHeight, rowLabels.implicitHeight, rowControls.implicitHeight) + Style.spacing.xs * 2
    foreground: root.fg
    hasCursor: root.ruleAt(kind, entryList || undefined, entryValue || undefined)
    onHasCursorChanged: if (hasCursor) root.showRuleRow(this)

    MouseArea {
      anchors.fill: parent
      enabled: !!settingRow.activate && !settingRow.dimmed
      cursorShape: Qt.PointingHandCursor
      onClicked: settingRow.activate()
    }

    Row {
      id: rowLabels
      anchors.left: parent.left
      anchors.leftMargin: root.settingsInset
      anchors.right: rowControls.left
      anchors.rightMargin: settingRow.label === "" ? 0 : Style.spacing.controlGap
      anchors.verticalCenter: parent.verticalCenter
      spacing: Style.spacing.xs
      opacity: settingRow.dimmed ? 0.4 : 1

      Text {
        visible: text !== ""
        width: Math.min(implicitWidth, Math.max(0, rowLabels.width - (vpnBadge.visible ? vpnBadge.width + rowLabels.spacing : 0)))
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: settingRow.label
        color: root.fg
        font.family: root.fontFamily
        font.pixelSize: settingRow.kind === "domain" ? Style.font.body : Style.font.heading
        wrapMode: settingRow.kind === "domain" ? Text.NoWrap : Text.WordWrap
        elide: Text.ElideRight
      }

      BorderSurface {
        id: vpnBadge
        visible: settingRow.badge !== ""
        anchors.verticalCenter: parent.verticalCenter
        width: badgeText.implicitWidth + Style.spacing.sm * 2
        height: badgeText.implicitHeight + Style.spacing.xs * 2
        color: "transparent"
        borderSpec: Border.controlSpec("normal", Commons.Color.warning, Commons.Color.accent)
        radius: Style.cornerRadius

        Text {
          id: badgeText
          anchors.centerIn: parent
          textFormat: Text.PlainText
          text: settingRow.badge
          color: Commons.Color.warning
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }
      }
    }

    Row {
      id: rowControls
      anchors.right: parent.right
      anchors.rightMargin: Style.spacing.rowPaddingX
      anchors.verticalCenter: parent.verticalCenter
      opacity: settingRow.dimmed ? 0.4 : 1
    }
  }

  component DomainField: SettingRow {
    id: domainField
    property string placeholder: ""
    hasCursor: root.ruleAt("field", entryList) && !field.activeFocus

    TextField {
      id: field
      width: domainField.width - root.settingsInset - Style.spacing.rowPaddingX
      placeholderText: domainField.placeholder
      foreground: root.fg
      font.family: root.fontFamily
      onAccepted: if (root.addDomain(domainField.entryList, text)) text = ""
      onActiveFocusChanged: if (activeFocus) root.editor = this; else if (root.editor === this) root.editor = null
      Connections {
        target: root
        function onFocusFieldRequested(list) { if (list === domainField.entryList) field.forceActiveFocus() }
      }
    }
  }

  component DomainRows: Repeater {
    required property string key
    model: Model.sectionEntries(vpn.saved, key.split(":")[1])
    delegate: SettingRow {
      id: domainRow
      required property var modelData
      key: "domain"
      entryList: modelData.list
      entryValue: modelData.value
      label: entryValue
      badge: entryList === "vpnAddresses" ? root.tr("only VPN") : ""

      Button {
        iconText: "\u{F0156}"
        iconSize: Style.font.body
        tooltipText: root.tr("Delete")
        foreground: root.fg
        fontFamily: root.fontFamily
        onClicked: root.removeDomain(domainRow.entryList, domainRow.entryValue)
      }
    }
  }

  // A panel under the bar icon, like the stock Wi-Fi and audio ones: a click
  // outside or Esc closes it.
  KeyboardPanel {
    id: panel
    anchorItem: icon
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(480))
    contentHeight: panel.fittedContentHeight(column.implicitHeight)

    // What the catcher lets through: the dialog's keys, Delete, and Esc while typing.
    Item {
      anchors.fill: parent
      Keys.onPressed: function(event) {
        if (confirm.opened) { if (confirm.handleKey(event)) event.accepted = true; return }
        if (event.key === Qt.Key_Escape && root.editor) { root.back(); event.accepted = true; return }
        if (event.key === Qt.Key_Delete && !root.editor) { root.askRemove(root.cursorId()); event.accepted = true }
      }

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      blocked: confirm.opened || country.popupOpen || root.locationsOpen || root.editor !== null
      onMoveRequested: function(dx, dy) {
        var sub = root.cursorId() ? vpn.saved.subscriptions[root.cursor] : null
        if (dx) {
          if (root.cursor === -2) root.headCol = Math.max(root.statusText ? -1 : 0, Math.min(root.tab === "subs" ? 1 : 0, root.headCol + dx))
          else if (root.tab === "subs" && root.cursor === root.addRow) root.addCol = Math.max(0, Math.min(1, root.addCol + dx))
          else if (root.tab === "rules" && root.cursor >= 0) root.ruleChange(dx)
          else if (sub && sub.locations) root.setLocation(sub.id, Model.nextLocation(sub, dx))
        }
        else {
          root.moveCursor(dy)
          if (root.tab === "subs" && root.cursor >= 0 && root.cursor < root.addRow) subsList.positionViewAtIndex(root.cursor, ListView.Contain)
        }
      }
      onActivateRequested: {
        if (root.cursor === -2) root.activateHeader()
        else if (root.tab === "subs" && root.cursor === root.addRow) root.activateAdd()
        else if (root.tab === "rules" && root.cursor >= 0) root.ruleActivate()
        else if (root.cursorId()) root.use(root.cursorId())
      }
      onDeleteRequested: {
        if (root.ruleAt("domain")) root.ruleActivate()
        else root.askRemove(root.cursorId())
      }
      onCloseRequested: root.back()
      onTabRequested: function(direction) { root.switchPanel(direction) }

      ConfirmDialog {
        id: confirm
        anchors.fill: parent
        z: 10
        message: root.tr("Delete %1?", (vpn.saved.subscriptions.find(function(s) { return s.id === root.pendingId }) || {}).name || "")
        cancelText: root.tr("Cancel")
        confirmText: root.tr("Delete")
        selectedIndex: 0
        fontFamily: root.fontFamily
        onConfirmed: { opened = false; root.remove(root.pendingId) }
        onCanceled: opened = false
      }

      PointerMoveGate { id: pointerGate; referenceItem: column }

      Column {
        id: column
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: Style.space(14)

        PanelHero {
          id: hero
          title: vpn.saved.enabled ? root.tr("VPN is on") : root.tr("VPN is off")
          meta: root.statusText
          foreground: root.fg
          fontFamily: root.fontFamily

          // The icon, title and status line: a click (or Enter, ← from the gear) re-checks the delay.
          CursorSurface {
            z: -1
            visible: root.statusText !== ""
            anchors.fill: parent
            anchors.margins: -Style.space(6)
            anchors.rightMargin: hero.trailingInset - Style.space(6)
            foreground: root.fg
            hasCursor: root.cursor === -2 && root.headCol === -1

            MouseArea {
              id: statusMouse
              anchors.fill: parent
              hoverEnabled: true
              cursorShape: Qt.PointingHandCursor
              onPositionChanged: function(mouse) { if (pointerGate.moved(statusMouse, mouse)) { root.cursor = -2; root.headCol = -1 } }
              onClicked: { root.cursor = -2; root.headCol = -1; root.retest() }
            }
            PanelToolTip { visible: statusMouse.containsMouse; text: root.tr("Check the delay again") }
          }
          iconComponent: Text {
            text: Model.glyph(vpn.view)
            color: root.connecting ? root.orange : Model.isError(vpn.view) ? fixedColors.red : root.fg
            font.family: root.fontFamily
            font.pixelSize: Style.font.display
          }
          // Settings (the rules page) and the on/off switch at the right
          // edge; on the rules page only Back.
          trailingControl: Row {
            spacing: Style.space(10)
            Button {
              readonly property bool back: root.tab === "rules"
              anchors.verticalCenter: parent.verticalCenter
              iconText: back ? "󰁍" : "󰒓"
              iconSize: Style.font.subtitle * 1.5
              horizontalPadding: Style.space(5)
              verticalPadding: Style.space(2)
              width: Math.max(implicitWidth, implicitHeight)   // square, like an icon button
              height: width
              tooltipText: root.tr(back ? "Back" : "Settings")
              foreground: root.fg
              fontFamily: root.fontFamily
              hasCursor: root.cursor === -2 && root.headCol === 0
              onClicked: { root.cursor = -2; root.headCol = 0; root.activateHeader() }
            }
            ToggleSwitch {
              visible: root.tab === "subs"
              anchors.verticalCenter: parent.verticalCenter
              checked: vpn.saved.enabled
              enabled: vpn.apiUp && !root.busy && vpn.saved.subscriptions.length > 0
              hasCursor: root.cursor === -2 && root.headCol === 1
              foreground: root.fg
              onToggled: { root.cursor = -2; root.headCol = 1; root.activateHeader() }
              PanelToolTip { visible: parent.containsMouse; text: vpn.saved.enabled ? root.tr("Turn off") : root.tr("Turn on") }
            }
          }
        }

        // Where to look when the service is down (PanelHero's detail is a badge, too narrow for it).
        Text {
          visible: vpn.view.kind === "down"
          width: parent.width
          wrapMode: Text.Wrap
          text: root.tr("Check: systemctl status mihomo@%1", Quickshell.env("USER"))
          color: root.muted
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }

        PanelSeparator { foreground: root.fg }

        // Everything below changes mihomo: off while it is down or busy.
        Column {
          id: subsTab
          visible: root.tab === "subs"
          enabled: vpn.apiUp && !root.busy
          width: parent.width
          spacing: Style.space(10)

          ListView {
            id: subsList
            width: parent.width
            height: Math.min(contentHeight, Style.space(320))
            clip: true
            spacing: Style.spacing.xs
            boundsBehavior: Flickable.StopAtBounds
            model: vpn.saved.subscriptions

            delegate: CursorSurface {
              id: row
              required property var modelData
              required property int index
              width: subsList.width
              readonly property var count: vpn.st.counts[modelData.id]
              implicitHeight: Math.max(Style.space(50), name.implicitHeight + Style.spacing.rowPaddingX * 2)
              foreground: root.fg
              hasCursor: root.cursor === index

              MouseArea {
                id: rowMouse
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onPositionChanged: function(mouse) { if (pointerGate.moved(rowMouse, mouse)) root.cursor = row.index }
                onClicked: root.use(row.modelData.id)
              }

              Text {
                id: radio
                anchors.left: parent.left
                anchors.leftMargin: Style.space(8)
                anchors.verticalCenter: parent.verticalCenter
                text: row.modelData.id === Model.inUse(vpn.saved, vpn.st) ? "\u{F043E}" : "\u{F043D}"
                color: root.fg
                font.family: root.fontFamily
                font.pixelSize: Style.font.title
              }

              Text {
                id: name
                anchors.left: radio.right
                anchors.leftMargin: Style.space(10)
                anchors.right: actions.left
                anchors.rightMargin: Style.space(8)
                anchors.verticalCenter: parent.verticalCenter
                textFormat: Text.PlainText
                elide: Text.ElideRight
                text: row.modelData.name
                color: root.fg
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
                font.bold: row.modelData.id === Model.inUse(vpn.saved, vpn.st)
              }

              Row {
                id: actions
                anchors.right: parent.right
                anchors.rightMargin: Style.space(8)
                anchors.verticalCenter: parent.verticalCenter
                spacing: Style.space(6)

                // An xray subscription's location (←/→ on the row, too): any — the fastest that answers — or one.
                Dropdown {
                  visible: !!row.modelData.locations
                  anchors.verticalCenter: parent.verticalCenter
                  width: Style.spacing.dropdownWidth
                  showLabel: false
                  options: [{ value: "", label: root.tr("Auto (fastest)") }].concat((row.modelData.locations || []).map(function(l) { return l.name }))
                  value: (Model.locationOf(row.modelData) || { name: "" }).name
                  foreground: root.fg
                  fontFamily: root.fontFamily
                  onChanged: function(value) { root.setLocation(row.modelData.id, value) }
                  onHovered: function(on) { if (on) root.cursor = row.index }
                  onPopupOpenChanged: root.locationsOpen = popupOpen
                  // A new state rebuilds the rows: a popup gone with its row must not keep the keys.
                  Component.onDestruction: if (popupOpen) root.locationsOpen = false
                }
                Text {
                  visible: row.count !== undefined && !row.modelData.locations
                  anchors.verticalCenter: parent.verticalCenter
                  text: root.tr("Servers: %1", row.count)
                  color: root.muted
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.caption
                }
                Button {
                  iconText: "\u{F0156}"
                  iconSize: Style.font.body
                  tooltipText: root.tr("Delete")
                  foreground: root.fg
                  fontFamily: root.fontFamily
                  onClicked: root.askRemove(row.modelData.id)
                }
              }
            }
          }

          Text {
            visible: !vpn.saved.subscriptions.length
            text: root.tr("No subscriptions yet: copy a link or a subscription URL and press “From clipboard”.")
            color: root.muted
            width: parent.width
            wrapMode: Text.Wrap
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
          }

          Text {
            topPadding: Style.space(12)   // set the add section apart from the list
            text: root.tr("ADD SUBSCRIPTION")
            color: root.muted
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            font.bold: true
            font.letterSpacing: 1.2
          }

          // Two halves of the full width, like the stock panels' action buttons.
          Row {
            id: addRow
            width: parent.width
            spacing: Style.space(8)
            readonly property real half: (width - spacing) / 2
            Button {
              width: addRow.half
              verticalPadding: Style.spacing.controlPaddingY + Style.space(4)
              iconText: "\u{F014A}"
              text: root.tr("From clipboard")
              bordered: true
              foreground: root.fg
              fontFamily: root.fontFamily
              hasCursor: root.cursor === root.addRow && root.addCol === 0
              onHovered: function(on) { if (on) { root.cursor = root.addRow; root.addCol = 0 } }
              onClicked: paste.running = true
            }
            Button {
              width: addRow.half
              verticalPadding: Style.spacing.controlPaddingY + Style.space(4)
              iconText: "\u{F0433}"
              text: root.tr("QR from screen")
              bordered: true
              foreground: root.fg
              fontFamily: root.fontFamily
              hasCursor: root.cursor === root.addRow && root.addCol === 1
              onHovered: function(on) { if (on) { root.cursor = root.addRow; root.addCol = 1 } }
              onClicked: root.scanQr()
            }
          }
        }

        Flickable {
          id: rulesTab
          visible: root.tab === "rules"
          enabled: vpn.apiUp && !root.busy
          width: parent.width
          height: Math.min(rulesColumn.implicitHeight, Style.space(440))
          contentHeight: rulesColumn.implicitHeight
          clip: true
          boundsBehavior: Flickable.StopAtBounds

          QQC.ScrollBar.vertical: QQC.ScrollBar {}

          Column {
            id: rulesColumn
            width: rulesTab.width
            spacing: Style.spacing.rowGap

            SettingsBlock {
              block: "route"

              SettingRow {
                id: countryRow
                key: "country"
                label: root.tr("Direct: country")

                Dropdown {
                  id: country
                  width: Math.min(Style.spacing.dropdownWidth, countryRow.width / 2)
                  showLabel: false
                  options: [{ value: "ru", label: root.tr("Russia") }, { value: "none", label: root.tr("Don't use") }]
                  value: vpn.saved.country || "none"
                  foreground: root.fg
                  fontFamily: root.fontFamily
                  onChanged: function(value) {
                    var next = value === "none" ? "" : value
                    if (next !== vpn.saved.country) root.commit(function(s) { return Model.patch(s, { country: next }) }, true, null)
                  }
                }
              }

              SettingRow {
                key: "ads"
                label: root.tr("Block ads")

                ToggleSwitch {
                  checked: vpn.saved.blockAds
                  foreground: root.fg
                  onToggled: root.commit(function(s) { return Model.patch(s, { blockAds: !s.blockAds }) }, true, null)
                }
              }
            }

            SettingsBlock {
              block: "subs"

              SettingRow {
                key: "auto"
                label: root.tr("Switch to a working subscription")

                ToggleSwitch {
                  checked: vpn.saved.autoSwitch
                  foreground: root.fg
                  onToggled: root.commit(function(s) { return Model.patch(s, { autoSwitch: !s.autoSwitch }) }, true, null)
                }
              }
            }

            SettingsBlock {
              block: "proxy"

              DomainField {
                key: "field:proxyDomains"
                placeholder: root.tr("Domain, IP or network…")
              }

              Text {
                x: root.settingsInset
                width: parent.width - x - Style.spacing.rowPaddingX
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: root.tr("A domain's DNS goes through the VPN too. IPs and networks are only reachable through the VPN: while it is down, they are cut off.")
                color: root.muted
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }

              DomainRows { key: "list:proxyDomains" }
            }

            SettingsBlock {
              block: "direct"

              DomainField {
                key: "field:directDomains"
                placeholder: root.tr("Domain…")
              }

              DomainRows { key: "list:directDomains" }
            }

            SettingsBlock {
              block: "llm"

              SettingRow {
                key: "llm_enabled"
                label: root.tr("Intercept agent traffic")

                ToggleSwitch {
                  checked: vpn.saved.llmFirewall
                  foreground: root.fg
                  onToggled: root.toggleLlmFirewall()
                }
              }

              SettingRow {
                id: modeRow
                key: "llm_mode"
                label: root.tr("When the gateway fails")

                ButtonGroup {
                  enabled: !modeRow.dimmed
                  focusable: false
                  options: [{ value: "open", label: root.tr("Let through") }, { value: "closed", label: root.tr("Cut off") }]
                  value: vpn.saved.llmFirewallFailOpen ? "open" : "closed"
                  foreground: root.fg
                  fontFamily: root.fontFamily
                  onChanged: function(value) { root.setLlmMode(value === "open") }
                }
              }

              SettingRow {
                key: "llm_ui"
                label: root.tr("Open interface")
                activate: root.openLlmInterface

                Text {
                  text: "›"
                  color: Commons.Color.accent
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.heading
                }
              }

              SettingRow {
                key: "llm_agents"
                label: root.tr("Agents")

                Text {
                  textFormat: Text.PlainText
                  text: vpn.saved.llmFirewallAgents.join(", ")
                  color: root.muted
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.body
                }
              }
            }
          }
        }
      }
    }
  }
}
}
