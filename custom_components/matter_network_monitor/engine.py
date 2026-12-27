"""Pure, deterministic analysis. All timestamps in seconds except graph revision."""

from collections import Counter, defaultdict

QUALITY = {"none": 0, "weak": 1, "medium": 2, "strong": 3}
ROUTERS = {"router", "leader"}
LEAVES = {"end_device", "sleepy_end_device", "reed"}
DAY = 86400
DEFAULT = {
    "grace": 10,
    "offline": 5,
    "weak": 30,
    "repeats": 4,
    "load": 12,
    "notices": True,
    "recovery": True,
    "push": "",
}


def summarize(edge):
    directions = [edge.get(k) or {} for k in ("source_to_target", "target_to_source")]
    strengths = [
        QUALITY[d["strength"]] for d in directions if d.get("strength") in QUALITY
    ]
    signal = [
        d["rssi"]
        for d in directions
        if isinstance(d.get("rssi"), int) and -126 <= d["rssi"] < 0
    ]
    return min(strengths, default=QUALITY.get(edge.get("strength"))), min(
        signal, default=None
    )


def thread_evidence(devices, routers):
    """Match child flags locally. Never publish PAN IDs or extended addresses."""
    meshes = {}
    groups = {}
    parents = defaultdict(set)
    addresses = {}
    for i, d in devices.items():
        data = d.get("_thread", {})
        pan = data.get(4)
        if type(pan) is int and 0 < pan < 2**64 - 1:
            groups[i] = meshes.setdefault(pan, i)
        if not d["online"]:
            continue
        address = data.get(63)
        if type(address) is int and 0 < address < 2**64 - 1:
            addresses[address] = i if address not in addresses else None
        table = data.get(7)
        if i not in routers or not isinstance(table, list):
            continue
        for row in table:
            if not isinstance(row, dict):
                continue
            child = row.get("13", row.get(13, row.get("isChild")))
            addr = row.get("0", row.get(0, row.get("extAddress")))
            if child is True and type(addr) is int:
                parents[addr].add(i)
    return groups, {i: parents[a] for a, i in addresses.items() if i and a in parents}


def analyze(devices, graph, history, now, start, options):
    cfg = DEFAULT | options
    ready = now - start >= cfg["grace"] * 60
    topo = {n["id"]: n for n in graph.get("nodes", [])}
    routers = {
        i
        for i, n in topo.items()
        if n.get("role") in ROUTERS or n.get("kind") == "border_router"
    }
    borders = {i for i, n in topo.items() if n.get("kind") == "border_router"}
    groups, reports = thread_evidence(devices, routers)
    nearby = defaultdict(dict)
    for e in graph.get("connections", []):
        a, b = e["source"], e["target"]
        if (
            e.get("network") != "thread"
            or e.get("via_route_table")
            or (e.get("path_cost") or 1) > 1
        ):
            continue
        nearby[a][b] = nearby[b][a] = summarize(e)

    def label(i):
        d = devices.get(i, {})
        n = topo.get(i, {})
        return (
            d.get("name")
            or n.get("host_name")
            or n.get("model_name")
            or ("Border Router" if i in borders else "Unbekannter Nachbar")
        )

    def location(i):
        d = devices.get(i, {})
        return " · ".join(filter(None, [label(i), d.get("area"), d.get("floor")]))

    rows = {}
    messages = []
    weak_alerts = {}
    muted = options.get("muted", {})
    tips = []
    children = Counter()
    for i, d in devices.items():
        n = topo.get(i, {})
        role = n.get("role")
        leaf = role in LEAVES
        links = {
            k: v
            for k, v in nearby[i].items()
            if (
                k in routers
                or (leaf and topo.get(k, {}).get("kind") == "thread_unknown")
            )
            and devices.get(k, {}).get("online", True)
        }
        observed = {k: v for k, v in links.items() if v[0] is not None}
        best = max(observed, key=lambda k: observed[k][0], default=None)
        quality, rssi = observed.get(best, (None, None))
        candidates = reports.get(i, set()) if leaf else set()
        peer = next(iter(links)) if leaf and len(links) == 1 else None
        if candidates:
            parent = next(iter(candidates))
            peer = parent if len(candidates) == 1 and parent in links else None
        if peer and i in groups and peer in groups and groups[i] != groups[peer]:
            peer = None
        if peer:
            quality, rssi = links[peer]
        online = d["online"]
        if not online:
            quality = rssi = peer = None
        if peer:
            children[peer] += 1
        h = history.setdefault(i, {})
        if peer and h.get("peer") and peer != h["peer"]:
            h.setdefault("moves", []).append(now)
        if peer:
            h["peer"] = peer
        if not online:
            h.setdefault("since", now)
        else:
            h.pop("since", None)
        if quality in (0, 1) and len(observed) == len(links):
            if "low" not in h:
                h.update(low=now, revision=graph.get("collected_at"))
            if graph.get("collected_at") != h["revision"]:
                h["confirmed"] = True
        else:
            for field in ("low", "revision", "confirmed"):
                h.pop(field, None)
        down = not online and ready and now - h["since"] >= 60 * cfg["offline"]
        weak = bool(ready and h.get("confirmed") and now - h["low"] >= 60 * cfg["weak"])
        if down and not h.get("down"):
            h.setdefault("fail", []).append(now)
        for key in ("moves", "fail"):
            h[key] = [t for t in h.get(key, []) if now - DAY < t <= now]
        unstable = len(h["fail"]) >= cfg["repeats"]
        mode = muted.get(i, "on")
        if ready:
            for key, active, title in (
                ("down", down, "Offline"),
                ("unstable", unstable, "Wiederholte Ausfälle"),
                ("weak", weak, "Schwacher Thread-Link"),
            ):
                if mode != "all" and not (key == "weak" and mode == "weak"):
                    if active and not h.get(key):
                        if key == "weak":
                            weak_alerts[len(messages)] = i
                        messages.append(f"{title} · {location(i)}")
                    if key == "down" and online and h.get(key) and cfg["recovery"]:
                        messages.append(f"Wieder online · {location(i)}")
                if key != "down" or online or down:
                    h[key] = active
        if weak:
            target = (
                f" zwischen {location(i)} und {location(peer)}"
                if peer
                else f" nahe {location(i)}"
            )
            tips.append(
                f"Thread-Router{target} testweise umstellen oder ergänzen. Danach beide Funkrichtungen prüfen."
            )
        if unstable:
            tips.append(
                f"{location(i)} · Energieversorgung und Funkumgebung prüfen. {len(h['fail'])} bestätigte Ausfälle in 24 h."
            )
        if len(h["moves"]) >= 3:
            tips.append(
                f"{location(i)} · Häufig wechselnde Nachbarn. Standort und Störquellen prüfen."
            )
        rows[i] = dict(
            node_id=i,
            notification_mode=mode,
            **{key: val for key, val in d.items() if key != "_thread"},
            role=role,
            network=n.get("network_type"),
            quality=quality,
            rssi=rssi,
            weak=weak,
            down=down,
            unstable=unstable,
            peer=label(peer) if peer else None,
            peer_id=peer if peer in devices and peer in routers else None,
            peer_reported=bool(peer and candidates),
            mesh_group=groups.get(i),
            last_move=h["moves"][-1] if h["moves"] else None,
            neighbors=len(nearby[i]),
            moves=len(h["moves"]),
            failures=len(h["fail"]),
            since=h.get("since"),
            links=[
                {
                    "name": label(k),
                    "quality": q,
                    "rssi": s,
                    "node_id": k if k in devices else None,
                }
                for k, (q, s) in links.items()
            ],
        )
    for k, count in children.items():
        if count >= cfg["load"]:
            tips.append(
                f"{location(k)} · {count} Endgeräte mit nur diesem sichtbaren Nachbarn. Alternative Abdeckung prüfen."
            )
    for key in ("area", "floor"):
        for place, count in Counter(
            r.get(key) for r in rows.values() if r["weak"]
        ).items():
            if place and count >= 2:
                tips.append(
                    f"{place} · {count} schwache Geräte. Gemeinsamen Funkweg prüfen."
                )
    pans = {
        n.get("ext_pan_id")
        for n in topo.values()
        if n.get("ext_pan_id") and n.get("network_type") == "thread"
    }
    if len(pans) > 1:
        tips.append(
            "Mehrere Thread-Netze sichtbar. Gewünschte Netzzuordnung kontrollieren."
        )
    if graph.get("nodes"):
        infra = history.setdefault("_infra", {})
        for k in borders:
            infra[k] = {"name": label(k)}
        for k, v in list(infra.items()):
            if k in borders:
                continue
            v.setdefault("since", now)
            if ready and now - v["since"] >= 60 * cfg["offline"]:
                tips.append(
                    v["name"]
                    + " · Border Router fehlt in der Karte. Strom und mDNS prüfen."
                )
                if not v.get("sent") and muted.get(k) != "all":
                    messages.append(tips[-1])
                v["sent"] = True
            if now - v["since"] > DAY:
                del infra[k]
    total = len(rows)
    offline = sum(not r["online"] for r in rows.values())
    weak_count = sum(r["weak"] for r in rows.values())
    down_count = sum(r["down"] for r in rows.values())
    if down_count >= 2:
        tips.insert(
            0,
            "Mehrere Ausfälle. Zuerst Stromversorgung, Matter-Server und gemeinsame Router prüfen.",
        )
    for i in list(history):
        if i not in ("_infra", "_trend") and i not in devices:
            del history[i]
    return {
        "rows": rows,
        "tips": tips,
        "events": messages,
        "weak_alerts": weak_alerts,
        "total": total,
        "offline": offline,
        "weak": weak_count,
        "routers": len(routers - borders) if graph else None,
        "borders": len(borders) if graph else None,
        "health": round(100 * (total - offline - weak_count * 0.5) / total)
        if total and graph
        else None,
        "problem": bool(down_count or tips),
        "suggestions": len(tips),
        "map_available": bool(graph),
        "ready": ready,
    }


def trend(history, now, health):
    # Hourly minimum. Gaps remain missing when HA or the topology was unavailable.
    hour = now // 3600
    data = history.setdefault("_trend", {})
    if health is not None:
        data[str(hour)] = min(data.get(str(hour), 100), health)
    history["_trend"] = {k: v for k, v in data.items() if hour - 720 < int(k) <= hour}
    return [history["_trend"].get(str(k)) for k in range(hour - 719, hour + 1)]


def diagnostics(table):
    """Report worst raw percentages across neighbors, never their identifiers."""

    def maximum(tag, name):
        values = []
        for item in table if isinstance(table, list) else []:
            if isinstance(item, dict):
                val = item.get(str(tag), item.get(tag, item.get(name)))
                if type(val) is int and 0 <= val <= 100:
                    values.append(val)
        return max(values, default=None)

    return {
        "frame_error": maximum(8, "frameErrorRate"),
        "message_error": maximum(9, "messageErrorRate"),
    }


def recipients(value):
    """Normalize legacy single-target options and preserve selection order."""
    values = [value] if isinstance(value, str) else value
    if not isinstance(values, (list, tuple)):
        return []
    return list(
        dict.fromkeys(
            item
            for item in values
            if isinstance(item, str)
            and item.startswith("mobile_app_")
            and len(item) > 11
            and item.replace("_", "").isalnum()
        )
    )


def battery(attributes, online, bridge=False):
    """Convert Matter half-percent units exactly like HA's PowerSource sensor."""
    sources = {
        path.split("/")[0]: raw
        for path, raw in attributes.items()
        if isinstance(path, str) and path.endswith("/47/12")
    }
    raw = sources.get("0")
    if "0" not in sources and not bridge and len(sources) == 1:
        raw = next(iter(sources.values()))
    known = "0" in sources or (not bridge and len(sources) == 1)
    percent = raw // 2 if online and type(raw) is int and 0 <= raw <= 200 else None
    return {"has_battery": known, "battery": percent}


def notification_batches(result, history, token_factory):
    """Keep regular events grouped and bind each weak warning to one node."""
    regular = []
    batches = []
    for index, message in enumerate(result["events"]):
        node = result["weak_alerts"].get(index)
        if node is None:
            regular.append(message)
            continue
        token = history[node]["action_token"] = token_factory()
        actions = [
            {"action": f"MNM_{mode}_{token}", "title": title}
            for mode, title in (
                ("weak", "Signalwarnungen dauerhaft aus"),
                ("all", "Dieses Gerät dauerhaft stummschalten"),
            )
        ]
        batches.append((message, actions))
    if regular:
        batches.insert(0, ("\n\n".join(regular), []))
    return batches


def match_action(action, history):
    if not isinstance(action, str):
        return None
    prefix, _, token = action.rpartition("_")
    if prefix not in ("MNM_weak", "MNM_all") or not token:
        return None
    for node, record in history.items():
        if not node.startswith("_") and record.get("action_token") == token:
            return node, prefix[4:]
    return None
