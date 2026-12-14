// node test.js
const fs = require("fs")
const assert = require("assert")
const src = fs.readFileSync(__dirname + "/Model.js", "utf8").replace(".pragma library", "")
const M = new Function(src + `; return { defaults, load, randomSecret, clone, patch, idFor, classify, host,
  decodeTitle, splitResponse, urlSubscription, linksSubscription, addSubscription, removeSubscription, useSubscription,
  setEnabled, normalizeDomain, addDomain, removeDomain, normalizeAddress, addAddress, removeAddress, sectionEntries, addRule, inUse, buildConfig, files, writerEnv, WRITE_SCRIPT, status, view, isError,
  isConnecting, glyph, tooltip, retryDelay, TEST_URL, parseState,
  llmFirewallStatus, llmFirewallShouldNotify, llmFirewallChangeNotify, guardReload, rollsBack,
  SETTINGS_BLOCKS, settingsRows, blockSummary, rowDimmed }`)()

// state.json: broken or partial files fall back to defaults field by field
assert.deepStrictEqual(M.load("{broken"), M.defaults(""))
assert.strictEqual(M.load('{"secret":"x","enabled":true}').secret, "x")
assert.strictEqual(M.load('{"secret":"x","enabled":true}').country, "ru")
assert.strictEqual(M.randomSecret(() => 0.5).length, 32)
assert.ok(/^[0-9a-f]{32}$/.test(M.randomSecret(Math.random)))
const s0 = M.defaults("k")
assert.notStrictEqual(M.patch(s0, { country: "" }), s0)
assert.strictEqual(M.patch(s0, { country: "" }).country, "")
assert.strictEqual(s0.country, "ru")

// guard reload: on a changed address list, on changed domains with the guard installed;
// `apply` of a hand-edited state.json has no diff to go by (prev is already the new file)
const g0 = M.defaults("k"), gAddr = M.addAddress(g0, "203.0.113.7").state, gDom = M.addDomain(g0, "proxyDomains", "example.org").state
assert.strictEqual(M.guardReload(g0, g0, true, false), false)
assert.strictEqual(M.guardReload(g0, gAddr, false, false), true)
assert.strictEqual(M.guardReload(g0, gDom, true, false), true)
assert.strictEqual(M.guardReload(g0, gDom, false, false), false)
assert.strictEqual(M.guardReload(gAddr, gAddr, false, true), true)
assert.strictEqual(M.guardReload(gDom, gDom, true, true), true)
assert.strictEqual(M.guardReload(gDom, gDom, false, true), false)
// a failed restart rolls back once; `apply` has no previous settings to go back to
assert.strictEqual(M.rollsBack({}), true)
assert.strictEqual(M.rollsBack({ rollback: true }), false)
assert.strictEqual(M.rollsBack({ applied: true }), false)

// ids: same source — same id
assert.strictEqual(M.idFor("abc"), M.idFor("abc"))
assert.notStrictEqual(M.idFor("abc"), M.idFor("abd"))
assert.ok(/^s[0-9a-z]+$/.test(M.idFor("https://x")))

// classify: subscriptions, links, rubbish
assert.deepStrictEqual(M.classify("  https://sub.example.com/x?y=1 \r\n"), { kind: "url", url: "https://sub.example.com/x?y=1" })
assert.deepStrictEqual(M.classify("# my links\n\nhy2://p@1.2.3.4:443?sni=a#A\r\nvless://u@h:443?security=reality#B\n"),
  { kind: "links", links: "hy2://p@1.2.3.4:443?sni=a#A\nvless://u@h:443?security=reality#B" })
assert.strictEqual(M.classify("hello world"), null)
assert.strictEqual(M.classify(""), null)
assert.strictEqual(M.classify("hy2://p@h:1#A\nnot a link"), null)
assert.strictEqual(M.classify("https://a.com\nhttps://b.com"), null)

assert.strictEqual(M.host("vless://uuid@srv.example.com:443?x=1#n"), "srv.example.com")
assert.strictEqual(M.host("https://app.example.com/bv/abc"), "app.example.com")

// titles: base64 (UTF-8) and plain
assert.strictEqual(M.decodeTitle("base64:8J+Hq/Cfh7cgZXhhbXBsZS5jb20="), "🇫🇷 example.com")
assert.strictEqual(M.decodeTitle(" Plain "), "Plain")
assert.strictEqual(M.decodeTitle("base64:%%%"), "")

// curl -D - output: header blocks (redirects too), then the body
const raw = "HTTP/1.1 302 Found\r\nLocation: x\r\n\r\nHTTP/2 200\r\nprofile-update-interval: 2\r\n\r\n#profile-title: base64:8J+Hq/Cfh7cgZXhhbXBsZS5jb20=\nvless://a@b:1#c\n"
const r = M.splitResponse(raw)
assert.ok(r.headers.includes("profile-update-interval: 2"))
assert.strictEqual(r.body, "#profile-title: base64:8J+Hq/Cfh7cgZXhhbXBsZS5jb20=\nvless://a@b:1#c\n")
const sub = M.urlSubscription("https://app.example.com/bv/abc", raw)
assert.deepStrictEqual(sub, { id: M.idFor("https://app.example.com/bv/abc"), name: "🇫🇷 example.com", kind: "url",
  url: "https://app.example.com/bv/abc", interval: 7200 })
// a title header beats the body; no title — the host; no interval — 1 h
assert.strictEqual(M.urlSubscription("https://h.com/s", "HTTP/1.1 200 OK\nprofile-title: Head\n\n#profile-title: Body\n").name, "Head")
assert.deepStrictEqual(M.urlSubscription("https://h.com/s", "HTTP/1.1 200 OK\n\nvless://a@b:1\n").name, "h.com")
assert.strictEqual(M.urlSubscription("https://h.com/s", "").interval, 3600)

// links: the first link's #fragment, else its host
assert.strictEqual(M.linksSubscription("hy2://p@1.2.3.4:443?sni=a#Main%20Hy2\nvless://x@y:1#B").name, "Main Hy2")
assert.strictEqual(M.linksSubscription("vless://x@srv.io:443").name, "srv.io")
assert.strictEqual(M.linksSubscription("vless://x@srv.io:443").kind, "links")

// subscriptions: the first added becomes active; the same source twice is refused
const a = { id: "sa", name: "A", kind: "links", links: "hy2://x@a:1#A" }
const b = { id: "sb", name: "B", kind: "url", url: "https://b", interval: 3600 }
let st = M.addSubscription(M.defaults("k"), a).state
assert.strictEqual(st.active, "sa")
st = M.addSubscription(st, b).state
assert.strictEqual(st.active, "sa")
assert.strictEqual(st.subscriptions.length, 2)
assert.strictEqual(M.addSubscription(st, a).error, "exists")
assert.strictEqual(M.useSubscription(st, "sb").active, "sb")
assert.strictEqual(M.useSubscription(st, "nope").active, "sa")
// removing the active one activates the first left; removing the last one turns VPN off
st = M.setEnabled(st, true)
assert.strictEqual(st.enabled, true)
st = M.removeSubscription(st, "sa")
assert.strictEqual(st.active, "sb")
assert.strictEqual(st.enabled, true)
st = M.removeSubscription(st, "sb")
assert.strictEqual(st.active, "")
assert.strictEqual(st.enabled, false)
// no subscriptions — VPN cannot be on
assert.strictEqual(M.setEnabled(M.defaults("k"), true).enabled, false)

// domains: normalised, ASCII only, one list at a time
assert.strictEqual(M.normalizeDomain("https://Example.COM/path?q=1"), "example.com")
assert.strictEqual(M.normalizeDomain("*.example.com"), "example.com")
assert.strictEqual(M.normalizeDomain(".example.com"), "example.com")
assert.strictEqual(M.normalizeDomain("example.com:443"), "example.com")
assert.strictEqual(M.normalizeDomain("localhost"), "")
// an IP is not a domain: the domain lists send it to the addresses list
assert.strictEqual(M.normalizeDomain("160.79.104.0/23"), "")
assert.strictEqual(M.normalizeDomain("123.example.com"), "123.example.com")
for (const a of ["160.79.104.0/23", "2607:6bc0::/48", "8.8.8.8"])
  assert.strictEqual(M.addDomain(M.defaults("k"), "proxyDomains", a).error, "address", a)
assert.strictEqual(M.addDomain(M.defaults("k"), "proxyDomains", "a b").error, "invalid")
// one "always through VPN" section: a domain to proxyDomains, an IP or a network to vpnAddresses
let ar = M.addRule(M.defaults("k"), "proxyDomains", "example.org").state
ar = M.addRule(ar, "proxyDomains", "160.79.104.0/23").state
assert.deepStrictEqual([ar.proxyDomains, ar.vpnAddresses], [["example.org"], ["160.79.104.0/23"]])
assert.strictEqual(M.addRule(ar, "proxyDomains", "192.168.0.1").error, "private")
assert.strictEqual(M.addRule(ar, "proxyDomains", "a b").error, "invalid")
assert.strictEqual(M.addRule(ar, "directDomains", "8.8.8.8").error, "address")
assert.deepStrictEqual(M.addRule(ar, "directDomains", "z.ai").state.directDomains, ["z.ai"])
assert.deepStrictEqual(M.sectionEntries(ar, "proxyDomains"),
  [{ list: "proxyDomains", value: "example.org" }, { list: "vpnAddresses", value: "160.79.104.0/23" }])
assert.deepStrictEqual(M.sectionEntries(M.patch(ar, { directDomains: ["z.ai"] }), "directDomains"), [{ list: "directDomains", value: "z.ai" }])
assert.strictEqual(M.normalizeDomain("кто.рф"), "")
assert.strictEqual(M.normalizeDomain("a b.com"), "")
let d = M.addDomain(M.defaults("k"), "proxyDomains", "Kinopoisk.ru")
assert.deepStrictEqual(d.state.proxyDomains, ["kinopoisk.ru"])
assert.strictEqual(M.addDomain(d.state, "proxyDomains", "kinopoisk.ru").error, "exists")
assert.strictEqual(M.addDomain(d.state, "proxyDomains", "not a domain").error, "invalid")
d = M.addDomain(d.state, "directDomains", "kinopoisk.ru")
assert.deepStrictEqual(d.state.proxyDomains, [])
assert.deepStrictEqual(d.state.directDomains, ["kinopoisk.ru"])
assert.deepStrictEqual(M.removeDomain(d.state, "directDomains", "kinopoisk.ru").directDomains, [])

// config
let cs = M.addSubscription(M.defaults("sec"), { id: "s1", name: "Hy2-Main", kind: "links", links: "hy2://p@h:443#Hy2-Main" }).state
cs = M.addSubscription(cs, { id: "s2", name: "example", kind: "url", url: "https://sub/x", interval: 7200 }).state
cs = M.useSubscription(cs, "s2")
cs = M.setEnabled(cs, true)
cs = M.addDomain(cs, "proxyDomains", "kinopoisk.ru").state
cs = M.addDomain(cs, "directDomains", "github.com").state
let cfg = M.buildConfig(cs)
assert.strictEqual(cfg["external-controller"], "127.0.0.1:9097")
assert.strictEqual(cfg.secret, "sec")
const PRIV = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16"]
assert.deepStrictEqual(cfg.tun, { enable: true, device: "Meta", stack: "gvisor", "auto-route": true, "auto-detect-interface": true, "dns-hijack": ["any:53"],
  "route-exclude-address": ["@country-cidrs"].concat(PRIV), "exclude-src-port": [51413] })
// names: abroad by DoH inside the VPN; the country's and "always direct" by its resolver, directly;
// never "system" (resolv.conf is resolved, which asks Meta, that is mihomo: a loop)
const VPN_DNS = ["https://9.9.9.9/dns-query#VPN"]
assert.deepStrictEqual(cfg.dns, { enable: true,
  nameserver: VPN_DNS,
  "proxy-server-nameserver": ["77.88.8.8"],
  "nameserver-policy": { "+.kinopoisk.ru": VPN_DNS, "geosite:category-ru": ["77.88.8.8"], "+.ru": ["77.88.8.8"], "+.su": ["77.88.8.8"],
    "+.xn--p1ai": ["77.88.8.8"], "+.github.com": ["77.88.8.8"] } })
// mihomo takes the first matching entry: "always through VPN" first, as in the rules, so a name
// under .ru or geosite-ru still goes through the VPN
assert.deepStrictEqual(Object.keys(cfg.dns["nameserver-policy"]).slice(0, 2), ["+.kinopoisk.ru", "geosite:category-ru"])
assert.ok(!JSON.stringify(cfg.dns).includes("system"))
// subscription hosts directly too: a dead VPN must not stop their lookup; never an IP key
let sh = M.addSubscription(cs, { id: "s3", name: "a", kind: "url", url: "https://Sub.Example.org:8443/x?t=1", interval: 3600 }).state
sh = M.addSubscription(sh, { id: "s4", name: "b", kind: "url", url: "https://203.0.113.9/s", interval: 3600 }).state
const shp = M.buildConfig(sh).dns["nameserver-policy"]
assert.deepStrictEqual(shp["sub.example.org"], ["77.88.8.8"])
assert.ok(!Object.keys(shp).some(k => k.includes("203.0.113.9")))
// but not under or equal to an "always through VPN" name: its download goes through the VPN by
// the rules, so does its lookup — both cut while the VPN is down
for (const p of ["example.org", "sub.example.org"]) {
  const pp = M.buildConfig(M.addDomain(sh, "proxyDomains", p).state).dns["nameserver-policy"]
  assert.strictEqual(pp["sub.example.org"], undefined, p)
  assert.deepStrictEqual(pp["+." + p], VPN_DNS, p)
}
// Some connections come as a bare IP (names mihomo did not answer): without sniffing no domain rule matches them
assert.strictEqual(cfg.sniffer.enable, true)
assert.strictEqual(cfg.sniffer["parse-pure-ip"], true)
assert.deepStrictEqual(Object.keys(cfg.sniffer.sniff), ["HTTP", "TLS", "QUIC"])
assert.deepStrictEqual(cfg["proxy-providers"].s1, { type: "file", path: "./links/s1.txt" })
assert.deepStrictEqual(cfg["proxy-providers"].s2, { type: "http", url: "https://sub/x", path: "./subs/s2.txt", interval: 7200 })
// groups are named by id (a subscription named like its server must not clash); active first
assert.deepStrictEqual(cfg["proxy-groups"][0], { name: "VPN", type: "fallback", proxies: ["s2", "s1"], url: "https://www.gstatic.com/generate_204", interval: 60, timeout: 5000 })
assert.deepStrictEqual(cfg["proxy-groups"][1], { name: "s1", type: "url-test", use: ["s1"], url: M.TEST_URL, lazy: false,
  interval: 300, tolerance: 50, timeout: 5000, "max-failed-times": 3 })
assert.deepStrictEqual(cfg.rules, [
  "PROCESS-NAME,transmission-qt,DIRECT", "PROCESS-NAME,transmission-gtk,DIRECT", "PROCESS-NAME,transmission-daemon,DIRECT",
  "PROCESS-NAME,qbittorrent,DIRECT", "PROCESS-NAME,qbittorrent-nox,DIRECT",
  "DOMAIN-SUFFIX,kinopoisk.ru,VPN", "DOMAIN-SUFFIX,github.com,DIRECT",
  "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve", "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
  "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve", "IP-CIDR,100.64.0.0/10,DIRECT,no-resolve",
  "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve", "IP-CIDR,169.254.0.0/16,DIRECT,no-resolve",
  "GEOSITE,category-ads-all,REJECT",
  "DOMAIN-SUFFIX,ru,DIRECT", "DOMAIN-SUFFIX,su,DIRECT", "DOMAIN-SUFFIX,xn--p1ai,DIRECT",
  "GEOSITE,category-ru,DIRECT", "GEOIP,RU,DIRECT",
  "MATCH,VPN"])
cfg = M.buildConfig(M.patch(cs, { country: "", blockAds: false }))
assert.ok(!cfg.rules.some(r => /GEOSITE|GEOIP|DOMAIN-SUFFIX,ru,/.test(r)))
assert.deepStrictEqual(cfg.dns["nameserver-policy"], { "+.kinopoisk.ru": VPN_DNS, "+.github.com": ["9.9.9.9"] })
assert.deepStrictEqual(cfg.dns["proxy-server-nameserver"], ["9.9.9.9"])
assert.deepStrictEqual(M.buildConfig(M.patch(M.defaults("k"), { country: "" })).dns["nameserver-policy"], {})
// an "always direct" name under an "always through VPN" one: the rules send it through the VPN
// (they come first), so does DNS — with no geosite between them the closer name would win
let nest = M.addDomain(M.patch(M.defaults("k"), { country: "" }), "proxyDomains", "example.org").state
nest = M.addDomain(nest, "directDomains", "a.example.org").state
nest = M.addDomain(nest, "directDomains", "notexample.org").state
assert.deepStrictEqual(M.buildConfig(nest).dns["nameserver-policy"], { "+.example.org": VPN_DNS, "+.notexample.org": ["9.9.9.9"] })
// a domain in both lists (only by a hand edit of state.json): "always through VPN" wins, as in the rules
const both = M.patch(M.defaults("k"), { country: "", proxyDomains: ["a.test"], directDomains: ["a.test"] })
assert.deepStrictEqual(M.buildConfig(both).dns["nameserver-policy"], { "+.a.test": VPN_DNS })
// no country: no networks to splice, nothing to download
assert.deepStrictEqual(cfg.tun["route-exclude-address"], PRIV)
assert.strictEqual(M.writerEnv(M.patch(cs, { country: "" })).CIDRS_URL, "")
// nothing added: VPN group still valid, tun off
cfg = M.buildConfig(M.patch(M.defaults("k"), { enabled: true }))
assert.deepStrictEqual(cfg["proxy-groups"], [{ name: "VPN", type: "fallback", proxies: ["DIRECT"], url: "https://www.gstatic.com/generate_204", interval: 60, timeout: 5000 }])
assert.strictEqual(cfg.tun.enable, false)

// files and the writer (runs the real sh script in a temp dir)
const fl = M.files(cs)
assert.deepStrictEqual(fl.map(f => f.path), ["state.json", "config.yaml", "links/s1.txt", "vpn-addresses.txt", "vpn-domains.txt"])
assert.deepStrictEqual(JSON.parse(fl[0].data), cs)
assert.strictEqual(fl[2].data, "hy2://p@h:443#Hy2-Main\n")
const os = require("os"), path = require("path"), cp = require("child_process")
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vpn-"))
fs.mkdirSync(dir + "/links"); fs.writeFileSync(dir + "/links/old.txt", "x")
fs.mkdirSync(dir + "/subs"); fs.writeFileSync(dir + "/subs/s2.txt", "cache"); fs.writeFileSync(dir + "/subs/gone.txt", "secret")
// a fresh copy of the country's networks: no download. IPv6 and junk lines are dropped;
// no newline at the end, as in the real list
fs.writeFileSync(dir + "/cidrs-ru.txt", "2.56.88.0/22\r\n2a00:1fa0::/29\n\";rm -rf ~\n5.3.0.0/16")
cp.execFileSync("sh", ["-c", M.WRITE_SCRIPT, "sh", dir], { env: Object.assign({}, process.env, M.writerEnv(cs)) })
assert.strictEqual(fs.readFileSync(dir + "/links/s1.txt", "utf8"), fl[2].data)
assert.ok(!fs.existsSync(dir + "/links/old.txt"))
assert.ok(fs.existsSync(dir + "/subs/s2.txt"))
assert.ok(!fs.existsSync(dir + "/subs/gone.txt"))
const want = M.buildConfig(cs)
want.tun["route-exclude-address"] = ["5.3.0.0/16"].concat(PRIV)
assert.deepStrictEqual(JSON.parse(fs.readFileSync(dir + "/config.yaml", "utf8")), want)
assert.ok(!fs.existsSync(dir + "/config.yaml.tmp"))
assert.strictEqual(fs.statSync(dir + "/state.json").mode & 0o777, 0o600)
fs.rmSync(dir, { recursive: true })

// vpn-guard takes every address the widget writes, skips none (guard/test.sh: the rest of it)
let vg = M.defaults("k")
for (const a of ["160.79.104.0/23", "153.61.224.10", "2607:6bc0::/48", "1:2:3:4:5:6:7:8"])
  vg = M.addAddress(vg, a).state
const vgOut = cp.spawnSync("bash", [__dirname + "/guard/vpn-guard", "ruleset"],
  { input: M.files(vg).find(f => f.path === "vpn-addresses.txt").data })
assert.strictEqual(vgOut.stderr.toString(), "")
assert.ok(vgOut.stdout.toString().includes("add element inet vpn_guard vpn4 { 160.79.104.0/23,153.61.224.10/32 }"))
assert.ok(vgOut.stdout.toString().includes("add element inet vpn_guard vpn6 { 2607:6bc0::/48,1:2:3:4:5:6:7:8/128 }"))

// status from GET /configs and GET /proxies
// Servers of a provider are not in /proxies: their test history comes from /providers/proxies.
const proxies = { proxies: {
  VPN: { type: "Selector", now: "s2", all: ["s2", "s1"] },
  s2: { type: "URLTest", now: "LTE_3", all: ["LTE_1", "LTE_3"], history: [] },
  s1: { type: "URLTest", now: "Main", all: ["Main"], history: [] } } }
const providers = { providers: {
  s2: { proxies: [{ name: "LTE_1", history: [{ delay: 300 }] }, { name: "LTE_3", history: [{ delay: 80 }, { delay: 45 }] }] },
  s1: { proxies: [{ name: "Main", history: [] }] },
  default: { proxies: [] } } }
const stt = M.status({ tun: { enable: true } }, proxies, providers)
assert.deepStrictEqual(stt, { tun: true, group: "s2", server: "LTE_3", delay: 45, counts: { s2: 2, s1: 1 } })
assert.deepStrictEqual(M.status(null, null, null), { tun: false, group: "", server: "", delay: -1, counts: {} })
// a server not tested yet: -1, not 0 (0 means the test failed)
assert.strictEqual(M.status({}, proxies, { providers: {} }).delay, -1)
// view
assert.deepStrictEqual(M.view(cs, stt, true), { kind: "on", name: "example", server: "LTE_3", delay: 45 })
assert.strictEqual(M.view(cs, stt, false).kind, "down")
assert.strictEqual(M.view(M.defaults("k"), stt, true).kind, "empty")
assert.strictEqual(M.view(cs, Object.assign({}, stt, { tun: false }), true).kind, "off")
assert.strictEqual(M.view(cs, Object.assign({}, stt, { counts: { s2: 0 } }), true).kind, "nosrv")
assert.strictEqual(M.view(cs, Object.assign({}, stt, { delay: 0 }), true).kind, "dead")
assert.ok(M.isError({ kind: "dead" }) && M.isError({ kind: "down" }) && M.isError({ kind: "nosrv" }) && !M.isError({ kind: "off" }))
// orange: a change being applied, a server not tested yet, a dead one while the quick retries run
assert.ok(M.isConnecting({ kind: "off" }, true, 0))
assert.ok(M.isConnecting({ kind: "on", delay: -1 }, false, 0))
assert.ok(!M.isConnecting({ kind: "on", delay: 45 }, false, 0))
for (const kind of ["dead", "nosrv"]) {
  assert.ok(M.isConnecting({ kind }, false, 2))
  assert.ok(!M.isConnecting({ kind }, false, 3))
}
for (const kind of ["off", "empty", "down"]) assert.ok(!M.isConnecting({ kind }, false, 0))
// a globe: on — md-web, off (or nothing to turn on) — md-web_off, error — md-web_cancel
assert.strictEqual(M.glyph({ kind: "on" }), "\u{F059F}")
for (const kind of ["off", "empty"]) assert.strictEqual(M.glyph({ kind }), "\u{F0A8E}")
for (const kind of ["dead", "down", "nosrv"]) assert.strictEqual(M.glyph({ kind }), "\u{F1790}")
const trEn = (t, ...a) => a.reduce((s, x, i) => s.split("%" + (i + 1)).join(x), t)
// the row marked in use: the fallback's pick, not the hand-picked one; that one while mihomo says nothing
assert.strictEqual(M.inUse({ active: "s1" }, { group: "s2" }), "s2")
assert.strictEqual(M.inUse({ active: "s1" }, { group: "" }), "s1")
// unguarded: only with addresses listed, right after down
assert.strictEqual(M.view(M.patch(cs, { vpnAddresses: ["160.79.104.0/23"] }), stt, true, false).kind, "unguarded")
assert.strictEqual(M.view(M.patch(cs, { vpnAddresses: ["160.79.104.0/23"] }), stt, false, false).kind, "down")
assert.strictEqual(M.view(cs, stt, true, false).kind, "on")
// the view without the guard (Status.linkView: retries, re-checks) never says unguarded
assert.notStrictEqual(M.view(M.patch(cs, { vpnAddresses: ["160.79.104.0/23"] }), stt, true).kind, "unguarded")
assert.ok(M.isError({ kind: "unguarded" }))
assert.strictEqual(M.tooltip({ kind: "unguarded" }, trEn), "VPN: addresses are not protected — systemctl status vpn-guard@$USER")
assert.strictEqual(M.tooltip({ kind: "on", name: "A", server: "B", delay: -1 }, trEn), "VPN: A · B · … ms")
// a one-link subscription is named like its server: say it once
assert.strictEqual(M.tooltip({ kind: "on", name: "A", server: "A", delay: 45 }, trEn), "VPN: A · 45 ms")
// retries
assert.deepStrictEqual([0, 1, 2, 3, 9].map(M.retryDelay), [5000, 15000, 60000, 300000, 300000])

const I = new Function(fs.readFileSync(__dirname + "/I18n.js", "utf8").replace(".pragma library", "") + "; return { TABLES, translator }")()
assert.deepStrictEqual(M.SETTINGS_BLOCKS.map(b => b.key), ["route", "subs", "proxy", "direct", "llm"])
const rows = M.settingsRows(M.patch(cs, {llmFirewall: true}))
assert.deepStrictEqual(rows.slice(0, 3).map(r => r.kind), ["country", "ads", "auto"])
assert.deepStrictEqual(rows.slice(-4).map(r => r.kind), ["llm_enabled", "llm_mode", "llm_ui", "llm_agents"])
const withDom = M.settingsRows(M.addDomain(cs, "proxyDomains", "example.test").state)
const proxyField = withDom.findIndex(r => r.kind === "field" && r.list === "proxyDomains")
const directField = withDom.findIndex(r => r.kind === "field" && r.list === "directDomains")
assert.ok(proxyField >= 0 && directField > proxyField)
assert.ok(withDom.slice(proxyField + 1, directField).some(r =>
  r.kind === "domain" && r.list === "proxyDomains" && r.value === "example.test" && r.block === "proxy"))
assert.strictEqual(M.rowDimmed({kind: "llm_mode"}, M.patch(cs, {llmFirewall: false})), true)
assert.strictEqual(M.rowDimmed({kind: "llm_mode"}, M.patch(cs, {llmFirewall: true})), false)
assert.strictEqual(M.blockSummary("llm", cs, {kind: "ok", text: "работает"}, s => s), "работает")
assert.ok(M.blockSummary("proxy", cs, null, s => s).length > 0)

const trRu = I.translator("ru")
const summarize = (key, fields) => M.blockSummary(key, M.patch(cs, fields), null, trRu)
assert.strictEqual(summarize("route", {country: "ru", blockAds: true}), "Сайты России — напрямую, реклама блокируется")
assert.strictEqual(summarize("route", {country: "", blockAds: false}), "Страна не выбрана, реклама не блокируется")
assert.strictEqual(summarize("subs", {autoSwitch: true}), "При сбое переключается на рабочую подписку")
assert.strictEqual(summarize("subs", {autoSwitch: false}), "Подписка меняется только вручную")
assert.strictEqual(summarize("proxy", {proxyDomains: ["a.test", "b.test"], vpnAddresses: ["192.0.2.0/24"]}), "2 домена и 1 сеть")
assert.strictEqual(summarize("proxy", {proxyDomains: [], vpnAddresses: []}), "Пусто")
assert.strictEqual(summarize("direct", {directDomains: ["a.test"]}), "1 домен")
assert.strictEqual(summarize("direct", {directDomains: Array.from({length: 11}, (_, i) => i + ".test")}), "11 доменов")
assert.strictEqual(summarize("llm", {llmFirewall: false}), "Выключен — трафик агентов идёт мимо шлюза")
assert.strictEqual(summarize("llm", {llmFirewall: true}), "…")
for (const kind of ["llm_enabled", "llm_mode", "llm_ui", "llm_agents"]) {
  assert.strictEqual(M.rowDimmed({kind}, M.patch(cs, {llmFirewall: false})), kind === "llm_mode" || kind === "llm_ui")
  assert.strictEqual(M.rowDimmed({kind}, M.patch(cs, {llmFirewall: true})), false)
}

const panelQml = fs.readFileSync(__dirname + "/Panel.qml", "utf8")
const rulesPage = panelQml.slice(panelQml.indexOf("id: rulesTab"))
const drawn = [...rulesPage.matchAll(/\bblock: "(\w+)"|\bkey: "(\w+(?::\w+)?)"/g)].map(m => m[1] ? "#" + m[1] : m[2])
assert.deepStrictEqual(drawn, [].concat(...M.SETTINGS_BLOCKS.map(b => ["#" + b.key].concat(b.rows))))
for (const b of M.SETTINGS_BLOCKS) assert.ok(Object.prototype.hasOwnProperty.call(I.TABLES.ru, b.title), b.title)

// Every tr() in the QML and Model.js has a Russian line
for (const f of ["Panel.qml", "Status.qml", "Service.qml", "Model.js"]) {
  if (!fs.existsSync(__dirname + "/" + f)) continue
  for (const m of fs.readFileSync(__dirname + "/" + f, "utf8").matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g))
    assert.ok(Object.prototype.hasOwnProperty.call(I.TABLES.ru, JSON.parse(`"${m[1]}"`)), f + ": no ru for " + m[1])
}

// QML: no own property may reuse a built-in Item/Panel property name — it
// shadows the built-in and reads as undefined (rules.md §9: "state" broke Status.qml,
// id "status" read as Loader.status inside PanelHero's components)
const builtins = ["state", "status", "data", "children", "visible", "enabled", "opacity", "parent", "left", "right", "top", "bottom", "x", "y", "width", "height", "states", "focus", "settings", "opened", "bar"]
for (const f of ["Panel.qml", "Status.qml", "Service.qml"]) {
  if (!fs.existsSync(__dirname + "/" + f)) continue
  for (const m of fs.readFileSync(__dirname + "/" + f, "utf8").matchAll(/^\s*(?:readonly\s+|required\s+)?property\s+\S+\s+(\w+)/gm))
    assert.ok(!builtins.includes(m[1]), f + ": property '" + m[1] + "' shadows a built-in")
  // ids too: components that PanelHero loads (a Loader, which has "status") see Loader's property first
  for (const m of fs.readFileSync(__dirname + "/" + f, "utf8").matchAll(/\bid:\s*(\w+)/g))
    assert.ok(!builtins.includes(m[1]), f + ": id '" + m[1] + "' shadows a built-in")
}

// state.json: a file that does not parse is "broken" — never to be overwritten (it holds the only copy of the keys)
assert.deepStrictEqual(M.parseState("{broken"), { state: M.defaults(""), broken: true })
assert.deepStrictEqual(M.parseState(JSON.stringify(cs)), { state: cs, broken: false })
assert.strictEqual(M.parseState('{"secret":"x"}').broken, false)

// the writer on a fresh machine: ~/.config/mihomo does not exist yet
const fresh = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "vpn-")), "mihomo")
// a failed download (here: no such file) leaves no copy; the country still goes direct by rules
const noNet = Object.assign({}, process.env, M.writerEnv(cs), { CIDRS_URL: "file:///nonexistent" })
cp.execFileSync("sh", ["-c", M.WRITE_SCRIPT, "sh", fresh], { env: noNet, stdio: "ignore" })
assert.ok(!fs.existsSync(fresh + "/cidrs-ru.txt") && !fs.existsSync(fresh + "/cidrs-ru.txt.tmp"))
assert.deepStrictEqual(JSON.parse(fs.readFileSync(fresh + "/config.yaml", "utf8")).tun["route-exclude-address"], PRIV)
assert.deepStrictEqual(JSON.parse(fs.readFileSync(fresh + "/state.json", "utf8")), cs)
// first run (FIRST_RUN=1) never replaces an existing state.json — another widget (one per monitor) got there first
const other = M.patch(cs, { secret: "other" })
cp.execFileSync("sh", ["-c", M.WRITE_SCRIPT, "sh", fresh], { env: Object.assign({}, process.env, M.writerEnv(other), { FIRST_RUN: "1", CIDRS_URL: noNet.CIDRS_URL }) })
assert.strictEqual(JSON.parse(fs.readFileSync(fresh + "/state.json", "utf8")).secret, "sec")
assert.strictEqual(JSON.parse(fs.readFileSync(fresh + "/config.yaml", "utf8")).secret, "sec")
// writers take turns: one waits while another holds the lock, then writes and releases it
fs.mkdirSync(fresh + "/.lock")
const waiting = cp.spawn("sh", ["-c", M.WRITE_SCRIPT, "sh", fresh], { env: Object.assign({}, process.env, M.writerEnv(other), { CIDRS_URL: noNet.CIDRS_URL }), stdio: "ignore" })
cp.execFileSync("sleep", ["0.5"])
assert.strictEqual(JSON.parse(fs.readFileSync(fresh + "/state.json", "utf8")).secret, "sec")
fs.rmdirSync(fresh + "/.lock")
cp.execFileSync("sh", ["-c", "for i in 1 2 3 4 5 6 7 8 9 10; do [ -d \"$0/.lock\" ] || [ \"$(grep -c other \"$0/state.json\")\" = 0 ] || exit 0; sleep 0.2; done; exit 1", fresh])
waiting.kill()
assert.ok(!fs.existsSync(fresh + "/.lock"))
fs.rmSync(path.dirname(fresh), { recursive: true })

// slurp reads ready-made boxes from stdin when it is not a terminal: a QML Process gives it an
// open pipe, so it must get /dev/null or it waits forever and never shows the selection
assert.ok(/slurp <\s*\/dev\/null/.test(fs.readFileSync(__dirname + "/Panel.qml", "utf8")), "Panel.qml: slurp without </dev/null")

console.log("ok")

// Auto switch off: a plain select, the picked subscription only.
cfg = M.buildConfig(M.patch(cs, { autoSwitch: false }))
assert.deepStrictEqual(cfg["proxy-groups"][0], { name: "VPN", type: "select", proxies: ["s2", "s1"] })
assert.strictEqual(M.defaults("").autoSwitch, true)
console.log("ok autoSwitch")

// Xray JSON subscriptions: one whole Xray config per location; Xray runs them all, mihomo goes through it
const X = new Function(src + "; return { xrayLocations, xrayConfig, xrayChanges, locationOf, setLocation, nextLocation, setLocations, XRAY_PORT, XRAY_BLOCK, PART }")()
const vless = (tag, address) => ({ protocol: "vless", tag, settings: { address, port: 8443, id: "U" },
  streamSettings: { network: "tcp", security: "reality", realitySettings: { serverName: "sni.example", publicKey: "PK", shortId: "ab" } } })
const geoRules = [{ type: "field", domain: ["domain:ya.ru"], outboundTag: "direct" }, { type: "field", ip: ["geoip:ru"], outboundTag: "direct" }]
const xray = [
  { remarks: "🇩🇪 Germany · TCP", outbounds: [vless("de-1", "1.1.1.1"), vless("de-2", "1.1.1.2"), { protocol: "freedom", tag: "direct" }],
    routing: { rules: geoRules.concat([{ type: "field", network: "tcp,udp", balancerTag: "balancer" }]),
      balancers: [{ tag: "balancer", selector: ["de-"], fallbackTag: "de-1", strategy: { type: "leastPing" } }, { tag: "other", selector: ["x"] }] },
    burstObservatory: { subjectSelector: ["de-"], pingConfig: { interval: "1m" } }, dns: { servers: ["8.8.8.8"] }, inbounds: [{ port: 10808, protocol: "mixed" }] },
  // a catch-all straight to an outbound, after a rule with conditions to a balancer
  { remarks: "🇳🇱 Amsterdam", outbounds: [vless("nl-1", "2.2.2.2"), { protocol: "freedom", tag: "direct" }],
    routing: { rules: [{ type: "field", domain: ["x.com"], balancerTag: "b" }, { type: "field", outboundTag: "nl-1" }], balancers: [{ tag: "b" }] },
    burstObservatory: { subjectSelector: ["nl-"] } },
  // no rules at all, no tags: Xray's way — the first outbound
  { outbounds: [Object.assign(vless("", "3.3.3.3"), { tag: undefined })] },
  { remarks: "🇩🇪 Germany · TCP", outbounds: [vless("de-9", "9.9.9.9")] }]
const locs = X.xrayLocations(JSON.stringify(xray))
assert.deepStrictEqual(locs.map(l => l.name), ["🇩🇪 Germany · TCP", "🇳🇱 Amsterdam", "3", "🇩🇪 Germany · TCP 4"])
// the catch-all rule and its balancer only: what goes direct is mihomo's to decide
assert.deepStrictEqual(locs[0].rule, { balancerTag: "balancer" })
assert.deepStrictEqual(locs[0].balancers.map(b => b.tag), ["balancer"])
assert.deepStrictEqual([locs[1].rule, locs[1].balancers], [{ outboundTag: "nl-1" }, []])
assert.deepStrictEqual([locs[2].rule, locs[2].balancers, locs[2].observatory], [null, [], null])
// not Xray JSON: links, base64, Clash YAML, other JSON
for (const body of ["vless://a@b:1#c\n", "dmxlc3M6Ly9h", "proxies:\n  - name: a\n", "{}", "[]", "[1]"]) assert.strictEqual(X.xrayLocations(body), null)
// the subscription: kind xray, any location (the fastest); a block of ports of its own when added
const xsub = M.urlSubscription("https://sub.example.com/x", "HTTP/1.1 200 OK\nprofile-title: base64:4pqhIFRVUkJP\nprofile-update-interval: 1\n\n" + JSON.stringify(xray))
assert.deepStrictEqual([xsub.kind, xsub.name, xsub.interval, xsub.location, xsub.locations.length], ["xray", "⚡ TURBO", 3600, "", 4])
let xs = M.addSubscription(M.defaults("sec"), a).state
xs = M.addSubscription(xs, xsub).state
xs = M.addSubscription(xs, Object.assign({}, xsub, { id: "sx2" })).state
assert.deepStrictEqual(xs.subscriptions.map(s => s.port), [undefined, X.XRAY_PORT, X.XRAY_PORT + X.XRAY_BLOCK])
assert.strictEqual(xsub.port, undefined)
// VPN-only addresses: an IPv4/IPv6 address or network, never wider than /8, /16
assert.strictEqual(M.normalizeAddress(" 160.79.104.10 "), "160.79.104.10/32")
assert.strictEqual(M.normalizeAddress("160.79.104.0/23"), "160.79.104.0/23")
assert.strictEqual(M.normalizeAddress("2607:6BC0::/48"), "2607:6bc0::/48")
assert.strictEqual(M.normalizeAddress("2607:6bc0::10"), "2607:6bc0::10/128")
assert.strictEqual(M.normalizeAddress("1:2:3:4:5:6:7:8"), "1:2:3:4:5:6:7:8/128")
for (const bad of ["", "api.anthropic.com", "256.1.1.1", "1.2.3", "01.2.3.4", "1.2.3.4/33", "0.0.0.0/0", "1.0.0.0/7",
  "::/0", "2607::/15", "1::2::3", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7::8:9", ":1::", "12345::", "1.2.3.4/24; flush ruleset", "1.2.3.4 /24"])
  assert.strictEqual(M.normalizeAddress(bad), "", bad)
assert.strictEqual(M.addAddress(M.defaults("k"), "x").error, "invalid")
// private networks: the guard lets them out anyway, so the widget refuses them
for (const p of ["10.0.0.0/8", "10.1.2.3", "172.20.0.0/16", "192.168.0.1", "100.64.0.0/10",
  "127.0.0.1", "169.254.1.1", "192.0.0.0/8", "fd00::1", "fc00::/16", "fe80::1", "::1", "0:1::/32"])
  assert.strictEqual(M.addAddress(M.defaults("k"), p).error, "private", p)
for (const p of ["8.8.8.8", "100.128.0.0/16", "172.32.0.0/16", "11.0.0.0/8", "2607:6bc0::/48", "fe00::/16", "fec0::/16"])
  assert.strictEqual(M.addAddress(M.defaults("k"), p).error, "", p)
const va = M.addAddress(M.defaults("k"), "160.79.104.0/23").state
assert.deepStrictEqual(va.vpnAddresses, ["160.79.104.0/23"])
assert.strictEqual(M.addAddress(va, " 160.79.104.0/23").error, "exists")
assert.deepStrictEqual(M.removeAddress(va, "160.79.104.0/23").vpnAddresses, [])
// rules: the list first, before xray and directApps; IPv6 as IP-CIDR6; no DNS lookup
const vx = M.addAddress(M.addAddress(xs, "160.79.104.0/23").state, "2607:6bc0::/48").state
// При выключенном файрволе схема конфига и группы остаются прежними.
const before = M.buildConfig(cs)
assert.ok(!("proxies" in before))
assert.deepStrictEqual(Object.keys(before),
  ["mode", "log-level", "ipv6", "external-controller", "secret", "profile", "dns", "sniffer", "tun", "proxy-providers", "proxy-groups", "rules"])
assert.strictEqual(before["proxy-groups"].length, 3)
// В режиме пропуска резервный выход — VPN.
const c = M.buildConfig(M.patch(cs, { llmFirewall: true }))
assert.deepStrictEqual(c.proxies, [{ name: "llm-firewall", type: "http", server: "127.0.0.1", port: 47080 }])
assert.strictEqual(c["proxy-groups"][1].name, "LLM")
assert.deepStrictEqual(c["proxy-groups"][1].proxies, ["llm-firewall", "VPN"])
assert.strictEqual(c["proxy-groups"][1].url, "https://www.gstatic.com/generate_204")
assert.strictEqual(c.rules[0], "AND,((DOMAIN-SUFFIX,api.anthropic.com),(PROCESS-NAME,claude)),LLM")
assert.strictEqual(c.rules[1], "AND,((DOMAIN-SUFFIX,api.anthropic.com),(PROCESS-NAME,codex)),LLM")
// По умолчанию 10 хостов на 3 агента (claude, codex, agy).
assert.strictEqual(c.rules.filter(r => r.startsWith("AND,")).length, 30)
assert.ok(c.rules.includes("AND,((DOMAIN-SUFFIX,daily-cloudcode-pa.googleapis.com),(PROCESS-NAME,agy)),LLM"))
assert.deepStrictEqual(M.defaults("k").llmFirewallAgents, ["claude", "codex", "agy"])
assert.deepStrictEqual(M.defaults("k").llmFirewallHosts.slice(-2), ["daily-cloudcode-pa.googleapis.com", "cloudcode-pa.googleapis.com"])
// В режиме обрыва правила ведут прямо в шлюз.
const k = M.buildConfig(M.patch(cs, { llmFirewall: true, llmFirewallFailOpen: false }))
assert.ok(!k["proxy-groups"].some(g => g.name === "LLM"))
assert.ok(k.rules[0].endsWith(",llm-firewall"))
// Правила Xray и сетей VPN идут после LLM-правил.
const x = M.buildConfig(M.patch(vx, { llmFirewall: true }))
assert.ok(x.rules.findIndex(r => r.startsWith("PROCESS-NAME,xray")) > 15)
assert.ok(x.rules.indexOf("IP-CIDR,160.79.104.0/23,VPN,no-resolve") > 15)
// Пустой список агентов или хостов исключает перехват.
assert.deepStrictEqual(M.buildConfig(M.patch(cs, { llmFirewall: true, llmFirewallAgents: [] })), before)
assert.deepStrictEqual(M.buildConfig(M.patch(cs, { llmFirewall: true, llmFirewallHosts: [] })), before)
assert.deepStrictEqual(M.buildConfig(vx).rules.slice(0, 3),
  ["IP-CIDR,160.79.104.0/23,VPN,no-resolve", "IP-CIDR6,2607:6bc0::/48,VPN,no-resolve", "PROCESS-NAME,xray,DIRECT"])
const S = M.patch(cs, {enabled: true, llmFirewall: true});
const T = {tun: true};
assert.strictEqual(M.llmFirewallStatus(M.patch(S, {llmFirewall: false}), T, true, false, true, "llm-firewall", null, trEn).kind, "off");
assert.strictEqual(M.llmFirewallStatus(M.patch(S, {enabled: false}), {tun: false}, true, false, false, "", null, trEn).kind, "vpn-off");
assert.strictEqual(M.llmFirewallStatus(S, T, false, false, false, "", null, trEn), null);                        // API mihomo молчит
assert.strictEqual(M.llmFirewallStatus(S, T, true, true, true, "", null, trEn), null);                           // перезапуск из commit
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, true, "", null, trEn), null);  // commit: state.json новый, mihomo ещё без LLM
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, false, "", null, trEn), null); // то же при мёртвой службе: тревога после перезапуска
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, false, "VPN", null, trEn).kind, "bypass");             // Review Focus 2
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, true, "VPN", null, trEn).kind, "bypass");              // служба жива, группа переключилась
assert.strictEqual(M.llmFirewallStatus(M.patch(S, {llmFirewallFailOpen: false}), T, true, false, false, "", null, trEn).kind, "blocked"); // Review Focus 4
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, true, "llm-firewall", {findings_24h: 3, unlabeled_groups: 2, mitm_hosts: S.llmFirewallHosts}, trEn).kind, "ok");
assert.strictEqual(M.llmFirewallStatus(S, T, true, false, true, "llm-firewall", {findings_24h: 0, unlabeled_groups: 0, mitm_hosts: ["api.anthropic.com"]}, trEn).kind, "hosts-mismatch");
assert.strictEqual(M.llmFirewallStatus(M.patch(S, {llmFirewallAgents: []}), T, true, false, true, "", null, trEn).kind, "no-agents");
assert.strictEqual(M.llmFirewallShouldNotify("ok", "bypass"), true);
assert.strictEqual(M.llmFirewallShouldNotify("bypass", "bypass"), false);

const statusQml = fs.readFileSync(__dirname + "/Status.qml", "utf8")
// Опрос службы может застать перезапуск mihomo до подъёма TUN.
{
  const finishPoll = new Function("root", "Model", "svcActive", "data", statusQml.match(/^  function finishLlmPoll\(svcActive, data\) \{\n([\s\S]*?)^  \}/m)[1])
  const alerts = []
  const monitor = { saved: S, quiet: false, llmFirewallView: null, tr: trEn, llmAlert(text) { alerts.push(text) } }
  for (const [st, groupNow] of [[T, "VPN"], [{tun: false}, ""], [T, "VPN"]]) {
    monitor.llmPoll = { saved: S, st, groupNow }
    finishPoll(monitor, M, false, null)
  }
  assert.strictEqual(alerts.length, 1, "gateway outage already announced before TUN restarted")
  assert.strictEqual(M.llmFirewallStatus(S, {tun: false}, true, false, false, "", null, trEn), null)
}

// Смена режима должна сразу убрать старый статус, даже если опрос не ответил.
const loadStatus = new Function("root", "Model", "text", statusQml.match(/^    onLoaded: \{\n([\s\S]*?)^    \}/m)[1])
const off = M.patch(S, {llmFirewall: false})
const closed = M.patch(S, {llmFirewallFailOpen: false})
for (const [name, saved, next, expected] of [
  ["enabled", off, S, null],
  ["fail closed", S, closed, null],
  ["fail open", closed, S, null],
  ["same mode", S, M.patch(S, {blockAds: !S.blockAds}), "bypass"],
  ["disabled", S, off, "off"]
]) {
  const previous = M.llmFirewallStatus(saved, T, true, false, false, "VPN", null, trEn)
  const root = {saved, st: T, llmWatch: true, llmFirewallView: previous, tr: trEn, loadedFile() {}, poll() {}}
  loadStatus(root, M, () => JSON.stringify(next))
  assert.strictEqual(root.llmFirewallView?.kind ?? null, expected, name)
}

// Опрос выключенного файрвола не запускает запросы или проверку службы.
{
  const pollStatus = new Function("root", "Model", "llmServiceCheck", statusQml.match(/^  function poll\(\) \{\n([\s\S]*?)^  \}/m)[1])
  const requests = []
  const serviceCheck = { running: false }
  const monitor = {
    loaded: true, saved: off, llmWatch: true, llmPollSeq: 0, tr: trEn,
    call(method, path, body, done) { requests.push(path); done(true, {}) },
    loadedFile() {},
    poll() { pollStatus(this, M, serviceCheck) }
  }
  monitor.poll()
  assert.deepStrictEqual([requests, serviceCheck.running], [[], false], "disabled firewall monitor")

  loadStatus(monitor, M, () => JSON.stringify(S))
  assert.deepStrictEqual([requests.splice(0), serviceCheck.running], [["/configs", "/proxies"], true], "re-enabled firewall monitor")

  const widget = { ...monitor, saved: off, llmWatch: false, llmPoll: null, polled() {} }
  serviceCheck.running = false
  widget.poll()
  assert.deepStrictEqual([requests, serviceCheck.running], [["/configs", "/proxies", "/providers/proxies"], false], "regular VPN widget")
}

assert.strictEqual(M.llmFirewallChangeNotify(null, {last_change_id: 5, last_change: "settings: retention_days"}, trEn), null);
assert.ok(M.llmFirewallChangeNotify(5, {last_change_id: 6, last_change: "settings: retention_days"}, trEn).includes("retention_days"));
assert.strictEqual(M.llmFirewallChangeNotify(6, {last_change_id: 6, last_change: "x"}, trEn), null);
assert.strictEqual(M.buildConfig(xs).rules[0], "PROCESS-NAME,xray,DIRECT")
assert.strictEqual(M.buildConfig(xs).tun.device, "Meta")
// the guard's list file: a network per line; empty when the list is
assert.strictEqual(M.files(vx).find(f => f.path === "vpn-addresses.txt").data, "160.79.104.0/23\n2607:6bc0::/48\n")
assert.strictEqual(M.files(xs).find(f => f.path === "vpn-addresses.txt").data, "")
// and the "always through VPN" domains, whose DNS it sends through the VPN
assert.strictEqual(M.files(M.patch(xs, { proxyDomains: ["anthropic.com", "claude.ai"] })).find(f => f.path === "vpn-domains.txt").data, "anthropic.com\nclaude.ai\n")
// a state.json from before keeps nothing of the programs list
assert.ok(!("vpnApps" in M.load('{"vpnApps":["curl"]}')))
// Xray: every location behind a SOCKS port of its own, the API secret the password; tags by location
const xc = X.xrayConfig(xs.subscriptions[1], "sec")
assert.deepStrictEqual(xc.inbounds.map(i => [i.tag, i.listen, i.port]), [0, 1, 2, 3].map(i => [i + "-in", "127.0.0.1", X.XRAY_PORT + i]))
assert.deepStrictEqual(xc.inbounds[0].settings, { auth: "password", accounts: [{ user: "vpn", pass: "sec" }], udp: true })
assert.deepStrictEqual(xc.outbounds.map(o => o.tag), ["0-de-1", "0-de-2", "0-direct", "1-nl-1", "1-direct", "2-o0", "3-de-9"])
assert.strictEqual(xc.outbounds[0].settings.address, "1.1.1.1")
assert.deepStrictEqual(xc.routing.rules, [
  { type: "field", inboundTag: ["0-in"], balancerTag: "0-balancer" }, { type: "field", inboundTag: ["1-in"], outboundTag: "1-nl-1" },
  { type: "field", inboundTag: ["2-in"], outboundTag: "2-o0" }, { type: "field", inboundTag: ["3-in"], outboundTag: "3-de-9" }])
assert.deepStrictEqual(xc.routing.balancers, [{ tag: "0-balancer", selector: ["0-de-"], fallbackTag: "0-de-1", strategy: { type: "leastPing" } }])
assert.deepStrictEqual(xc.burstObservatory, { subjectSelector: ["0-de-", "1-nl-"], pingConfig: { interval: "1m" } })
assert.ok(!("dns" in xc))
// the stored locations stay as they came
assert.strictEqual(xs.subscriptions[1].locations[0].outbounds[0].tag, "de-1")
// mihomo: a SOCKS server per location, named after it; Xray's own traffic goes direct
const xfiles = M.files(xs)
assert.deepStrictEqual(xfiles.map(f => f.path), ["state.json", "config.yaml", "links/sa.txt", "xray/" + xsub.id + ".json", "links/" + xsub.id + ".txt", "xray/sx2.json", "links/sx2.txt", "vpn-addresses.txt", "vpn-domains.txt"])
assert.deepStrictEqual(JSON.parse(xfiles[3].data), xc)
const xproxies = st => JSON.parse(M.files(st).find(f => f.path === "links/" + xsub.id + ".txt").data).proxies
assert.deepStrictEqual(xproxies(xs)[1], { name: "🇳🇱 Amsterdam", type: "socks5", server: "127.0.0.1", port: X.XRAY_PORT + 1,
  username: "vpn", password: "sec", udp: true })
assert.deepStrictEqual(xproxies(xs).map(p => p.name), locs.map(l => l.name))
const xcfg = M.buildConfig(xs)
assert.deepStrictEqual(xcfg["proxy-providers"][xsub.id], { type: "file", path: "./links/" + xsub.id + ".txt" })
assert.strictEqual(xcfg.rules[0], "PROCESS-NAME,xray,DIRECT")
assert.ok(!M.buildConfig(M.addSubscription(M.defaults("k"), a).state).rules.includes("PROCESS-NAME,xray,DIRECT"))
assert.ok(!M.writerEnv(xs).KEEP_SUBS.includes(xsub.id))
// picking a location: mihomo gets that one only; Xray stays as it is
assert.strictEqual(X.setLocation(xs, xsub.id, "nope"), xs)
assert.strictEqual(X.setLocation(xs, xsub.id, ""), xs)
assert.strictEqual(X.setLocation(xs, "nope", "🇳🇱 Amsterdam"), xs)
assert.strictEqual(X.setLocation(xs, "sa", ""), xs)
const xs2 = X.setLocation(xs, xsub.id, "🇳🇱 Amsterdam")
assert.deepStrictEqual(xproxies(xs2).map(p => [p.name, p.port]), [["🇳🇱 Amsterdam", X.XRAY_PORT + 1]])
assert.strictEqual(X.locationOf(xs2.subscriptions[1]).name, "🇳🇱 Amsterdam")
assert.strictEqual(X.locationOf(xs.subscriptions[1]), null)
assert.deepStrictEqual(xproxies(X.setLocation(xs2, xsub.id, "")).length, 4)
// Xray restarts only where its config changed (servers, ports, secret); a removed subscription's Xray stops
assert.deepStrictEqual(X.xrayChanges(xs, xs2), { restart: [], stop: [] })
assert.deepStrictEqual(X.xrayChanges(M.defaults("sec"), xs), { restart: [xsub.id, "sx2"], stop: [] })
assert.deepStrictEqual(X.xrayChanges(xs, M.removeSubscription(xs, "sx2")), { restart: [], stop: ["sx2"] })
assert.deepStrictEqual(X.xrayChanges(xs, M.patch(xs, { secret: "new" })), { restart: [xsub.id, "sx2"], stop: [] })
assert.deepStrictEqual(X.xrayChanges(xs, X.setLocations(xs, xsub.id, locs.slice(1))), { restart: [xsub.id], stop: [] })
// ←/→: any, then the locations, round
assert.deepStrictEqual([1, 2, -1, 5].map(s => X.nextLocation(xs.subscriptions[1], s)), ["🇩🇪 Germany · TCP", "🇳🇱 Amsterdam", "🇩🇪 Germany · TCP 4", ""])
assert.deepStrictEqual([1, -2].map(s => X.nextLocation(xs2.subscriptions[1], s)), ["3", ""])
// a fresh download keeps the picked location while it is there, else any
assert.strictEqual(X.setLocations(xs2, xsub.id, locs.slice(1)).subscriptions[1].location, "🇳🇱 Amsterdam")
assert.strictEqual(X.setLocations(xs2, xsub.id, [locs[2]]).subscriptions[1].location, "")
// the writer: a state.json past one environment variable goes in parts, emoji intact; xray/ is cleaned like links/
const big = M.patch(xs, { directDomains: Array.from({ length: 9000 }, (_, i) => "d" + i + ".example.com") })
big.subscriptions[1].name = "x".repeat(X.PART - 30) + "🇩🇪"
const benv = M.writerEnv(big)
assert.ok(Number(benv.FILE_0_PARTS) > 3)
assert.ok(Object.keys(benv).filter(k => /_DATA_/.test(k)).every(k => benv[k].length <= X.PART && !/[\uD800-\uDBFF]$/.test(benv[k])))
const xdir = fs.mkdtempSync(path.join(os.tmpdir(), "vpn-"))
fs.mkdirSync(xdir + "/xray"); fs.writeFileSync(xdir + "/xray/gone.json", "secret")
cp.execFileSync("sh", ["-c", M.WRITE_SCRIPT, "sh", xdir], { env: Object.assign({}, process.env, benv, { CIDRS_URL: "" }) })
assert.deepStrictEqual(JSON.parse(fs.readFileSync(xdir + "/state.json", "utf8")), big)
assert.deepStrictEqual(fs.readdirSync(xdir + "/xray").sort(), [xsub.id + ".json", "sx2.json"])
assert.strictEqual(fs.statSync(xdir + "/xray/sx2.json").mode & 0o777, 0o600)
fs.rmSync(xdir, { recursive: true })
// Auto skips a location of the country that goes direct anyway: it exits there, blocked sites stay blocked
const home = M.addSubscription(M.defaults("sec"), M.urlSubscription("https://h/x", "HTTP/1.1 200 OK\n\n" + JSON.stringify(
  [{ remarks: "🇩🇪 Germany", outbounds: [vless("a", "1.1.1.1")] }, { remarks: "🇷🇺 Россия · Госуслуги", outbounds: [vless("b", "2.2.2.2")] }]))).state
const hid = home.subscriptions[0].id
const hnames = st => JSON.parse(M.files(st).find(f => f.path === "links/" + hid + ".txt").data).proxies.map(p => p.name)
assert.deepStrictEqual(hnames(home), ["🇩🇪 Germany"])
assert.deepStrictEqual(hnames(M.patch(home, { country: "" })), ["🇩🇪 Germany", "🇷🇺 Россия · Госуслуги"])
assert.deepStrictEqual(hnames(X.setLocation(home, hid, "🇷🇺 Россия · Госуслуги")), ["🇷🇺 Россия · Госуслуги"])
// Xray still runs it: picking it restarts nothing
assert.strictEqual(X.xrayConfig(home.subscriptions[0], "s").inbounds.length, 2)
console.log("ok xray")

// polkit: the restart rule as before; DNS only of mihomo's own TUN, only for mihomo@<user>
const rules = []
new Function("polkit", fs.readFileSync(__dirname + "/systemd/50-mihomo-restart.rules", "utf8"))({ Result: { YES: "yes" }, addRule: f => rules.push(f) })
const pk = (id, details, subject) => {
  const action = { id, lookup: k => details[k] }
  for (const r of rules) { const v = r(action, subject); if (v !== undefined) return v }
}
const svc = { user: "u", system_unit: "mihomo@u.service", local: false, active: false }
for (const a of ["set-dns-servers", "set-domains", "set-default-route", "revert"])
  assert.strictEqual(pk("org.freedesktop.resolve1." + a, { interface: "Meta" }, svc), "yes", a)
assert.strictEqual(pk("org.freedesktop.resolve1.set-domains", { interface: "wlp0s20f3" }, svc), undefined)
assert.strictEqual(pk("org.freedesktop.resolve1.set-domains", { interface: "Meta" }, Object.assign({}, svc, { system_unit: "evil.service" })), undefined)
assert.strictEqual(pk("org.freedesktop.resolve1.set-domains", { interface: "Meta" }, Object.assign({}, svc, { system_unit: "mihomo@root.service" })), undefined)
assert.strictEqual(pk("org.freedesktop.resolve1.set-dnssec", { interface: "Meta" }, svc), undefined)
const desk = { user: "u", local: true, active: true }
assert.strictEqual(pk("org.freedesktop.systemd1.manage-units", { unit: "mihomo@u.service", verb: "restart" }, desk), "yes")
assert.strictEqual(pk("org.freedesktop.systemd1.manage-units", { unit: "mihomo@u.service", verb: "stop" }, desk), undefined)
assert.strictEqual(pk("org.freedesktop.systemd1.manage-units", { unit: "vpn-guard@u.service", verb: "reload" }, desk), "yes")
console.log("ok polkit")
