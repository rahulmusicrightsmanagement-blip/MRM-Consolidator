"""v3.0.0 – LNV vs IPRS (step 3) in the Muso vs LNV way: the API of the screen (engine/iprs_review.py).

GET  /api/clients/<id>/iprs-review/   the stage 2 LNV's songs with the IPRS works beside them, the checks and questions
     ?counts=1                        the numbers only (the final LNV step)
     ?preview=<song key>              v3.0.1: Preview in LNV – the rows the song gets in the final LNV
     ?changes=1                       v3.0.1: the Undo section – every change, newest first
     ?form=1                          v3.1.0: Add a song – the fields of the stage 2 LNV (engine/typed.py form)
POST /api/clients/<id>/iprs-review/   {"items": [{"key", "data" | null, "song", "title", "log"}], "stamp"} – answers saved
                                      (null: taken back); a CAE answered "into the IPI / CAE list" is added to the list
                                      {"undo": [change ids]} · {"redo": change id} – v3.0.1
"""
import logging

from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.gzip import gzip_page
from django.views.decorators.http import require_http_methods

from . import team
from .changes import _songs, _with
from .engine import iprs_review, typed
from .engine.iprs import IPRSFormatError, parse_iprs
from .engine.master import MasterFormatError, parse_master
from .engine.normalize import isrc_list, norm_ipi
from .engine.xlsx import read_rows
from .models import Client, IpiName, IpiUpload, IprsAnswer, IprsChange

logger = logging.getLogger(__name__)
KEY_KINDS = ("w:", "t:", "i:", "c:", "done:", "e:", "add:")
LIMIT, NAMED = 1500, 10


def inputs(client):
    """(stage 2 LNV, IPRS file) – either None when it is not there yet."""
    from .views import _iprs_run
    client.hold_masters()
    run = _iprs_run(client)
    return client.compare_master(), (run.active_files()["iprs"] if run else None)


def prepared(client):
    """(master, iprs, prep) – parsed and matched once per pair of files (cached); raises ValueError with why."""
    from .views import ENGINE_VERSION, _cached
    lnv, f = inputs(client)
    if not lnv:
        raise ValueError("Complete Muso vs LNV (step 2) or upload a stage 2 LNV first")
    if not f:
        raise ValueError("Add the client's IPRS report first")
    try:
        master = _cached(f"master-parsed-{lnv.id}-{ENGINE_VERSION}", lambda: parse_master(lnv.file.path))
        iprs = _cached(f"iprs-parsed-{f.id}-{ENGINE_VERSION}", lambda: parse_iprs(f.file.path))
    except (MasterFormatError, IPRSFormatError) as e:
        raise ValueError(str(e)) from e
    prep = _cached(f"iprs-review-{lnv.id}-{f.id}-{ENGINE_VERSION}", lambda: iprs_review.prepare(master, iprs))
    return master, iprs, prep, lnv, f


def answers_of(client):
    return {a.key: a.data for a in client.iprs_answers.all()}


def built(client):
    """(master, iprs, built, lnv, f) – master and iprs with the reviewer's typed values in (v3.0.1)."""
    master, iprs, prep, lnv, f = prepared(client)
    answers = answers_of(client)
    master, iprs, typed = iprs_review.with_edits(master, iprs, answers)
    out = iprs_review.build(master, iprs, prep, answers, client.name, client.ipi)
    out["edits"] = typed
    return master, iprs, out, lnv, f


# ---------------------------------------------------------------- v3.0.1: the change log (Undo, Last updated)

def _log(client, before, after, items, by):
    """One IprsChange per log group (a work's answer, a value typed …) with the answers it really changed."""
    groups = {}
    for i in items:
        k = str(i["key"])[:200]
        if before.get(k) == after.get(k):
            continue
        log = i.get("log") if isinstance(i.get("log"), dict) else {}
        g = groups.setdefault(str(log.get("group") or k)[:300], {"songs": [], "lines": [], "items": []})
        g["songs"] = _songs(g["songs"] + [{"key": i.get("song") or k, "title": i.get("title") or ""}])
        text = str(log.get("text") or k)[:300]
        if text not in g["lines"]:
            g["lines"].append(text)
        g["items"].append({"key": k, "before": before.get(k), "after": after.get(k)})
    IprsChange.objects.bulk_create([IprsChange(client=client, songs=g["songs"], lines=g["lines"][:12], keys=[x["key"] for x in g["items"]],
                                               items=g["items"], by=by) for g in groups.values()])


def _write(client, target, by):
    """Answers set as given: {key: data | None}."""
    gone = [k for k, v in target.items() if v is None]
    if gone:
        IprsAnswer.objects.filter(client=client, key__in=gone).delete()
    now = timezone.now()
    put = [IprsAnswer(client=client, key=k, data=v, by=by, updated_at=now) for k, v in target.items() if v is not None]
    if put:
        IprsAnswer.objects.bulk_create(put, update_conflicts=True, unique_fields=["client", "key"], update_fields=["data", "by", "updated_at"])


def changes(client):
    rows = list(client.iprs_changes.order_by("-id").values("id", "songs", "lines", "keys", "by", "at", "undone_at", "undone_by", "closed")[:LIMIT])
    later = _with(rows)
    return [{"id": r["id"], "songs": r["songs"], "lines": r["lines"], "by": r["by"], "at": r["at"].isoformat(), "closed": r["closed"],
             "undone_at": r["undone_at"].isoformat() if r["undone_at"] else None, "undone_by": r["undone_by"],
             "with": later.get(r["id"], [])} for r in rows]


def updates(client):
    """Last updated: the songs changed last (names, when, by whom, what) and when each song was last changed."""
    seen = {}
    for songs, at, by, undone_at, undone_by, lines in client.iprs_changes.order_by("-id").values_list(
            "songs", "at", "by", "undone_at", "undone_by", "lines")[:5000]:
        when, who, undone = (undone_at, undone_by, True) if undone_at else (at, by, False)
        for s in songs:
            if s.get("key") and (s["key"] not in seen or when > seen[s["key"]]["when"]):
                seen[s["key"]] = {"key": s["key"], "title": s.get("title") or "", "when": when, "by": who,
                                  "what": ("Undone: " if undone else "") + str((lines or [""])[0])}
    newest = sorted(seen.values(), key=lambda x: x["when"], reverse=True)
    return {"last": [{"key": x["key"], "title": x["title"], "at": x["when"].isoformat(), "by": x["by"], "what": x["what"]} for x in newest[:NAMED]],
            "songs": {x["key"]: x["when"].isoformat() for x in newest}}


class Conflict(Exception):
    pass


def undo(client, ids, by):
    with transaction.atomic():
        team.next_rev(client)
        rows = list(client.iprs_changes.select_for_update().filter(closed=False, undone_at__isnull=True).order_by("id"))
        later = _with([{"id": r.id, "keys": r.keys, "undone_at": None, "closed": False} for r in rows])
        want = {i for i in ids if i in later}
        if not want:
            raise Conflict("This change was undone already, or the stage 2 LNV was replaced since.")
        for i in list(want):
            want.update(later[i])
        chosen = [r for r in rows if r.id in want]
        now = answers_of(client)
        target, seen = {}, set()
        for r in reversed(chosen):
            for i in r.items:
                if i["key"] not in seen:
                    seen.add(i["key"])
                    if now.get(i["key"]) != i["after"]:
                        raise Conflict(f"“{(r.lines or ['This change'])[0]}” was changed again since, so it cannot be undone.")
                target[i["key"]] = i["before"]
        _write(client, target, by)
        IprsChange.objects.filter(id__in=want).update(undone_at=timezone.now(), undone_by=by)


def redo(client, change_id, by):
    with transaction.atomic():
        team.next_rev(client)
        r = client.iprs_changes.select_for_update().filter(id=change_id, closed=False, undone_at__isnull=False).first()
        if not r:
            raise Conflict("This change cannot be made again.")
        now = answers_of(client)
        if any(now.get(i["key"]) != i["before"] for i in r.items):
            raise Conflict("The song was changed since, so this cannot be made again by itself.")
        _write(client, {i["key"]: i["after"] for i in r.items}, by)
        IprsChange.objects.create(client=client, songs=r.songs, lines=r.lines, keys=r.keys, items=r.items, by=by)
        r.delete()


def _payload(client, blocked=None):
    rev = team.rev(client)
    try:
        master, iprs, out, lnv, f = built(client)
    except ValueError as e:
        return {"ready": False, "why": str(e), "rev": rev}
    who = {a.key: {"by": a.by, "at": a.updated_at.isoformat()} for a in client.iprs_answers.only("key", "by", "updated_at")}
    return {"ready": True, **out, "who": who, "rev": rev, "blocked": blocked or [], "updates": updates(client),
            "files": {"lnv2": lnv.original_name, "iprs": f.original_name}}


def _add_to_ipi_list(entries, by, client):
    """Names with their IPI from IPRS into the IPI / CAE list (one upload "From IPRS"); a number the list has is left."""
    have = set(IpiName.objects.filter(ipi__in=[e["ipi"] for e in entries]).values_list("ipi", flat=True))
    fresh = {e["ipi"]: e for e in entries if e["ipi"] and e["ipi"] not in have}
    if not fresh:
        return 0
    up = IpiUpload.objects.create(original_name=f"From IPRS – {client.name}"[:255], kind="iprs", uploaded_by=by)
    IpiName.objects.bulk_create([IpiName(key=f"IPRS|{ipi}"[:120], member=f"IPRS-{ipi}"[:40], member_name=e["name"][:300], name=e["name"][:300],
                                         type="PA", ipi=ipi, role=e.get("role", "")[:4], added_in=up, changed_in=up)
                                 for ipi, e in fresh.items()], ignore_conflicts=True)
    up.stats = {"names": len(fresh), "members": len(fresh), "added": len(fresh), "updated": 0, "unchanged": 0, "removed": 0, "kept": 0}
    up.save(update_fields=["stats"])
    return len(fresh)


@gzip_page
@require_http_methods(["GET", "POST"])
def iprs_review_view(request, client_id):
    from .accounts import STAGE2_CLOSED, stage2_open
    if not stage2_open(request.user):   # v3.1.3: Stage 2 is the admins' only, while it is being built
        return JsonResponse({"error": STAGE2_CLOSED}, status=403)
    client = get_object_or_404(Client, pk=client_id)
    if request.method == "GET":
        if request.GET.get("counts") == "1":   # the final LNV step: the numbers only
            try:
                return JsonResponse({"ready": True, "counts": built(client)[2]["counts"]})
            except ValueError as e:
                return JsonResponse({"ready": False, "why": str(e)})
        if request.GET.get("changes") == "1":
            return JsonResponse({"changes": changes(client)})
        from .views import _split_asked, _split_start
        if asked := _split_asked(request):   # v3.6.0: "Create new metadata" – the LNV row's details
            lnv = inputs(client)[0]
            if not lnv:
                return JsonResponse({"error": "There is no stage 2 LNV"}, status=409)
            return JsonResponse(_split_start(lnv, asked[0], asked[1], None, asked[2]))
        if request.GET.get("form") == "1":
            try:
                return JsonResponse(typed.form(_header(client)))
            except ValueError as e:
                return JsonResponse({"error": str(e)}, status=409)
        if request.GET.get("preview"):
            try:
                master, iprs, out, _, _ = built(client)
            except ValueError as e:
                return JsonResponse({"error": str(e)}, status=409)
            got = iprs_review.preview(master, iprs, out, request.GET["preview"])
            return JsonResponse(got if got else {"error": "No such song in the stage 2 LNV"}, status=200 if got else 404)
        return JsonResponse(_payload(client))
    from .views import _body, _list, _who
    data = _body(request)
    if "undo" in data or "redo" in data:
        try:
            if "undo" in data:
                undo(client, [int(i) for i in _list(data.get("undo")) if str(i).isdigit()], _who(request))
            else:
                redo(client, int(data.get("redo") or 0), _who(request))
        except (Conflict, ValueError, TypeError) as e:
            return JsonResponse({"error": str(e) or "Not possible"}, status=409)
        return JsonResponse({"changes": changes(client)})
    items = [i for i in _list(data.get("items")) if isinstance(i, dict) and str(i.get("key") or "").startswith(KEY_KINDS)]
    if not items:
        return JsonResponse({"error": "Nothing to save"}, status=400)
    for i in items:
        d = i.get("data")
        if d is not None and not isinstance(d, dict):
            return JsonResponse({"error": "An answer must be an object or null"}, status=400)
        if str(i["key"]).startswith("w:") and d is not None and d.get("to") not in iprs_review.PLACES:
            return JsonResponse({"error": "to must be original, version, new or not_ours"}, status=400)
        if str(i["key"]).startswith("e:") and d is not None and not isinstance(d.get("v"), list):
            return JsonResponse({"error": "A typed value is {\"v\": [values]}"}, status=400)
    by = _who(request)
    try:
        _typed_items(client, items, by)
    except typed.TypedError as e:
        return JsonResponse({"error": str(e), "fields": e.fields}, status=422)
    except ValueError as e:
        return JsonResponse({"error": str(e)}, status=409)
    stamp = team.stamp_of(data)
    about = {str(i["key"])[:200]: {f"i3:{i.get('song') or i['key']}"[:200]: str(i.get("title") or "")[:200]} for i in items}
    to_list = []
    with transaction.atomic():
        number = team.next_rev(client)
        stopped, blocked = team.screen(request, client, about, stamp, "stage2_rev")
        keep = [i for i in items if str(i["key"])[:200] not in stopped]
        team.touch(client, number, (s for i in keep for s in about[str(i["key"])[:200]]), stamp["page"], by)
        keys = [str(i["key"])[:200] for i in keep]
        before = {a.key: a.data for a in IprsAnswer.objects.filter(client=client, key__in=keys)}
        target = {str(i["key"])[:200]: i.get("data") for i in keep}
        _write(client, target, by)
        _log(client, before, target, keep, by)
        for i in keep:
            d = i.get("data") or {}
            if str(i["key"]).startswith("c:") and d.get("list") and norm_ipi(d.get("ipi")):
                to_list.append({"ipi": norm_ipi(d["ipi"]), "name": str(d.get("name") or "")[:300], "role": str(d.get("role") or "")})
    if to_list:
        try:
            _add_to_ipi_list(to_list, by, client)
        except Exception:   # noqa: BLE001 – the answers are saved; the list can be added to again
            logger.exception("IPI list add from IPRS failed")
    return JsonResponse(_payload(client, blocked))


def _header(client):
    from .views import ENGINE_VERSION, _cached
    lnv, _ = inputs(client)
    if not lnv:
        raise ValueError("Complete Muso vs LNV (step 2) or upload a stage 2 LNV first")
    return _cached(f"master-header-{lnv.id}-{ENGINE_VERSION}", lambda: list(read_rows(lnv.file.path)[0]))


def _typed_items(client, items, by):
    """v3.1.0: songs typed in LNV vs IPRS (add:<id>) – checked like Muso vs LNV's (engine/typed.py) and stamped with who
    added them and when (kept when corrected); an ISRC the stage 2 LNV or another typed song has is refused."""
    adds = [i for i in items if str(i["key"]).startswith("add:") and i.get("data") is not None]
    if not adds:
        return
    header = _header(client)
    master = prepared(client)[0]
    have = {a.key: a.data for a in client.iprs_answers.filter(key__startswith="add:")}
    for i in adds:
        key = str(i["key"])[:200]
        was = have.get(key) or {}
        # v3.6.0: made from one ISRC of an LNV row (kept as it was when the song is corrected)
        split = was.get("split") if was else typed.split_of(i["data"]["split"]) if i["data"].get("split") else None
        data = typed.clean(i["data"], header, split)
        mine = set(isrc_list(data["isrc"]))
        if split:
            rows = {s["row"] for s in master["songs"]}
            if split["kind"] != "lnv" or not set(split["rows"]) <= rows:
                raise typed.TypedError({"isrc": "The LNV row it is taken from is not there"})
            if also := typed.also_of(i["data"].get("also")):
                data["also"] = also
        row = next((s for s in master["songs"] if (mine - ({split["isrc"]} if split else set())) & set(s["isrcs"])), None)
        other = next((d.get("title") for k, d in have.items() if k != key and mine & set(isrc_list((d or {}).get("isrc")))), None)
        taken = f"LNV row {row['row']} (“{row['title']}”) has this ISRC already" if row else f"You typed this ISRC already (“{other}”)" if other else ""
        if taken:
            raise typed.TypedError({"isrc": taken})
        data["by"] = str(was.get("by") or by)[:120]
        data["at"] = str(was.get("at") or timezone.now().isoformat())[:40]
        i["data"] = data


def final_lnv(client):
    """The final LNV bytes from LNV vs IPRS – None when step 3 cannot be built (no stage 2 LNV or no IPRS report)."""
    from .engine.iprs_final import write_final
    try:
        master, iprs, out, lnv, _ = built(client)
    except ValueError:
        return None
    return write_final(lnv.file.path, master, iprs, out)
