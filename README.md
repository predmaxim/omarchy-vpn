# VPN (mihomo) for Omarchy

An Omarchy shell plugin that runs your VPN through [mihomo](https://github.com/MetaCubeX/mihomo) in TUN mode: the whole machine's traffic goes through mihomo, and mihomo decides per rule what goes through the VPN and what goes direct. No app needs a proxy setting.

- **On/off** — the icon's right click, or the switch at the right of the window header (left click opens the window, a panel under the bar icon like the stock Wi-Fi one). Keys in the window: ↑/↓ subscription (↑ from the first one: the header, ←/→ between the status line, the gear and the switch), ←/→ on a subscription with locations: its location, Enter use it, Delete remove it (asks first); ↓ past the last one: the two add buttons, halves of the full width (←/→ between them, Enter presses one); Esc back (a click outside closes).
- **Delay** — the status line under the header (subscription · server · delay) re-checks on a click or Enter: mihomo tests the subscription's servers now (and keeps the fastest), `…` stands in for the delay until the answer. A subscription with no servers is downloaded again instead.
- **Subscriptions** — add a subscription URL or proxy links (`hy2://`, `vless://`, `trojan://`, … — whatever mihomo parses) from the clipboard or from a QR code on screen. Pick the active subscription by hand (the pick restarts mihomo, a second or two offline: the new config puts it first in the `fallback` order — a pick through the API alone mihomo drops on the next group test); when none of its servers answers, mihomo moves to the next live subscription (`fallback`, checked every minute) and back once yours recovers — the icon's tooltip names the one in use, and the list marks it, not the one you picked. Inside a subscription mihomo keeps the fastest server (`url-test`) and switches when one dies; every subscription is tested on its interval even while unused (`lazy: false`), so the switch lands on one already measured.
- **Subscriptions with locations (Xray JSON)** — some services answer the subscription URL with a JSON array of whole Xray configs, one per location (Happ and v2rayN read those). mihomo can't use their servers (their REALITY lets in Xray-core clients only), so the plugin runs [Xray](https://github.com/XTLS/Xray-core) for them and mihomo goes through it. The location is picked in a dropdown on the subscription's row (or ←/→): **Auto (fastest)** — mihomo tests every location and keeps the fastest that answers, moves to the next fastest when it dies, and to the next subscription when none answers; or one location by hand. Auto skips the locations of the country set to go direct (its flag in front, "🇷🇺 …" for Russia): such a location exits there, blocked sites stay blocked through it, and being the closest it would win every test. By hand it can still be picked. Picking restarts nothing. The widget downloads such a subscription again every `profile-update-interval` (an hour by default).
- **Settings** — the gear in the header opens five blocks, each with a summary of its current behavior. Back or Esc returns to the main page. ↑/↓ move through the rows across blocks. ←/→ or Enter change the country or a switch. Enter focuses an input, then Enter adds its entry and Esc clears or leaves it. Enter or Delete on an entry removes it.
  - **Route** sets the country whose sites go direct (Russia or none) and whether to block ads. Private networks (LAN, corporate VPNs, Tailscale) always go direct.
  - **Subscriptions** switches to a working subscription when the current one fails. Turn it off to change subscriptions manually.
  - **Always through VPN** and **Always direct** take domains including their subdomains. **Always through VPN** also takes IP addresses and networks.
  - **LLM firewall** turns interception on or off and shows the gateway status, its 24-hour findings count when available, and the agent list. **Open interface** opens the gateway's local web UI. When interception is off, the failure mode and interface rows are dimmed and inactive. Use ← to select **Let through**, which uses the VPN during a gateway outage and leaves that traffic out of the gateway log. Use → to select **Cut off**, which blocks the affected agents' LLM traffic during an outage.

  An IP or a network in "always through VPN" (marked "only VPN" in the list) is held harder than a domain. It takes IPv4 and IPv6 addresses and networks (`160.79.104.0/23`, `2607:6bc0::/48`; not private networks, not wider than `/8` or `/16`): they are reached only through the VPN, and while it is off or down every connection to them is refused at once, by any program, mihomo's own `DIRECT` too (needs `vpn-guard`, see Install). The widget reloads the guard before it restarts mihomo; the globe turns red when the guard is down, until it is active again (checked every minute), and when the widget's reload of it fails while it stays active (a notification says so, the rest of the change still goes in), until a reload goes through. Limits:
  - addresses, not names: a service behind a shared CDN (Cloudflare) has no addresses of its own, and its addresses change without notice; Anthropic publishes its own ([IP addresses](https://platform.claude.com/docs/en/api/ip-addresses): `160.79.104.0/23`, `153.61.224.0/22`, `2607:6bc0::/48`);
  - IPv6 to them is always refused: mihomo carries no IPv6 (`ipv6: false`), so apps fall back to IPv4 at once;
  - an address in the country's networks (sent past TUN) stays unreachable, VPN or not; private networks stay open whatever the list says;
  - never list your VPN servers: mihomo reaches them past TUN, and the guard would cut the VPN off;
  - name lookups: a domain in "always through VPN" (`anthropic.com`, its subdomains too) is resolved only through the VPN, by `vpn-guard`: systemd-resolved asks a global DNS server of its own for it, Quad9 `9.9.9.9:9953`, which the table holds to TUN like a listed address (not port 53: mihomo answers any `:53` entering TUN itself, by its own servers). While the VPN is down such names don't resolve. Other names go to mihomo while the VPN is on (see How it works): resolved picks the routing domain with the most labels, so `~anthropic.com` wins over mihomo's `~.` (man systemd-resolved, "Protocols and Routing"). Containers are covered when Docker's DNS is resolved, as Omarchy sets it up (`DNSStubListenerExtra=172.17.0.1`, `"dns": ["172.17.0.1"]` in `daemon.json`; on compose networks Docker's own `127.0.0.11` forwards there); a container given a DNS server of its own goes past it.
- **Bypass, in `state.json` for now** — `directPorts` (default `[51413]`, Transmission's peer port) and `directApps` (default: Transmission and qBittorrent). Packets from those ports never enter TUN; those apps go `DIRECT` by process name. That is how torrents stay off the VPN.

![The VPN window: on, three subscriptions (one with locations, on Auto), add from clipboard or QR](preview.png)

## Install

Requirements: `mihomo-bin` (AUR), `slurp`, `grim`, `zbar`, `wl-clipboard`, `curl` ≥ 8.3, `libnotify`; for subscriptions with locations also `xray-bin` (AUR); for VPN-only addresses also `nftables`.

```bash
git clone https://github.com/predmaxim/omarchy-vpn.git ~/.config/omarchy/plugins/predmaxim.vpn
yay -S mihomo-bin
sudo install -Dm644 ~/.config/omarchy/plugins/predmaxim.vpn/systemd/override.conf \
  /etc/systemd/system/mihomo@.service.d/override.conf
sudo install -Dm644 ~/.config/omarchy/plugins/predmaxim.vpn/systemd/50-mihomo-restart.rules \
  /etc/polkit-1/rules.d/50-mihomo-restart.rules
omarchy bar put predmaxim.vpn      # first: the widget creates ~/.config/mihomo (config + API secret)
sudo systemctl daemon-reload && sudo systemctl enable --now mihomo@$USER
# subscriptions with locations (Xray JSON) only:
yay -S xray-bin
install -Dm644 ~/.config/omarchy/plugins/predmaxim.vpn/systemd/mihomo-xray@.service \
  ~/.config/systemd/user/mihomo-xray@.service
systemctl --user daemon-reload
# VPN-only addresses only:
sudo pacman -S --needed nftables
cd ~/.config/omarchy/plugins/predmaxim.vpn
sudo install -Dm755 guard/vpn-guard /usr/local/lib/omarchy-vpn/vpn-guard
sudo install -Dm644 systemd/vpn-guard@.service /etc/systemd/system/vpn-guard@.service
sudo install -Dm644 systemd/50-mihomo-restart.rules /etc/polkit-1/rules.d/50-mihomo-restart.rules
sudo systemctl daemon-reload && sudo systemctl enable --now vpn-guard@$USER
```

`override.conf` makes the packaged `mihomo@.service` run as you on `~/.config/mihomo` with only the network capabilities TUN needs (the packaged unit runs as root on `/etc/mihomo` with far more), and restarts it forever if it exits. `50-mihomo-restart.rules` lets you (local, active session) restart your own `mihomo@<you>` unit and reload your own `vpn-guard@<you>` without a password: that is how the widget applies a change. It also lets `mihomo@<you>`, and only that unit, set the DNS of its own TUN link `Meta` in systemd-resolved, which mihomo does itself when the TUN comes up (see How it works). It allows nothing else. `mihomo-xray@.service` is a user unit: one Xray per subscription with locations, which the widget enables, restarts and stops itself.

`vpn-guard`, run as root by `vpn-guard@<you>.service` at boot (before the network) and on the widget's reload, reads `~/.config/mihomo/vpn-domains.txt` (the "always through VPN" domains) into `/run/systemd/resolved.conf.d/50-vpn-guard.conf` (removed when there are none; resolved reloaded, its cache dropped), and `~/.config/mihomo/vpn-addresses.txt` (as you, at most 64 KB; lines other than an address with its `/prefix`, or wider than `/8`, `/16`, skipped; no file is an empty list) and replaces the `nftables` table `inet vpn_guard` in one transaction. A file it cannot read, or a network `nft` refuses, fails the start or reload, and a failed reload leaves the table as it was. It is root's copy in `/usr/local/lib/omarchy-vpn/`: root runs nothing from the plugin's folder, which you can write to. So `git pull` does not update it: when `guard/` or `systemd/` change, repeat the steps above and `sudo systemctl reload vpn-guard@$USER`. After a new `50-mihomo-restart.rules`, run `omarchy restart shell`, then `omarchy-shell predmaxim.vpn-ctl apply`, so that mihomo comes up under the new rule with the new config. The order matters: a widget still running older code writes `"nameserver": ["system"]`, and under the new rule every lookup then loops (resolved, mihomo, resolved); `grep -c '"system"' ~/.config/mihomo/config.yaml` must print 0. To go back to a version before DNS through mihomo, install that version's `50-mihomo-restart.rules` first.

## LLM firewall

These steps install the optional LLM gateway for a machine with the VPN plugin already installed.

1. Build the gateway from the `llm-security` checkout.

   ```bash
   cd ~/Projects/llm-security && go build -o llmfw ./cmd/llmfw
   ```

2. Create the service account.

   ```bash
   sudo useradd --system --no-create-home --shell /usr/bin/nologin llm-firewall
   ```

3. In the checkout, create `settings.yaml` with `user: {os_user: <login>}`, replacing `<login>` with your desktop login. This field identifies the user in the journal and lets the interface request polkit confirmation. Keep the default data and rules directories. The service and its interface use the private state directory for settings and rules. Its permissions keep those files private from agents running as your desktop user.

   ```bash
   sudo install -m 0755 llmfw /usr/local/bin/llmfw
   sudo install -d -m 0755 /etc/llmfw
   sudo install -d -o llm-firewall -m 0700 /var/lib/llmfw /var/lib/llmfw/rules
   sudo install -o llm-firewall -m 0600 settings.yaml /var/lib/llmfw/settings.yaml
   sudo install -o llm-firewall -m 0600 rules/firewall.example.yaml /var/lib/llmfw/rules/firewall.yaml
   ```

4. Install the systemd units and polkit action, then start the services. Systemd starts the engine and UI after the proxy has initialized `journal.db` and reported readiness.

   ```bash
   sudo install -m 0644 deploy/llmfw-proxy.service deploy/llmfw-engine.service deploy/llmfw-ui.service /etc/systemd/system/
   sudo install -m 0644 deploy/io.github.predmaxim.llmfw.policy /usr/share/polkit-1/actions/
   sudo systemctl daemon-reload
   sudo systemctl enable --now llmfw-proxy llmfw-engine llmfw-ui
   ```

5. After the services start successfully, export the public CA certificate. If the export fails, resolve the reported error before continuing.

   ```bash
   (
     set -o pipefail
     sudo -u llm-firewall test -s /var/lib/llmfw/ca.pem &&
       sudo -u llm-firewall llmfw ca export --config /var/lib/llmfw/settings.yaml | sudo tee /etc/llmfw/ca.pem >/dev/null &&
       sudo chmod 0644 /etc/llmfw/ca.pem
   )
   ```

6. Put this in `~/.config/uwsm/env.d/llm-firewall` and sign out and back in.

   ```sh
   if [ -r /etc/llmfw/ca.pem ] && [ -s /etc/llmfw/ca.pem ]; then
     export NODE_EXTRA_CA_CERTS=/etc/llmfw/ca.pem CODEX_CA_CERTIFICATE=/etc/llmfw/ca.pem AGY_CA_CERT=/etc/llmfw/ca.pem
   fi
   ```

   This adds the gateway CA to the trust of all Node and Bun programs in the session, to Codex and to Antigravity CLI (`agy`; `AGY_CA_CERT` adds to the system roots, it does not replace them). A leaked CA private key could be used to impersonate TLS servers for those programs. mihomo routes only the configured agents' connections to configured LLM hosts through the gateway.

7. With the VPN on, open **Settings → LLM firewall** and turn on **Intercept agent traffic**. For the first web UI login, run `sudo -u llm-firewall llmfw ui token` and open the URL it prints.

Turn off **Intercept agent traffic** to disable interception. You can leave the env file in place. To remove session trust, delete `/etc/llmfw/ca.pem` and sign out and back in.

`journalctl -u llmfw-proxy` shows when the proxy started, stopped or crashed. The plugin also notifies you when traffic starts bypassing the gateway or gets blocked. See `~/Projects/llm-security/README.md` for gateway settings and the journal interface.

## How it works

- `~/.config/mihomo/state.json` — your subscriptions, the active one, on/off, rules and the API secret. The widget builds `config.yaml` (and `links/*.txt` for plain links) from it. Everything there is `0600` and holds subscription keys: keep it out of git.
- The widget talks to mihomo's REST API on `127.0.0.1:9097`. A change (VPN on included) restarts the service on the new files, then waits up to 20 s for the API and, when on, for TUN; if mihomo does not come up, the previous settings go back the same way (after `apply` there are none: the notice asks to fix `state.json`). Not a hot reload (`PUT /configs`): reloading the TUN at times left mihomo unable to reach anything, direct or VPN, until a restart. Not a runtime TUN toggle for on either: that leaves Hysteria2's QUIC socket unbound to the uplink, and its packets loop into the tunnel. VPN off is the runtime toggle (`PATCH`), no restart.
- With Russia as the country, its IPv4 networks (~13k, [MetaCubeX `geoip/ru.list`](https://github.com/MetaCubeX/meta-rules-dat/blob/meta/geo/geoip/ru.list)) go into `tun.route-exclude-address`: the kernel sends them past TUN, so Russian traffic costs mihomo nothing (gVisor costs CPU even for `DIRECT`). The list is downloaded to `~/.config/mihomo/cidrs-ru.txt` when missing or a week old, on the next change; without it Russian sites still go direct by mihomo's own rules. Only `a.b.c.d/n` lines are used.
- Name lookups go through the VPN while it is on. When the TUN comes up, mihomo (sing-tun) runs `resolvectl domain Meta ~.` and `resolvectl dns Meta 198.18.0.2`, which `50-mihomo-restart.rules` allows. systemd-resolved then sends every name to mihomo instead of the router, except the "always through VPN" names, which go to vpn-guard's server. mihomo resolves:
  - names abroad by DoH to Quad9 (`https://9.9.9.9/dns-query#VPN`) through the `VPN` group, so the site's DNS servers see a resolver near the VPN exit, not your provider's;
  - the country's names (its geosite and suffixes) and "always direct" domains by the country's resolver directly (Yandex `77.88.8.8` for Russia, `9.9.9.9` without a country), so Russian CDNs answer for Russia; your provider sees those queries;
  - VPN servers' names (`proxy-server-nameserver`) and subscription hosts directly too, so a dead VPN does not stop their lookup. The download itself follows the rules: mihomo fetches a subscription through its own rules, so a host abroad goes through the VPN.
  - "always through VPN" domains by the same DoH through the VPN, even under `.ru` or the country's geosite, for apps that ask mihomo themselves. mihomo takes the first matching `nameserver-policy` entry, so these come first, as in the rules. A name equal to one of them or under it is routed through the VPN, and its name is resolved there too: an "always direct" domain (one in both lists, by a hand edit of `state.json`) and a subscription's host alike. While the VPN is down, both its lookup and its traffic are cut.

  The config names its servers: `system` would read `/etc/resolv.conf`, which points to resolved, which sends the name back to mihomo in a loop. No AAAA answers (`ipv6: false`). With the VPN off or mihomo restarting there is no `Meta` link, and resolved asks the router again. Without the polkit rule, the `resolvectl` calls fail silently and names keep going to the router. Limits: Xray resolves its servers' names through the system, so through the VPN (the known subscriptions give IPs); Tailscale with "override local DNS" sets `~.` too, and names then go to both; names only your router knows (local `.lan` names) don't resolve while the VPN is on.
- Domain rules match on the name mihomo reads from the connection itself (`sniffer`: TLS and QUIC SNI, HTTP Host). Some connections still come as a bare IP: names mihomo did not answer (vpn-guard's ones, apps with DoH or DoT of their own, answers cached before the TUN came up). The sniffed name only picks the rule (`override-destination: false`).
- TUN uses the `gvisor` stack: with `system`/`mixed`, connections hung — most likely ufw dropping what arrives on the TUN device (`DEFAULT_INPUT_POLICY="DROP"`), not `rp_filter`.
- A subscription with locations: the widget keeps its locations in `state.json` — each location's servers and how its config picks one for the rest of the traffic (its last rule without conditions, with its balancer); the location's other rules (sites that go direct) are dropped, that is mihomo's to decide. It writes `xray/<id>.json`: every location behind a SOCKS port of its own on `127.0.0.1` (a block of 100 from 17900, one block per subscription), the API secret the password, tags prefixed with the location's index. mihomo gets `links/<id>.txt` — a SOCKS server per location, named after it (all of them for Auto, else the picked one) — and re-reads it on a pick (`PUT /providers/proxies/<id>`), no restart. Xray (`mihomo-xray@<id>`) restarts only when its config changes: fresh servers, ports or the secret. Its own traffic to the servers comes back through TUN and goes out by `PROCESS-NAME,xray,DIRECT`. Files reach the writer in 32k-character parts of the environment: one variable holds 128 KiB, and `state.json` with such a subscription runs to ~80 KB.
- Retries: a dead current server re-tests its group, an empty subscription re-downloads — after 5 s, 15 s, 60 s, then every 5 minutes. The icon is orange between states: while a change is applied, before the current server's first test, and while the quick retries (5 s, 15 s, 60 s) run. It turns red when the service is down, VPN-only addresses are listed and their guard is down (see Settings), or a subscription still has no servers or none answers after them.
- VPN-only addresses are held by `nftables`, not by mihomo alone. The address rules (`IP-CIDR`, `IP-CIDR6`) send them to `VPN` before the `xray` and `directApps` rules. The table `inet vpn_guard` (hooks `output` and `forward`, so containers and VMs too) lets a packet to a listed network out only through `lo` and `Meta` (the TUN) and refuses the rest at once — a TCP reset, an ICMP error for the rest. With mihomo down or TUN off they get an error, never a direct connection. Private networks pass before the list. Emergency exit: `sudo systemctl stop vpn-guard@$USER` removes the table; a failed or timed-out start removes it by itself (`ExecStopPost=`).
- **LLM firewall** (`llmFirewall` in `state.json`, off by default) puts rules matching both the LLM domain suffix and the agent executable name at the top. The defaults are `claude`, `codex` and `agy` (Antigravity CLI) in `llmFirewallAgents`, with provider domains in `llmFirewallHosts` (for `agy`: `daily-cloudcode-pa.googleapis.com`, `cloudcode-pa.googleapis.com`). A `state.json` written before a default changed keeps its own lists: edit them there and run `omarchy-shell predmaxim.vpn-ctl apply`; the gateway's `mitm_hosts` must hold the same hosts. Either empty list disables this routing. The outbound is the local HTTP gateway at `127.0.0.1:47080` (`llmFirewallPort`). With `llmFirewallFailOpen: true` (the test setup default), the `LLM` group tries the gateway first and has `VPN` as its sole fallback. With `false`, the gateway is the only outbound for these rules, so a gateway outage cuts those connections.
  One shell service polls gateway status for all monitors while the firewall setting is on. It sends a timestamped notification when the status changes to bypassing or blocked. During a mihomo restart with VPN enabled, the settings block keeps the previous firewall status while TUN comes up. Service stops and crashes are recorded in `journalctl -u llmfw-proxy`.
  When the service reads a change that enables interception or switches the active failure mode, the settings block shows `…` until a new status is available.
  The service reads `http://127.0.0.1:47081/api/status` for the 24-hour findings count and to compare the gateway's decryption hosts with the routing list. It sends at most one settings notification per poll, naming the latest change. For every change, see the web interface's change history.

## Colours

Status colours (red, orange) are fixed rather than the theme's, whose red or
yellow can be any colour: `FixedColors.qml` reads them from
`~/.config/omarchy/predmaxim/palette.json` (`{"red": "#e5534b", ...}`) and
falls back to the theme's alert colour (red) and `#e0823d` (orange) without that file.

## IPC

```bash
omarchy-shell predmaxim.vpn toggle            # the window (open / close too)
omarchy-shell predmaxim.vpn-ctl power         # VPN on/off
omarchy-shell predmaxim.vpn-ctl use <id>      # active subscription (ids in state.json)
omarchy-shell predmaxim.vpn-ctl add '<text>'  # add a subscription URL or links
omarchy-shell predmaxim.vpn-ctl apply         # apply state.json edited by hand (reloads vpn-guard, restarts mihomo)
```

## Tests

```bash
node test.js
guard/test.sh         # vpn-guard in namespaces of its own (network, /run, /home): no root, the machine's network and DNS untouched
sudo guard/check.sh   # vpn-guard installed and active, VPN on: real connections, PASS or FAIL per check
```
