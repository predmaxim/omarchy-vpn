import QtQuick
import Quickshell
import Quickshell.Io
import "Model.js" as Model
import "Api.js" as Api
import "I18n.js" as I18n

// What the icon, the menu and the modal show: `saved` (state.json) plus a poll of
// mihomo's API every 5 s, for the widget and its menu.
Item {
  id: root

  readonly property string dir: Quickshell.env("HOME") + "/.config/mihomo"
  property var saved: Model.defaults("")
  property bool loaded: false
  property bool missing: false
  // state.json exists but does not parse: shown, never written over (Panel.commit).
  property bool broken: false
  property var st: Model.status(null, null)
  property int failures: 0
  // Our own config reload makes the API vanish for a moment: failed polls
  // then don't count.
  property bool quiet: false
  readonly property bool apiUp: failures < 3
  // VPN-only addresses: their guard (vpn-guard@<user>, nftables) is up. A failed
  // reload may leave the unit active, so Panel keeps that failure in guardFailed.
  property bool guardActive: true
  property bool guardFailed: false
  readonly property bool guarded: guardActive && !guardFailed
  readonly property var view: Model.view(saved, st, apiUp, guarded)
  // The connection alone, guard aside: retries and re-checks decide by it.
  readonly property var linkView: Model.view(saved, st, apiUp)
  property bool llmWatch: false
  property var llmFirewallView: null
  property var llmPoll: null
  property int llmPollSeq: 0
  property var lastChangeId: null
  readonly property var tr: I18n.translator(I18n.textLanguage(function(name) { return Quickshell.env(name) }))

  signal polled()
  signal loadedFile()
  signal llmAlert(string text)

  function reread() { file.reload() }

  function call(method, path, body, done) {
    Api.request(root.saved.port, root.saved.secret, method, path, body, done || function() {})
  }

  function fail() { if (!root.quiet) root.failures++ }

  // Asked always: a domain change reloads the guard only when it is there. The globe turns
  // red only while addresses are listed (Model.view): domains do without the guard.
  function checkGuard() {
    guardCheck.running = true
  }

  function poll() {
    if (root.llmWatch && !root.saved.llmFirewall) return
    if (!root.loaded || !root.saved.secret || root.llmPoll) return
    var saved = root.saved
    var seq = root.llmWatch ? ++root.llmPollSeq : 0
    root.call("GET", "/configs", null, function(ok, configs) {
      if (root.llmWatch && seq !== root.llmPollSeq) return
      if (!ok) { root.fail(); return }
      root.call("GET", "/proxies", null, function(ok2, proxies) {
        if (root.llmWatch && seq !== root.llmPollSeq) return
        if (!ok2) { root.fail(); return }
        if (root.llmWatch) {
          if (root.saved !== saved || !configs || !proxies) return
          root.failures = 0
          var groupNow = (proxies.proxies && proxies.proxies.LLM && proxies.proxies.LLM.now) || ""
          root.llmPoll = { saved: saved, st: Model.status(configs, proxies), groupNow: groupNow }
          llmServiceCheck.running = true
          return
        }
        root.call("GET", "/providers/proxies", null, function(ok3, providers) {
          if (!ok3) { root.fail(); return }
          root.failures = 0
          root.st = Model.status(configs, proxies, providers)
          root.polled()
        })
      })
    })
  }

  function readLlmStatus(svcActive) {
    var xhr = new XMLHttpRequest()
    llmTimeout.request = xhr
    llmTimeout.svcActive = svcActive
    xhr.onreadystatechange = function() {
      if (xhr.readyState !== XMLHttpRequest.DONE) return
      llmTimeout.stop()
      llmTimeout.request = null
      var data = null
      if (xhr.status === 200) {
        try { data = JSON.parse(xhr.responseText) } catch (e) { data = null }
      }
      if (!data || !Array.isArray(data.mitm_hosts) || !Number.isSafeInteger(data.findings_24h)
          || !Number.isSafeInteger(data.last_change_id) || typeof data.last_change !== "string") data = null
      root.finishLlmPoll(svcActive, data)
    }
    xhr.open("GET", "http://127.0.0.1:47081/api/status")
    llmTimeout.start()
    xhr.send()
  }

  function finishLlmPoll(svcActive, data) {
    var poll = root.llmPoll
    root.llmPoll = null
    if (poll.saved !== root.saved) return
    var next = Model.llmFirewallStatus(poll.saved, poll.st, true, root.quiet, svcActive, poll.groupNow, data, root.tr)
    if (!next) return
    var prev = root.llmFirewallView
    root.llmFirewallView = next
    if (Model.llmFirewallShouldNotify(prev ? prev.kind : null, next.kind))
      root.llmAlert(next.text + " · " + new Date().toLocaleString())
    if (data) {
      var message = Model.llmFirewallChangeNotify(root.lastChangeId, data, root.tr)
      root.lastChangeId = data.last_change_id
      if (message) root.llmAlert(message)
    }
  }

  FileView {
    id: file
    path: root.dir + "/state.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      var parsed = Model.parseState(text())
      var prev = root.saved
      root.saved = parsed.state
      root.broken = parsed.broken
      root.missing = false
      root.loaded = true
      if (root.llmWatch) {
        if (!root.saved.llmFirewall)
          root.llmFirewallView = Model.llmFirewallStatus(root.saved, root.st, false, root.quiet, false, "", null, root.tr)
        else if (prev.llmFirewall !== root.saved.llmFirewall || prev.llmFirewallFailOpen !== root.saved.llmFirewallFailOpen)
          root.llmFirewallView = null
      }
      root.loadedFile()
      root.poll()
      if (!root.llmWatch) root.checkGuard()
    }
    onLoadFailed: { root.missing = true; root.loaded = true }
  }

  Process {
    id: llmServiceCheck
    command: ["systemctl", "is-active", "--quiet", "llmfw-proxy.service"]
    onExited: function(code) { root.readLlmStatus(code === 0) }
    // При ошибке запуска Process меняет running без сигнала exited.
    onRunningChanged: if (!running && root.llmPoll && !llmTimeout.request) root.readLlmStatus(false)
  }

  Timer {
    id: llmTimeout
    interval: 1000
    property var request: null
    property bool svcActive: false
    function cancel() {
      if (!request) return
      request.onreadystatechange = null
      request.abort()
      request = null
    }
    onTriggered: {
      cancel()
      root.finishLlmPoll(svcActive, null)
    }
    Component.onDestruction: cancel()
  }

  Process {
    id: guardCheck
    command: ["systemctl", "is-active", "--quiet", "vpn-guard@" + Quickshell.env("USER") + ".service"]
    // A failed reload is remembered only while the unit stays active: down, it shows anyway, and a start re-reads the list.
    onExited: function(code) { root.guardActive = code === 0; if (code !== 0) root.guardFailed = false }
  }

  Timer { interval: 5000; running: true; repeat: true; onTriggered: root.poll() }
}
