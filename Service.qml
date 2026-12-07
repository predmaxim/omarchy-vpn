import QtQuick
import Quickshell

Scope {
  id: root

  readonly property var llmFirewallView: monitor.llmFirewallView
  readonly property string notifyIcon: String(Qt.resolvedUrl("globe.svg")).replace(/^file:\/\//, "")

  Status {
    id: monitor
    llmWatch: true
    onLlmAlert: (text) => Quickshell.execDetached(["omarchy-notification-send", "--app-name", "VPN", "-u", "normal", "-i", root.notifyIcon, text, ""])
  }
}
