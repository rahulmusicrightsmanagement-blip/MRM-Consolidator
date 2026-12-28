import hashlib
import json
import logging
import re
import tempfile
import threading
from collections import Counter, OrderedDict, defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import quote

from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.db import connection, transaction
from django.db.models import Count, Prefetch, Q
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.views.decorators.gzip import gzip_page
from django.views.decorators.http import require_http_methods

from . import changes, ipilist, kinds, ready, remarks, songlists, team
from .accounts import STAGE2_CLOSED, is_admin, stage2_open
from .drive import DriveError
from .engine import dataclean, export, ipi, review, songmerge, steps, typed
from .engine.fill import fill_iprs_columns
from .engine.verify import verify as verify_run
from .engine.iprs import IPRSFormatError, parse_iprs
from .engine.normalize import clean_text, is_link, isrc_list, norm_date, norm_ipi, printable, show_date
from .engine.pair import build_pair
from .engine.master import MasterFormatError, parse_master
from .engine.xlsx import read_rows
from .engine.pipeline import run_pipeline
from .engine.prs import SocietyFormatError, parse_prs
from .models import NEWEST_FIRST, SOCIETIES, SOCIETY_CODES, CleanDecision, Client, ClientSociety, DspFile, LinkDecision, MasterEdit, MasterFile, NameAlias, Registration, Run, SongFlag, SourceFile, Task, TaskEvent, Work
from .sync import TASK_LABEL, is_latest, sync_run
from .timing import measure

logger = logging.getLogger(__name__)

PARSERS = {
    SourceFile.IPRS: (parse_iprs, IPRSFormatError),
    SourceFile.MASTER: (parse_master, MasterFormatError),
    SourceFile.PRS: (parse_prs, SocietyFormatError),
}
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TASK_STATES = dict(Task.STATES)
# Large JSON columns of a work, left out of queries that do not show them (the database may be far away).
HEAVY = ("sources", "credits")
# What a work's row in a list shows of its registrations and tasks (not their issue / detail JSON).
ROW_REGS = Prefetch("registrations", Registration.objects.only("id", "work_id", "society", "status", "codes"))
ROW_TASKS = Prefetch("tasks", Task.objects.only("id", "work_id", "type", "state"))
TASK_WORK_HEAVY = ("work__sources", "work__credits")
# A task only shows its reports' dates; their summaries would be sent again with every task row.
TASK_RUN_HEAVY = ("opened_run__summary", "closed_run__summary")
# A processed report is keyed by its files, decisions, client and the processing code, so it stays valid until one
# of those changes; a short expiry only made a page load after an idle hour re-process (and re-save) every client's
# reports. Keyed on the engine's own source (not the app version), a release that only changes screens keeps every
# processed report – a 13,000-song catalogue is not processed again after each update.
_ENGINE_FILES = sorted((Path(__file__).parent / "engine").glob("*.py")) + [Path(__file__).parent / "sync.py"]
ENGINE_VERSION = hashlib.sha1(b"".join(f.read_bytes() for f in _ENGINE_FILES), usedforsecurity=False).hexdigest()[:12]
RESULT_TTL = 30 * 24 * 60 * 60
STAGES = ["Needs master", "Master loaded", "Societies in progress", "All societies complete"]
# What the user sees: three steps per society. One-line conversion, gap filling, tune-code checks and
# task creation run behind them as part of the process.
STEPS = {"IPRS": ["Upload file & check headers", "Match & review", "Reports"],
         "PRS": ["Upload file & check headers", "Map with master", "Reports"]}
SOCIETY_META = {s["code"]: s for s in SOCIETIES}


def _text(v):
    """A text field of a request, trimmed – '' when something else was sent (a number, a list)."""
    return v.strip() if isinstance(v, str) else ""


def _date(v):
    """A date field of a request ('2026-12-21') – None when it is missing or not a date."""
    try:
        return parse_date(v) if isinstance(v, str) and v else None
    except ValueError:
        return None


def _int_list(v):
    """Whole numbers of a list field; None when one of them is not a number – or one the database cannot hold."""
    try:
        out = [int(x) for x in _list(v)]
    except (TypeError, ValueError, OverflowError):
        return None
    return out if all(abs(x) < 2 ** 31 for x in out) else None


def _list(v):
    """A list field of a request – [] when something else was sent (a number, a text)."""
    return v if isinstance(v, list) else []


def _body(request):
    """What a request sent, as an object – without control characters, which neither the database nor Excel can hold."""
    try:
        data = json.loads(request.body or b"{}")
        return printable(data) if isinstance(data, dict) else {}
    except (ValueError, RecursionError):
        return {}


def _iso(d):
    return d.isoformat() if d else None


# ---------------------------------------------------------------- serialisers

def _client_json(client):
    if not client:
        return None
    return {"id": client.id, "name": client.name, "ipi": client.ipi, "owner": client.owner, "due_date": _iso(client.due_date),
            "home_society": client.home_society, "stage1": _stage1_json(client)}


def _stage1_json(client):
    """Muso vs LNV marked completed: when and by whom (None while it is open)."""
    if not client.stage1_done_at:
        return None
    return {"done_at": client.stage1_done_at.isoformat(), "by": client.stage1_done_by}


def _run_json(run):
    files = {kind: {"name": f.original_name, "uploaded_at": f.uploaded_at.isoformat()} if f else None
             for kind, f in run.active_files().items()}
    return {"id": run.id, "name": run.name, "client": _client_json(run.client), "client_name": run.client_name,
            "client_ipi": run.client_ipi, "summary": run.summary, "report_date": _iso(run.report_date),
            "society": run.society, "confirmed_step": run.confirmed_step, "completed_at": _iso(run.completed_at),
            "steps": STEPS.get(run.society, []),
            "created_at": run.created_at.isoformat(), "updated_at": run.updated_at.isoformat(), "files": files}


def _task_json(task, events=False):
    out = {"id": task.id, "work": {"id": task.work_id, "mrm_id": task.work.mrm_id, "title": task.work.title},
           "society": task.society, "type": task.type, "type_label": TASK_LABEL[task.type], "state": task.state,
           "state_label": TASK_STATES[task.state], "detail": task.detail, "owner": task.owner, "due_date": _iso(task.due_date),
           "note": task.note, "created_at": task.created_at.isoformat(), "updated_at": task.updated_at.isoformat(),
           "opened_report": _iso(task.opened_run.report_date) if task.opened_run else None,
           "closed_report": _iso(task.closed_run.report_date) if task.closed_run else None,
           "codes": next((r.codes for r in task.work.registrations.all() if r.society == task.society), [])}
    if events:
        out["events"] = [{"kind": e.kind, "text": e.text, "at": e.at.isoformat()} for e in task.events.all()]
    return out


def _work_row(work):
    regs = {r.society: {"status": r.status, "label": r.get_status_label(), "codes": r.codes} for r in work.registrations.all()}
    open_tasks = [t for t in work.tasks.all() if t.state not in Task.CLOSED]
    return {"id": work.id, "mrm_id": work.mrm_id, "title": work.title, "origin": work.origin, "identifiers": work.identifiers,
            "registrations": regs, "open_tasks": len(open_tasks), "task_types": sorted({t.type for t in open_tasks}),
            "credited": not any(t.type == Task.ADD_CREDIT for t in open_tasks), "in_latest": work.last_run_id is not None,
            "writers": [c["name"] for c in work.credits if c["role"] not in ("E", "SE", "AM", "PA")][:4]}


# ---------------------------------------------------------------- processing

def _decisions(run):
    """Decisions for this report, inheriting the client's earlier decisions (newest wins) – one query, however many
    reports the client has."""
    age = lambda day, made: (day is not None, day or date.min, made)   # one without a date is the oldest
    here = age(run.report_date, run.created_at)
    of = LinkDecision.objects.filter(run__client=run.client_id) if run.client_id else run.decisions.all()
    rows = [(age(d.run.report_date, d.run.created_at), d) for d in of.select_related("run").only(
        "internal_no", "master_row", "master_title", "rejected_rows", "also_rows", "run__report_date", "run__created_at")]
    out = {}
    for at, d in sorted(rows, key=lambda x: (x[0], x[1].run_id, x[1].id)):
        if d.run_id == run.id or at <= here:
            out[d.internal_no] = {"master_row": d.master_row, "master_title": d.master_title, "rejected_rows": d.rejected_rows,
                                  "also_rows": d.also_rows}
    return out


def snapshot(result):
    """Headline numbers of one report's processing."""
    s = {"stage": 0}
    if result.get("iprs"):
        iprs = result["iprs"]
        s.update(stage=2, works=iprs["stats"]["works"], contributor_rows=iprs["stats"]["contributor_rows"],
                 errors=sum(1 for i in iprs["issues"] if i["severity"] == "error"),
                 warnings=sum(1 for i in iprs["issues"] if i["severity"] == "warning"))
    if result.get("master"):
        s["master_songs"] = result["master"]["stats"]["songs"]
        s["master_issues"] = len(result["master"]["issues"])
    if result.get("mapping"):
        m = result["mapping"]["summary"]
        # Same rule as the review screen: undecided links, title-only links and links with conflicting identifiers.
        review = steps.to_decide(result["mapping"]["links"])
        s.update(stage=4, linked=m["linked"], matched=m["matched"], with_differences=m["with_differences"],
                 review=review, iprs_only=m["iprs_only"], master_only=m["master_only"], needs=review)
    if result.get("final"):
        s["final_total"] = result["final"]["summary"]["final_total"]
        s["added"] = result["final"]["summary"]["added"]
    if result.get("tunecodes"):
        s["stage"] = 5
        s["societies"] = {k: v for k, v in result["tunecodes"]["summary"].items() if isinstance(v, dict)}
    return s


def _inputs(run):
    """The files one society check uses: its own society file, the client's master, and – for a foreign society –
    the client's latest IPRS report, so it is compared with the catalogue as IPRS has completed it."""
    own = run.active_files()
    master = run.client.compare_master() if run.client else None   # the stage 2 LNV, once there is one
    inputs = {"master": master or own["master"], "iprs": None, "prs": None}
    if run.society == "IPRS":
        inputs["iprs"] = own["iprs"]
    else:
        inputs[run.society.lower()] = own.get(run.society.lower())
        if run.client:
            iprs_run = next((r for r in run.client.runs.filter(society="IPRS").order_by(*NEWEST_FIRST).prefetch_related("files")
                             if r.active_files()["iprs"]), None)
            inputs["iprs"] = iprs_run.active_files()["iprs"] if iprs_run else None
    return inputs


def compute(run, decisions=None):
    """Process a report (cached until its files or decisions change) and write it into the catalogue. decisions:
    _decisions(run), when they were read already."""
    paths = _inputs(run)
    decisions = _decisions(run) if decisions is None else decisions
    stamp = (run.created_at.isoformat(), tuple((k, f.id if f else 0, f.file.name if f else "") for k, f in paths.items()),
             json.dumps(decisions, sort_keys=True), run.report_date,
             (run.client.name, run.client.ipi) if run.client else None, ENGINE_VERSION)
    # A stable key (Python's hash() differs per process), so every worker finds what another one computed.
    key = f"run-{run.id}-{hashlib.sha1(repr(stamp).encode(), usedforsecurity=False).hexdigest()}"
    result = cache.get(key)
    if result is None:
        client = run.client
        # Local paths first: a file missing on this computer is downloaded from Drive (timed as "drive").
        local = {k: paths[k].file.path if paths.get(k) else None for k in ("iprs", "master", "prs")}
        with measure("processing"):
            master = None
            if paths.get("master"):   # the parse Data clean uses too: an LNV is read once
                try:
                    master = _cached(f"master-parsed-{paths['master'].id}-{ENGINE_VERSION}", lambda: parse_master(local["master"]))
                except MasterFormatError:
                    master = None   # the pipeline reads it again and reports the error
            result = run_pipeline(
                iprs_path=local["iprs"], master_path=local["master"], prs_path=local["prs"],
                decisions=decisions, societies=(run.society,),
                client={"name": client.name.upper(), "ipi_name_no": client.ipi} if client else None, master=master,
            )
        summary = snapshot(result)
        changes = sync_run(run, result)
        if changes is not None:
            old = run.summary.get("changes") or {}
            summary["changes"] = {k: list(dict.fromkeys((old.get(k) or []) + v)) if k != "status_changes"
                                  else (old.get(k) or []) + [c for c in v if c not in (old.get(k) or [])]
                                  for k, v in changes.items()}
        run.summary = summary
        Run.objects.filter(pk=run.pk).update(summary=summary)
        cache.set(key, result, RESULT_TTL)
    return result


def _not_our_work(client):
    return set(client.song_flags.filter(flag=SongFlag.NOT_OUR_WORK).values_list("key", flat=True)) if client else set()


def fill_plan(run, result, not_ours=None):
    """What goes into the master's IPRS columns (IPRS reports only; cheap, so not cached)."""
    if run.society != "IPRS" or not result.get("final") or not result.get("iprs"):
        return None
    slots = sum(1 for b in result["master"]["layout"]["blocks"] if b["society"] == "IPRS")
    return fill_iprs_columns(result["iprs"], result["master"], result["mapping"], result["final"],
                             result["iprs"]["client"], _not_our_work(run.client) if not_ours is None else not_ours, slots=slots)


def _payload(run, blocked=None):
    """blocked: the answers of a save that were not written, and why (team.screen)."""
    rev = team.rev(run.client) if run.client else 0   # before anything else is read
    if run.client:
        run.client.hold_masters()
    result = dict(compute(run))
    result["fill"] = fill_plan(run, result)
    if result.get("master"):
        result["master"] = {k: v for k, v in result["master"].items() if k != "layout"}
    work_ids = {}
    if run.client:
        # Only the one key, not each work's whole sources snapshot (hundreds of KB over the network).
        for wid, key in run.client.works.values_list("id", "sources__tunecode__key"):
            if key:
                work_ids[key] = wid
    return {"run": _run_json(run), "result": result, "latest": is_latest(run) if run.client else True, "work_ids": work_ids,
            "master_edits": _master_edits(run.client), "rev": rev, "blocked": blocked or []}


def _run_guard(request, run, body, keys):
    """Step 3's answers (a work's number, or a song's row "M12") in next_rev's transaction: those on a song somebody else
    has open, or saved since the page loaded it, are not written. Returns (the keys to leave out, why)."""
    if not run.client:
        return set(), []
    stamp = team.stamp_of(body)
    about = {k: {f"r{run.id}:{k}"[:200]: ""} for k in keys}
    number = team.next_rev(run.client)
    stopped, blocked = team.screen(request, run.client, about, stamp, "stage2_rev")
    team.touch(run.client, number, (s for k in keys if k not in stopped for s in about[k]), stamp["page"], _who(request))
    return stopped, blocked


def _master_edits(client):
    if not client:
        return []
    return [{"master_row": e.master_row, "field": e.field, "internal_no": e.internal_no, "choice": e.choice}
            for e in client.master_edits.order_by("master_row", "field")]


# ---------------------------------------------------------------- client metrics

def _master_json(master):
    if not master:
        return None
    return {"id": master.id, "name": master.original_name, "uploaded_at": master.uploaded_at.isoformat(), "stats": master.stats,
            "stage": master.stage, "origin": master.origin, "by": master.uploaded_by}


def _runs(client):
    """The client's reports, newest first, with their files – loaded once per request (the database may be far away)."""
    if not hasattr(client, "_runs"):
        _load([client])
    return client._runs


def _societies(client):
    if not hasattr(client, "_societies"):
        _load([client])
    return client._societies


def _master(client):
    if not hasattr(client, "_master"):
        _load([client])
    return client._master


def _dsp(client):
    if not hasattr(client, "_dsp"):
        _load([client])
    return client._dsp


def _master2(client):
    if not hasattr(client, "_master2"):
        _load([client])
    return client._master2


def _load(clients):
    """Reports (with files), societies, newest master and DSP sheet of many clients in four queries, not four per
    client."""
    by_id = {c.id: c for c in clients}
    for c in clients:
        c._runs, c._societies, c._master, c._master2, c._dsp = [], [], None, None, None
    for run in Run.objects.filter(client_id__in=by_id).order_by(*NEWEST_FIRST).prefetch_related("files"):
        run.client = by_id[run.client_id]
        run.client._runs.append(run)
    for cs in ClientSociety.objects.filter(client_id__in=by_id):
        by_id[cs.client_id]._societies.append(cs)
    for master in MasterFile.objects.filter(client_id__in=by_id).order_by("-uploaded_at"):
        attr = "_master2" if master.stage == MasterFile.STAGE2 else "_master"
        if getattr(by_id[master.client_id], attr) is None:
            setattr(by_id[master.client_id], attr, master)
    for dsp in DspFile.objects.filter(client_id__in=by_id).order_by("-uploaded_at"):
        if by_id[dsp.client_id]._dsp is None:
            by_id[dsp.client_id]._dsp = dsp


def society_summaries(client, coverage, task_counts):
    """Where the client stands with each society it is reconciled with."""
    out = []
    for cs in _societies(client):
        runs = [r for r in _runs(client) if r.society == cs.society]
        latest = runs[0] if runs else None
        has_file = bool(latest and latest.active_files().get(cs.society.lower()))
        if latest and latest.completed_at:
            status = "completed"
        elif has_file:
            status = "in_progress"
        else:
            status = "not_started"
        own = [t for t in task_counts if t["society"] == cs.society]
        out.append({
            "code": cs.society, "meta": SOCIETY_META.get(cs.society, {"code": cs.society, "name": cs.society}),
            "status": status, "steps": STEPS.get(cs.society, []), "report": _run_json(latest) if latest else None,
            "report_count": len(runs), "coverage": coverage.get(cs.society),
            "open_tasks": sum(t["n"] for t in own if t["state"] not in Task.CLOSED), "tasks": sum(t["n"] for t in own),
            "review": (latest.summary or {}).get("review", 0) if latest and cs.society == "IPRS" else 0,
        })
    return out


JOURNEY = ["Add the files", "Muso vs LNV", "LNV vs IPRS", "Final LNV"]


def _journey(client):
    """Where the client is in the consolidate flow: 1 the files (the LNV and the Muso export) · 2 Muso vs LNV, until
    it is marked completed (the stage 1 LNV) · 3 the stage 2 LNV against IPRS – the IPRS report is added there · 4 the
    final LNV. Step 3 is done when nothing in it needs a person (the counts it stores)."""
    master, dsp, lnv2 = _master(client), _dsp(client), _master2(client)
    iprs = next((r for r in _runs(client) if r.society == "IPRS" and r.active_files().get("iprs")), None)
    files = {"lnv": bool(master), "dsp": bool(dsp), "iprs": bool(iprs), "lnv2": bool(lnv2)}
    needs = {"2": ((dsp.summary or {}).get("flow") or {}).get("needs") if dsp else None,
             "3": (iprs.summary or {}).get("needs") if iprs else None}
    if not (files["lnv"] and files["dsp"]):
        step = 1
    elif not client.stage1_done_at:
        step = 2
    elif needs["3"] is None or needs["3"] > 0:
        step = 3
    else:
        step = 4
    f = iprs.active_files()["iprs"] if iprs else None
    # v2.5.11: the songs completed in step 2 and the matches (versions) checked in them, as the step page counted them
    completed = ((dsp.summary or {}).get("flow") or {}).get("completed") if dsp else None
    today = ((dsp.summary or {}).get("flow") or {}).get("today") if dsp else None
    return {"step": step, "label": JOURNEY[step - 1], "steps": JOURNEY, "files": files, "needs": needs, "completed": completed, "today": today,
            "source": dsp.source if dsp else "Muso", "stage1": _stage1_json(client), "lnv2": _master_json(lnv2),
            "iprs": {"run": iprs.id, "name": f.original_name, "uploaded_at": f.uploaded_at.isoformat(),
                     "works": (iprs.summary or {}).get("works")} if iprs else None}


def latest_run(client):
    runs = _runs(client)
    return next((r for r in runs if r.summary), None) or max(runs, key=lambda r: r.created_at, default=None)


def client_metrics(client):
    return metrics([client])[client.id]


def metrics(clients):
    """{client id: headline numbers}. The database counts (one query per kind of count for all clients together);
    loading every work, registration and task to count them in Python was most of the tracker's time."""
    ids = [c.id for c in clients]
    _load([c for c in clients if not hasattr(c, "_runs")])
    in_latest = Work.objects.filter(client_id__in=ids, last_run__isnull=False)
    works = {r["client_id"]: r for r in in_latest.values("client_id").annotate(
        works=Count("id"), with_iswc=Count("id", filter=Q(identifiers__has_key="ISWC") & ~Q(identifiers__ISWC=[])
                                           & ~Q(identifiers__ISWC=None)))}
    coverage = defaultdict(dict)
    regs = Registration.objects.filter(work__in=in_latest).values("work__client_id", "society", "status").annotate(n=Count("id"))
    for r in sorted(regs, key=lambda r: (r["society"], r["status"])):
        coverage[r["work__client_id"]].setdefault(r["society"], Counter())[r["status"]] = r["n"]
    today = date.today()
    tasks = defaultdict(list)
    for t in Task.objects.filter(work__client_id__in=ids).values("work__client_id", "society", "type", "state").annotate(
            n=Count("id"), overdue=Count("id", filter=Q(due_date__lt=today))):
        tasks[t["work__client_id"]].append(t)
    no_credit = dict(Task.objects.filter(work__in=in_latest, type=Task.ADD_CREDIT).exclude(state__in=Task.CLOSED)
                     .values("work__client_id").annotate(n=Count("work_id", distinct=True)).values_list("work__client_id", "n"))
    return {c.id: _metrics(c, works.get(c.id, {}), coverage[c.id], tasks[c.id], no_credit.get(c.id, 0)) for c in clients}


def _metrics(client, works, counts, task_counts, no_credit):
    coverage = {society: {"total": sum(n.values()), "registered": sum(n.values()) - n[Registration.NOT_REGISTERED],
                          "clean": n[Registration.REGISTERED], "statuses": dict(n)} for society, n in counts.items()}
    by_type = defaultdict(lambda: {"open": 0, "closed": 0})
    for t in task_counts:
        by_type[f"{t['society']}|{t['type']}"]["closed" if t["state"] in Task.CLOSED else "open"] += t["n"]
    total = sum(t["n"] for t in task_counts)
    open_count = sum(t["n"] for t in task_counts if t["state"] not in Task.CLOSED)
    run = latest_run(client)
    s = (run.summary if run else {}) or {}
    societies = society_summaries(client, coverage, task_counts)
    master = _master(client)
    if not master:
        stage = 0
    elif not any(x["status"] != "not_started" for x in societies):
        stage = 1
    elif societies and all(x["status"] == "completed" for x in societies):
        stage = 3
    else:
        stage = 2
    return {
        "master": _master_json(master),
        "societies": societies,
        "works": works.get("works", 0),
        "with_iswc": works.get("with_iswc", 0),
        "credited": works.get("works", 0) - no_credit,
        "coverage": coverage,
        "tasks": {"open": open_count, "closed": total - open_count, "total": total,
                  "overdue": sum(t["overdue"] for t in task_counts if t["state"] not in Task.CLOSED),
                  "verified": sum(t["n"] for t in task_counts if t["state"] == Task.VERIFIED),
                  "by_type": dict(by_type)},
        "stage": {"index": stage, "label": STAGES[stage]},
        "journey": _journey(client),
        "review": s.get("review", 0),
        "latest_report": _run_json(run) if run else None,
    }


# ---------------------------------------------------------------- clients

@require_http_methods(["GET", "POST"])
def clients(request):
    if request.method == "POST":
        data = _body(request)
        name = _text(data.get("name"))
        if not name:
            return JsonResponse({"error": "Client name is required"}, status=400)
        ipi = _text(data.get("ipi"))[:20]
        if ipi and (have := Client.objects.filter(ipi=norm_ipi(ipi)).first()):
            theirs = team.can_open(request.user, have.id)
            return JsonResponse({"error": f"A client with IPI {ipi} already exists" + ("" if theirs else " – ask an admin to assign it to you")}, status=409)
        client = Client.objects.create(name=name[:200], ipi=norm_ipi(ipi) if ipi else "", owner=_text(data.get("owner"))[:100],
                                       due_date=_date(data.get("due_date")),
                                       home_society=data.get("home_society") or "IPRS")
        # v2.6.0: an admin says who works on it; a member who adds a client works on it
        try:
            if not is_admin(request.user):
                team.assign(client, [request.user.id], _who(request))
            elif data.get("assignees"):
                team.assign(client, data["assignees"], _who(request))
        except team.BadTeam as e:
            client.delete()
            return JsonResponse({"error": str(e)}, status=400)
        client.refresh_from_db(fields=["owner"])
        return JsonResponse({**_client_json(client), "assignees": team.assignees([client.id])[client.id]}, status=201)
    everyone = list(team.visible_clients(request.user))
    last = changes.last_songs([c.id for c in everyone])
    people = team.assignees([c.id for c in everyone])
    # v2.7.0: the clients this user works on are made ready while they look at the list – those worked on last, first
    mine = sorted((c for c in everyone if any(p["id"] == request.user.id for p in people[c.id])),
                  key=lambda c: (last.get(c.id) or {}).get("at") or "", reverse=True)[:PREPARE]
    for c in mine + [c for c in everyone if c not in mine]:
        _refresh_soon(c.id, c in mine)
    _load(everyone)
    numbers = metrics(everyone)
    out = [{**_client_json(c), **numbers[c.id], "report_count": len(_runs(c)), "last_song": last.get(c.id), "assignees": people[c.id]} for c in everyone]
    return JsonResponse({"clients": out, "stages": STAGES})


# Pages show what is in the database straight away; re-processing the latest reports (which may download them from
# Google Drive) runs after the response, at most every REFRESH_EVERY seconds per client – one client after another
# (ready.later), and only a client something changed on since. Uploads and the report screens still process their report
# before answering. Tests set this off to get the old, synchronous behaviour.
REFRESH_IN_BACKGROUND = "test" not in __import__("sys").argv[1:2]
REFRESH_EVERY = 5 * 60
PREPARE = 5   # how many of their clients are made ready for a user who opens the list


def _refresh_soon(client_id, prepared=False):
    if not REFRESH_IN_BACKGROUND:
        _refresh(Client.objects.get(pk=client_id))
        return
    if cache.add(f"refresh-client-{client_id}", 1, REFRESH_EVERY):   # else done (or tried) recently, by this or another worker
        ready.later(f"refresh client {client_id}", lambda: _refresh_in_background(client_id))
    if prepared:
        prepare_soon(client_id)


def _refresh_in_background(client_id):
    state = ready.mark(client_id)
    if not state or cache.get(f"refreshed-{client_id}") == state.steps:
        return
    client = Client.objects.filter(pk=client_id).first()
    if client:
        _refresh(client)
        cache.set(f"refreshed-{client_id}", state.steps, RESULT_TTL)


def prepare_soon(client_id):
    """v2.7.0: a client somebody was assigned to, or is about to open: its step worked out before they do."""
    if REFRESH_IN_BACKGROUND and cache.add(f"prepare-client-{client_id}", 1, 60):
        ready.later(f"prepare client {client_id}", lambda: prepare(client_id))


def prepare(client_id):
    """The answers the client's page starts with, kept ready (ready.py) for everyone who may open it. One that is ready
    already costs one query."""
    client = Client.objects.filter(pk=client_id).first()
    if not client:
        return
    step = ("0" if client.stage1_done_at else "1") if client.masters.exists() and client.dsp_files.exists() else None
    run = _iprs_run(client) if client.stage1_done_at else None
    state = ready.mark(client_id, page=True)
    for _ in range(2):   # a report processed for the first time changes the client itself: then once more, from what is kept now
        if not state:
            return
        if step:
            ready.made(f"steps{step}-{client_id}", state.steps, lambda: _steps(Client.objects.get(pk=client_id), state, step))
        if run:
            _run_ready(run.id, state)
        ready.made(f"client-{client_id}", state.page, lambda: _client_page(Client.objects.get(pk=client_id)))
        before, state = state, ready.mark(client_id, page=True)
        if state == before:
            return


def _refresh(client):
    """Process the latest report of every society (cached), so the catalogue reflects them."""
    for cs in _societies(client):
        run = next((r for r in _runs(client) if r.society == cs.society), None)
        if run and any(run.active_files().values()) and _master(client):
            try:
                compute(run)
            except (FileNotFoundError, DriveError) as e:
                # One report's spreadsheet missing (or Drive unreachable) must not break the client list / page.
                logger.warning("Report %s of client %s skipped: %s", run.id, client.id, e)


def _delete_files_after_commit(stored):
    """Remove stored spreadsheets (Google Drive + local copy) once the database delete has really happened,
    so a failed delete never leaves rows pointing at files that are gone."""
    stored = [(f.storage, f.name) for f in stored if f.name]
    transaction.on_commit(lambda: [storage.delete(name) for storage, name in stored])


def _delete_run(run):
    _delete_files_after_commit([f.file for f in run.files.all()])
    run.delete()


@require_http_methods(["GET", "PATCH", "DELETE"])
def client_detail(request, client_id):
    if request.method == "GET":   # v2.7.0: kept ready, like the steps
        if not (state := ready.mark(client_id, page=True)):
            raise Http404("No such client")
        _refresh_soon(client_id)
        if not REFRESH_IN_BACKGROUND:
            state = ready.mark(client_id, page=True)
        return ready.answer(request, f"client-{client_id}", state.page, lambda: _client_page(Client.objects.get(pk=client_id)))
    client = get_object_or_404(Client, pk=client_id)
    if request.method == "DELETE":
        if busy := team.in_the_way(request, client, "Delete the client"):
            return busy
        # Everything of the client goes, all or nothing: its reports (and their decisions), master, societies,
        # works with their registrations, tasks and history, master edits and song flags; then its files.
        with transaction.atomic():
            runs = list(client.runs.all())
            for run in runs:
                _delete_run(run)
            _delete_files_after_commit([m.file for m in client.masters.all()] + [f.file for f in client.dsp_files.all()])
            client.delete()
        return JsonResponse({"deleted": client_id, "runs_deleted": len(runs)})
    if request.method == "PATCH":
        data = _body(request)
        if _text(data.get("name")):
            client.name = _text(data["name"])[:200]
        if "owner" in data:
            client.owner = _text(data["owner"])[:100]
        if "due_date" in data:
            client.due_date = _date(data["due_date"])
        client.save(update_fields=["name", "owner", "due_date"])
    _refresh_soon(client_id)
    return _client_page(client)


def _client_page(client):
    run = latest_run(client)
    changes = (run.summary.get("changes") if run else None) or {}
    task_titles = {t.id: t for t in Task.objects.filter(id__in=changes.get("verified", []) + changes.get("reopened", []) + changes.get("new_tasks", []))
                   .select_related("work").only("id", "type", "society", "work__id", "work__title")}
    def task_list(ids):
        return [{"id": i, "title": task_titles[i].work.title, "label": f"{TASK_LABEL[task_titles[i].type]} · {task_titles[i].society}"}
                for i in ids if i in task_titles]
    return JsonResponse({
        "client": {**_client_json(client), "assignees": team.assignees([client.id])[client.id]}, **client_metrics(client),
        "reports": [_run_json(r) for r in _runs(client)],
        "clean": _dsp_json(client.dsp_files.order_by("-uploaded_at").first()),
        "available_societies": [{**s, "added": s["code"] in {cs.society for cs in _societies(client)}} for s in SOCIETIES],
        "changes": {"new_works": len(changes.get("new_works", [])), "status_changes": changes.get("status_changes", []),
                    "verified": task_list(changes.get("verified", [])), "reopened": task_list(changes.get("reopened", [])),
                    "new_tasks": len(changes.get("new_tasks", []))},
    })


@require_http_methods(["POST", "DELETE"])
def client_master(request, client_id):
    """Upload (or replace) our master for this client. Every society check is compared against it.
    DELETE removes the master (all versions); the societies wait for a new one."""
    client = get_object_or_404(Client, pk=client_id)
    if busy := team.in_the_way(request, client, "Replace or remove the LNV"):
        return busy
    if request.method == "DELETE":
        with transaction.atomic():
            team.next_rev(client, "files_rev")
            masters = list(client.masters.filter(stage=MasterFile.STAGE1))
            _delete_files_after_commit([m.file for m in masters])
            client.masters.filter(stage=MasterFile.STAGE1).delete()
        return client_detail(_as_get(request), client_id)
    uploaded = request.FILES.get("file")
    if not uploaded:
        return JsonResponse({"error": "No file was sent"}, status=400)
    with tempfile.NamedTemporaryFile(suffix=Path(uploaded.name).suffix) as tmp:
        for chunk in uploaded.chunks():
            tmp.write(chunk)
        tmp.flush()
        parsed, error = _try_parse(tmp.name, SourceFile.MASTER)
        if error:
            # A common mistake: dropping the IPRS or PRS file here.
            for other in (SourceFile.IPRS, SourceFile.PRS):
                if _try_parse(tmp.name, other)[0] is not None:
                    error = {"error": f"This is the {other.upper()} file, not our master. Upload it inside the {other.upper()} workspace."}
            return JsonResponse(error, status=422)
    uploaded.seek(0)
    stats = {**parsed["stats"], "issues": len(parsed["issues"]),
             "issue_counts": dict(Counter(i["code"] for i in parsed["issues"]))}
    master = MasterFile(client=client, original_name=uploaded.name, stats=stats, uploaded_by=_who(request))
    try:
        master.file.save(uploaded.name, uploaded, save=False)   # store the file (Google Drive) before the database row
    except DriveError as e:
        return JsonResponse({"error": f"The file could not be saved: {e}"}, status=502)
    with transaction.atomic():
        team.next_rev(client, "files_rev")   # a save made meanwhile waits, then finds its rows are the old LNV's
        master.save()
        # Only once the new master is safely stored: choices that point at rows of the old master go – step 3's too while
        # IPRS is checked against this LNV (no stage 2 LNV yet). A new LNV is a new Muso vs LNV: it is open again.
        if not client.stage2_master():
            client.master_edits.all().delete()
            client.song_flags.filter(key__startswith="M").delete()
        _drop_row_decisions(client)
        # a recording mapped away says which rows of the old LNV it stood beside
        mapped = [d for d in client.clean_decisions.filter(key__startswith="map:") if (d.data or {}).get("was")]
        for d in mapped:
            d.data = {k: v for k, v in d.data.items() if k not in ("was", "family")}
        CleanDecision.objects.bulk_update(mapped, ["data"])
        changes.close(client)
        if client.stage1_done_at:
            client.stage1_done_at, client.stage1_done_by = None, ""
            client.save(update_fields=["stage1_done_at", "stage1_done_by"])
    return client_detail(_as_get(request), client_id)


def _who(request):
    user = getattr(request, "user", None)
    return ((user.first_name or user.email) if user and user.is_authenticated else "")[:254]


def _parse_problem(path):
    """Why a file is no LNV (None if it is one): the LNV's own check, or – a common mistake – it is the IPRS or PRS
    file."""
    parsed, error = _try_parse(path, SourceFile.MASTER)
    if not error:
        return parsed, None
    for other in (SourceFile.IPRS, SourceFile.PRS):
        if _try_parse(path, other)[0] is not None:
            error = {"error": f"This is the {other.upper()} file, not an LNV."}
    return None, error


def _save_stage2(client, data, name, origin, by):
    """Keep a stage 2 LNV (the file's bytes) once it reads as an LNV; returns the error response, else None. The step 3
    choices made on the rows of the LNV it replaces go (its rows are other ones)."""
    with tempfile.NamedTemporaryFile(suffix=Path(name).suffix or ".xlsx") as tmp:
        tmp.write(data)
        tmp.flush()
        parsed, error = _parse_problem(tmp.name)
    if error:
        return JsonResponse(error, status=422)
    stats = {**parsed["stats"], "issues": len(parsed["issues"]), "issue_counts": dict(Counter(i["code"] for i in parsed["issues"]))}
    lnv2 = MasterFile(client=client, original_name=name[:255], stats=stats, stage=MasterFile.STAGE2, origin=origin, uploaded_by=by)
    try:
        lnv2.file.save(name, ContentFile(data), save=False)
    except DriveError as e:
        return JsonResponse({"error": f"The file could not be saved: {e}"}, status=502)
    with transaction.atomic():
        team.next_rev(client, "stage2_rev")
        lnv2.save()
        client.master_edits.all().delete()
        client.song_flags.filter(key__startswith="M").delete()
        client.iprs_answers.all().delete()   # v3.0.0: step 3's answers name rows of the LNV replaced
        client.iprs_changes.filter(closed=False).update(closed=True)   # v3.0.1: and its changes can no longer be undone
    return None


@require_http_methods(["POST"])
def client_stage1(request, client_id):
    """{"done": true}: Muso vs LNV (step 2) is completed – its result, the stage 1 LNV (the LNV with step 2's answers,
    songs A–Z), is kept as the client's stage 2 LNV, the one IPRS is checked against. Completing again makes a new one
    from the answers as they are then. {"done": false} opens step 2 again; the stage 2 LNV stays."""
    client = get_object_or_404(Client, pk=client_id)
    if _body(request).get("done"):
        try:
            content = _stage1_lnv(client)
        except (FileNotFoundError, DriveError) as e:
            return JsonResponse({"error": f"The LNV could not be opened: {e}"}, status=502)
        if content is None:
            return JsonResponse({"error": "Upload the LNV first"}, status=409)
        error = _save_stage2(client, content, f"{client.name.replace(' ', '_')}_LNV_stage1_{date.today()}.xlsx",
                             MasterFile.FROM_STAGE1, _who(request))
        if error:
            return error
        client.stage1_done_at, client.stage1_done_by = timezone.now(), _who(request)
    else:
        client.stage1_done_at, client.stage1_done_by = None, ""
    client.save(update_fields=["stage1_done_at", "stage1_done_by"])
    return client_detail(_as_get(request), client_id)


@require_http_methods(["POST"])
def client_progress(request, client_id):
    """v2.5.11: {"completed": {"songs": n, "versions": n}} – step 2's completed songs and the matches (versions) checked
    in them, as the step page counts them (its song names are worked out there): the client list shows them without
    building the step."""
    dsp = DspFile.objects.filter(client_id=client_id).order_by("-uploaded_at").first()
    if not dsp:
        get_object_or_404(Client, pk=client_id)
        return JsonResponse({"error": "Upload the Muso export first"}, status=409)
    body = _body(request)
    got = body.get("completed")
    ok = lambda v: isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 10_000_000
    # v3.1.0: what was done on one day (the screen's date): songs completed, their versions, songs added by typing –
    # from Muso vs LNV ("stage": 1) or LNV vs IPRS (2, sent without "completed")
    day = body.get("today")
    today = None
    if isinstance(day, dict) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(day.get("date") or "")) \
            and all(ok(day.get(k)) for k in ("songs", "versions", "added")):
        today = {"date": day["date"], "songs": day["songs"], "versions": day["versions"], "added": day["added"],
                 "stage": 2 if day.get("stage") == 2 else 1}
    if (got is not None or not today) and (not isinstance(got, dict) or not ok(got.get("songs")) or not ok(got.get("versions"))):
        return JsonResponse({"error": "completed must be {songs, versions}: two numbers"}, status=400)
    flow = (dsp.summary or {}).get("flow") or {}
    completed = {"songs": got["songs"], "versions": got["versions"]} if got else flow.get("completed")
    days = flow.get("today") if isinstance(flow.get("today"), dict) and "date" not in flow.get("today") else {}
    if today:
        days = {**days, str(today.pop("stage")): today}
    if flow.get("completed") != completed or (today and flow.get("today") != days):
        flow = {**flow, "completed": completed, "today": days}
        dsp.summary = {**(dsp.summary or {}), "flow": flow}
        DspFile.objects.filter(pk=dsp.pk).update(summary=dsp.summary)
    return JsonResponse({"completed": completed, **({"today": flow["today"]} if flow.get("today") else {})})


@require_http_methods(["GET", "POST"])
def client_stage2(request, client_id):
    """The stage 2 LNV. GET: the file as kept. POST (file): a corrected stage 2 LNV, uploaded in place of the one step 2
    made – IPRS is checked against it from now on."""
    if not stage2_open(request.user):
        return JsonResponse({"error": STAGE2_CLOSED}, status=403)
    client = get_object_or_404(Client, pk=client_id)
    if request.method == "GET":
        lnv2 = client.stage2_master()
        if not lnv2:
            return JsonResponse({"error": "There is no stage 2 LNV yet: complete Muso vs LNV (step 2), or upload one"}, status=404)
        try:
            return _xlsx(export.names_cased(lnv2.file.path), Path(lnv2.original_name).stem)   # v2.5.3: names "Raju Singh"
        except (FileNotFoundError, DriveError) as e:
            return JsonResponse({"error": f"The stage 2 LNV could not be opened: {e}"}, status=502)
    uploaded = request.FILES.get("file")
    if not uploaded:
        return JsonResponse({"error": "No file was sent"}, status=400)
    if busy := team.in_the_way(request, client, "Replace the stage 2 LNV"):
        return busy
    error = _save_stage2(client, uploaded.read(), uploaded.name, MasterFile.UPLOAD, _who(request))
    return error or client_detail(_as_get(request), client_id)


# ---------------------------------------------------------------- data clean (step 1: today's LNV against one DSP sheet)

# Decisions that point at rows of the LNV: they go when a new LNV arrives. Name, junk and missing-song decisions stay.
ROW_DECISIONS = ("dup:", "isrc:", "fill:", "link:", "pick:", "off:", "hold:", "class:", "complete:", "sameisrc:")
CLEAN_CHOICES = {"dup": {"duplicate", "different"}, "isrc": {"owner", "neither"}, "name": {"same", "different"},
                 "junk": {"fix", "ok"}, "missing": {"add", "not_ours", "deleted"}, "fill": {"accept", "reject"}, "link": {"same", "none"},
                 "merge": {"accepted", "rejected", "pending"}, "type": {"set"}, "version": {"same", "none"},
                 "writer": {"ignore", "keep"}, "pub": {"same", "different"},
                 # a value the LNV keeps where it and Muso differ: Muso's, typed, the IPI / CAE list's name, or the LNV's own
                 # spelled out (it then keeps its name over the list's)
                 "pick": {"muso", "custom", "ipi", "lnv", "blank"},   # blank (v2.3.2): the cell left empty, whatever the LNV has
                 # LNV rows a song is not · a song added to another song's name · a song typed by the reviewer
                 "off": {"rows"}, "family": {"join"}, "song": {"typed"},
                 # why a song is mapped (the Remark dropdown): a recording's ISRC, else its sheet row
                 "remark": {"set"},
                 # a recording mapped onto an exactly matched song · the title that goes into the LNV for a recording
                 "map": {"join"}, "title": set(dataclean.TITLE_MODES),
                 # a value of the DSP (Muso) data corrected: "muso:<recording id>:<field>"
                 "muso": {"set"},
                 # the section a match is checked in: "class:<LNV row>" or "class:m<recording id>" (data.at: when)
                 "class": set(review.CLASSES),
                 # a song name marked completed after its preview in the LNV: "complete:<song name key>"
                 "complete": {"yes"},
                 # v3.8.0: an Other version kept with an ISRC the Original has too: "sameisrc:<LNV row>", "sameisrc:m<recording
                 # id>" or "sameisrc:t<typed song>" – data.value: those ISRCs
                 "sameisrc": {"keep"},
                 # v2.5.6: the language, Type of Work, Work type of a recording beside no LNV row – its new row's:
                 # "tag:m<recording id>:<field>" (v2.5.9: its Alternate title and Alternate Film / album too)
                 "tag": {"set"},
                 # v2.5.14: a match that is also an other version of other songs: "versionof:<LNV row>" or
                 # "versionof:m<recording id>" – data.songs: their song name keys, data.value: their titles
                 "versionof": {"set"}}
# the LNV fields a value can be chosen for
PICK_FIELDS = set(export.PICK_FIELDS) | set(export.PICK_SLOTS)
MAX_ITEMS = 20000   # decisions in one save
# Answers about people and companies, not about one client's songs: kept once, for every client
GLOBAL_DECISIONS = ("name:", "writer:", "pub:")


# what a decision's data can hold; anything else sent with it is left out
DECISION_DATA = {"keep", "row", "rows", "also", "was", "excluded", "type", "cover", "a", "b", "songs", "name", "value", "ipis", "to", "title",
                 "from", "family", "then", "level", "remark", "at",
                 # v3.1.6: an LNV-twice answer "different" with both: one song, both rows kept
                 "both"}


class BadDecision(ValueError):
    pass


def _numbers(v, what):
    """LNV or sheet rows: whole numbers only – one that is none would break every later load of the client."""
    if not isinstance(v, list) or len(v) > 2000 or not all(isinstance(x, int) and not isinstance(x, bool) or (isinstance(x, str) and x.isdigit()) for x in v):
        raise BadDecision(f"{what} must be a list of row numbers")
    return [int(x) for x in v]


def _checked(key, choice, data):
    """A decision's data as it is kept, once its key and data are what the screens send – BadDecision otherwise."""
    kind, _, rest = key.partition(":")
    if not rest:
        raise BadDecision(f"Unknown decision {key!r}")
    data = {k: v for k, v in data.items() if k in DECISION_DATA}
    if kind in ("title", "map", "type") and not rest.isdigit():
        raise BadDecision(f"{key!r} names no recording")
    # (v2.5.17: a song typed by the reviewer can be linked too – "versionof:t<its key>")
    if kind in ("class", "versionof", "sameisrc") and not (rest.isdigit() or (rest[:1] == "m" and rest[1:].isdigit())
                                               or (kind != "class" and re.fullmatch(r"t[0-9a-f]{1,40}", rest))):
        raise BadDecision(f"{key!r} names no LNV row or recording")
    if kind == "tag":
        rid, _, field = rest.partition(":")
        if not (rid[:1] == "m" and rid[1:].isdigit()) or (field not in export.SONG_TAGS and field not in NEW_ROW_ALTS):
            raise BadDecision(f"{key!r} names no recording or no detail of it")
    if kind == "complete" and len(rest) > 280:
        raise BadDecision(f"{key[:40]!r}… names no song")
    if kind == "pick":
        row, _, field = rest.partition(":")
        if not row.isdigit() or field not in PICK_FIELDS:
            raise BadDecision(f"{key!r} names no field of the LNV")
    if kind == "muso":
        rid, _, field = rest.partition(":")
        if not rid.isdigit() or field not in dataclean.EDIT_FIELDS:
            raise BadDecision(f"{key!r} names no field of the sheet")
    if choice is None:
        return data
    for k in ("rows", "also", "excluded", "was"):
        if k in data:
            data[k] = _numbers(data[k], k)
    for k in ("keep", "row") + (("to",) if kind == "map" else ()):
        if data.get(k) is not None and not (kind == "name" and k == "keep"):
            if not str(data[k]).isdigit():
                raise BadDecision(f"{k} must be a row number")
            data[k] = int(data[k])
    if kind == "map" and data.get("to") is None:
        raise BadDecision("The song it is mapped to is missing")
    for k in ("type", "cover", "a", "b", "name", "title", "from", "family", "then", "level") + (("to",) if kind != "map" else ()) + (("keep",) if kind == "name" else ()):
        if data.get(k) is not None:
            if not isinstance(data[k], (str, int)) or isinstance(data[k], bool):
                raise BadDecision(f"{k} must be text")
            data[k] = str(data[k])[:500]
    for k in ("songs", "ipis"):
        if k in data:
            if not isinstance(data[k], list) or len(data[k]) > 100 or not all(isinstance(x, str) for x in data[k]):
                raise BadDecision(f"{k} must be a list of texts")
            data[k] = [x[:500] for x in data[k]]
    if kind == "class" and data.get("type") is not None:   # the kind of version: an other version's only
        if choice not in ("version", "possible"):
            data.pop("type")
        elif not kinds.known(data["type"]):   # the app's own, or one a reviewer added (Settings / the kind's popup)
            raise BadDecision(f"Unknown kind of version {data['type'][:40]!r}")
    if "both" in data:   # yes or nothing: only on an LNV-twice "different"
        if data.pop("both") is True and kind == "dup" and choice == "different":
            data["both"] = True
    if data.get("remark") is not None and (not isinstance(data["remark"], int) or isinstance(data["remark"], bool)):
        raise BadDecision("remark must be a number")
    if "at" in data and (not isinstance(data["at"], int) or isinstance(data["at"], bool) or not 0 <= data["at"] < 1 << 53):
        raise BadDecision("at must be a time in ms")
    if "value" in data:
        v = data["value"]
        if not isinstance(v, (str, int, float, list)) or isinstance(v, bool) or (isinstance(v, list) and (len(v) > 100 or not all(isinstance(x, str) for x in v))):
            raise BadDecision("A value must be text")
        data["value"] = [x[:500] for x in v] if isinstance(v, list) else str(v)[:2000]
    if kind == "sameisrc":
        data = {"value": isrc_list(data.get("value") or [])}
        if not data["value"]:
            raise BadDecision("The ISRC it keeps is missing")
    if kind == "versionof" and (not data.get("songs") or not isinstance(data.get("value"), list) or len(data["value"]) != len(data["songs"])):
        raise BadDecision("The songs it is a version of are missing")
    if kind == "muso":
        if "value" not in data:
            raise BadDecision("The corrected value is missing")
        try:
            data["value"] = dataclean.edit_value(rest.partition(":")[2], data["value"])
        except ValueError as e:
            raise BadDecision(str(e))
    if kind in ("tag", "pick") and rest.rpartition(":")[2] in export.SONG_TAGS and data.get("value"):
        v = data["value"][0] if isinstance(data["value"], list) else data["value"]
        if len(str(v)) > 60:
            raise BadDecision(f"A {rest.rpartition(':')[2].lower()} is at most 60 letters")
    if kind == "pick" and rest.endswith(":Link") and data.get("value"):
        v = data["value"][0] if isinstance(data["value"], list) else data["value"]
        if not is_link(v):
            raise BadDecision("A link starts with http:// or https://")
    if kind == "pick" and rest.endswith(":Release date") and data.get("value"):
        v = data["value"][0] if isinstance(data["value"], list) else data["value"]
        if choice == "custom" and not norm_date(v):
            raise BadDecision("A release date is DD-MM-YYYY, e.g. 08-05-2013")
        data["value"] = show_date(v)
    if len(json.dumps(data)) > 20000:
        raise BadDecision("The answer is too long")
    return data


def _holds(sent):
    """The matches on screen a save sends along, checked: {song key: {"rows": {"5": "exact"}, "vers": {"version:…": 5}}}."""
    if sent is None:
        return {}
    if not isinstance(sent, dict) or len(sent) > 3000:
        raise BadDecision("The matches on screen could not be read")
    out = {}
    for song, h in sent.items():
        rows, vers = (h.get("rows") or {}, h.get("vers") or {}) if isinstance(h, dict) else (None, None)
        if not song or len(song) > 290 or not isinstance(rows, dict) or not isinstance(vers, dict) or len(rows) + len(vers) > 500 \
                or not all(str(r).isdigit() and lv in dataclean.LEVELS for r, lv in rows.items()) \
                or not all(k.startswith("version:") and len(k) <= 300 and isinstance(r, int) and not isinstance(r, bool) and r > 0 for k, r in vers.items()):
            raise BadDecision("The matches on screen could not be read")
        if rows or vers:
            out[f"hold:{song}"] = {"rows": rows, "vers": vers}
    return out


def _hold(client, holds):
    """Keep them – joined to the ones kept before, which stand. They are no answer: nothing to undo."""
    if not holds:
        return
    known = {d.key: d for d in client.clean_decisions.filter(key__in=list(holds))}
    fresh, more = [], []
    for key, h in holds.items():
        d = known.get(key)
        if d is None:
            fresh.append(CleanDecision(client=client, key=key, choice="rows", data=h))
            continue
        data = {k: {**h[k], **((d.data or {}).get(k) or {})} for k in ("rows", "vers")}
        if data != d.data:
            d.data = data
            more.append(d)
    CleanDecision.objects.bulk_create(fresh, ignore_conflicts=True)
    CleanDecision.objects.bulk_update(more, ["data"])


def _name_answers():
    """The "same person" answers every client shares."""
    return {a.key: {"choice": a.choice, "data": a.data} for a in NameAlias.objects.all()}


def _clean_decisions(client, rows=None, names=None):
    """The client's step 1 answers, with the "same person" answers every client shares. rows / names: the client's
    CleanDecisions and _name_answers(), when they were read already."""
    out = {d.key: {"choice": d.choice, "data": d.data} for d in (client.clean_decisions.all() if rows is None else rows) if not d.key.startswith(GLOBAL_DECISIONS)}
    out.update(_name_answers() if names is None else names)
    return out


def _drop_row_decisions(client):
    q = Q()
    for prefix in ROW_DECISIONS:
        q |= Q(key__startswith=prefix)
    client.clean_decisions.filter(q).delete()


def _dsp_json(dsp):
    if not dsp:
        return None
    return {"id": dsp.id, "name": dsp.original_name, "uploaded_at": dsp.uploaded_at.isoformat(), "source": dsp.source,
            "sheet": dsp.sheet, "stats": dsp.stats, "summary": dsp.summary}


def _dsp_key(dsp):
    return f"dsp-parsed-{dsp.id}-{hashlib.sha1(dsp.sheet.encode(), usedforsecurity=False).hexdigest()[:8]}-{ENGINE_VERSION}"


def _dsp_sheet(dsp):
    """The DSP sheet read, and its step 1 merge analysis (both cached per file and sheet)."""
    sheet = _cached(_dsp_key(dsp), lambda: dataclean.parse_dsp(dsp.file.path, dsp.sheet))
    return sheet, _cached(_dsp_key(dsp) + "-merge", lambda: songmerge.analyse(sheet["rows"]))


def _cached(key, build):
    value = cache.get(key)
    if value is None:
        value = build()
        cache.set(key, value, RESULT_TTL)
    return value


def _clean_result(client, decisions, dsp=None, index=None):
    """The match of the client's LNV with its newest DSP sheet (cached until a file or a learning decision changes),
    with every reviewer decision laid over it. dsp / index: the sheet and the IPI list, when they were read already –
    the sheet's headline numbers are then only set on it, not saved."""
    later = dsp is not None
    master, dsp = client.active_master(), dsp or client.dsp_files.order_by("-uploaded_at").first()
    if not master or not dsp:
        return master, dsp, None
    aliases, links = dataclean.learned(decisions)
    merges = {k: {"choice": d["choice"], "data": d["data"]} for k, d in decisions.items() if k.startswith(("merge:", "map:", "muso:"))}
    rules = dataclean.rules_of(decisions)
    index = ipilist.index() if index is None else index   # the IPI / CAE list: a member's pseudonyms and spellings are the member
    holds = dataclean.holds_of(decisions)
    stamp = (master.id, master.file.name, dsp.id, dsp.sheet, client.name, json.dumps([aliases, links, merges, rules, holds], sort_keys=True),
             index.version, ENGINE_VERSION)
    key = f"clean-{client.id}-{hashlib.sha1(repr(stamp).encode(), usedforsecurity=False).hexdigest()}"

    def build():
        parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
        sheet, merge = _dsp_sheet(dsp)
        with measure("processing"):
            return dataclean.match(parsed, sheet, client.name, {**ipi.aliases(index, parsed, sheet["rows"]), **aliases}, links,
                                   songmerge.songs(merge, decisions), rules, songmerge.moved_rows(merge, decisions),
                                   songmerge.row_edits(merge, decisions), holds)
    result = dataclean.apply_decisions(_cached(key, build), decisions)
    summary = {**dataclean.summary_counts(result), **({"flow": dsp.summary["flow"]} if (dsp.summary or {}).get("flow") else {})}
    if summary != dsp.summary:
        if not later:
            DspFile.objects.filter(pk=dsp.pk).update(summary=summary)
        dsp.summary = summary
    return master, dsp, result


def _clean_payload(client):
    decisions = _clean_decisions(client)
    try:
        master, dsp, result = _clean_result(client, decisions)
    except (FileNotFoundError, DriveError) as e:
        return JsonResponse({"error": f"A spreadsheet could not be opened: {e}"}, status=502)
    return JsonResponse({"master": _master_json(master), "dsp": _dsp_json(dsp), "result": result})


def _followed(client, parsed):
    """Titles chosen, recordings mapped and DSP values corrected name recordings by their sheet row: where each one is in
    the newer sheet ({key: (key, data) | None}). None at all when the older sheet cannot be read."""
    mine = {d.key: {"choice": d.choice, "data": d.data} for d in client.clean_decisions.all() if d.key.startswith(("title:", "map:", "muso:"))}
    old = client.dsp_files.order_by("-uploaded_at").first()
    if not mine or not old:
        return {}
    try:
        sheet, merge = _dsp_sheet(old)
    except (FileNotFoundError, DriveError, dataclean.DspFormatError):
        return {k: None for k in mine}
    return songmerge.follow(mine, (sheet["rows"], merge), (parsed["rows"], songmerge.analyse(parsed["rows"])))


def _follow(client, moved):
    """Write what _followed found: an answer whose recording is not in the newer sheet goes."""
    if not moved:
        return
    known = {d.key: d for d in client.clean_decisions.filter(key__in=list(moved))}
    client.clean_decisions.filter(key__in=list(moved)).delete()
    CleanDecision.objects.bulk_create([CleanDecision(client=client, key=to[0], choice=known[k].choice, data=to[1])
                                       for k, to in moved.items() if to and k in known])


@gzip_page
@require_http_methods(["GET", "POST", "DELETE"])
def client_clean(request, client_id):
    """GET: the Data clean result. POST: upload a DSP sheet (file), or pick another sheet of the current one (sheet).
    DELETE: remove the DSP sheets."""
    client = get_object_or_404(Client, pk=client_id)
    if request.method != "GET" and (busy := team.in_the_way(request, client, "Replace or remove the Muso sheet")):
        return busy
    if request.method == "DELETE":
        with transaction.atomic():
            team.next_rev(client, "files_rev")
            _delete_files_after_commit([f.file for f in client.dsp_files.all()])
            client.dsp_files.all().delete()
        return _clean_payload(client)
    if request.method == "POST":
        uploaded = request.FILES.get("file")
        sheet = (_body(request) if request.content_type == "application/json" else request.POST).get("sheet") or None
        if not uploaded:
            dsp = client.dsp_files.order_by("-uploaded_at").first()
            if not dsp or not sheet:
                return JsonResponse({"error": "No file was sent"}, status=400)
            try:
                parsed = dataclean.parse_dsp(dsp.file.path, sheet)
            except dataclean.DspFormatError as e:
                return JsonResponse({"error": str(e)}, status=422)
            dsp.sheet, dsp.source, dsp.stats = parsed["sheet"], parsed["source"], {**parsed["stats"], "sheets": parsed["sheets"]}
            with transaction.atomic():
                team.next_rev(client, "files_rev")
                dsp.save()
            cache.set(_dsp_key(dsp), parsed, RESULT_TTL)
            return _clean_payload(client)
        with tempfile.NamedTemporaryFile(suffix=Path(uploaded.name).suffix) as tmp:
            for chunk in uploaded.chunks():
                tmp.write(chunk)
            tmp.flush()
            try:
                parsed = dataclean.parse_dsp(tmp.name, sheet)
            except dataclean.DspFormatError as e:
                if _try_parse(tmp.name, SourceFile.MASTER)[0] is not None:
                    return JsonResponse({"error": "This is an LNV master. Upload it as the client's master; here goes the Muso, Apple Music or Spotify sheet."}, status=422)
                return JsonResponse({"error": str(e)}, status=422)
        uploaded.seek(0)
        follow = _followed(client, parsed)   # read before the newer sheet takes the older one's place
        dsp = DspFile(client=client, original_name=uploaded.name, source=parsed["source"], sheet=parsed["sheet"],
                      stats={**parsed["stats"], "sheets": parsed["sheets"]})
        try:
            dsp.file.save(uploaded.name, uploaded, save=False)   # store the file (Google Drive) before the database row
        except DriveError as e:
            return JsonResponse({"error": f"The file could not be saved: {e}"}, status=502)
        # Step 1 choices name rows of the old sheet; a new export has other rows.
        with transaction.atomic():
            team.next_rev(client, "files_rev")
            dsp.save()
            client.clean_decisions.filter(Q(key__startswith="merge:") | Q(key__startswith="type:") | Q(key__startswith="remark:#") | Q(key__startswith="hold:")).delete()
            _follow(client, follow)
            changes.close(client)
        cache.set(_dsp_key(dsp), parsed, RESULT_TTL)   # already read for the check: not read again
    return _clean_payload(client)


@gzip_page
@require_http_methods(["POST"])
def clean_decisions(request, client_id):
    """Many review decisions in one go: {items: [{key, choice, data?}], quiet?, hold?}; choice null clears a decision.
    hold: the matches on screen of the songs these answers concern ({song key: {rows: {LNV row: exact | possible}, vers:
    {version key: LNV row}}}) – they stay until each is answered. stamp: the page it comes
    from and the save that page had loaded (team.py) – the answers on a song somebody else has open, or saved since, are not
    written. quiet: answer only {saved, blocked: [why]} (step 1 saves as the reviewer goes; the result is rebuilt when it is next asked for)."""
    client = get_object_or_404(Client, pk=client_id)
    body = _body(request)
    items = {}
    sent = body.get("items") or []
    if not isinstance(sent, list) or len(sent) > MAX_ITEMS or not all(isinstance(x, dict) for x in sent):
        return JsonResponse({"error": "The answers could not be read"}, status=400)
    for item in sent:
        key, choice = str(item.get("key") or ""), item.get("choice")
        prefix = key.split(":", 1)[0]
        if len(key) > 300 or "\x00" in key or prefix not in CLEAN_CHOICES or (choice is not None and (not isinstance(choice, str) or choice not in CLEAN_CHOICES[prefix])):
            return JsonResponse({"error": f"Unknown decision {str(choice)[:40]!r} for {key[:80]!r}"}, status=400)
        if prefix == "song" and choice is not None:   # typed songs are checked: they come in by /songs/
            return JsonResponse({"error": "A typed song is saved with its form"}, status=400)
        try:
            data = _checked(key, choice, item.get("data") if isinstance(item.get("data"), dict) else {})
        except BadDecision as e:
            return JsonResponse({"error": str(e)}, status=400)
        items[key] = (choice, data, item.get("log"))
    items = {**_isrc_back(client, items), **items}
    try:
        holds = _holds(body.get("hold"))
    except BadDecision as e:
        return JsonResponse({"error": str(e)}, status=400)
    stamp = team.stamp_of(body)
    # what each answer is about: the songs it names, else the question itself (a name, a writer, a publisher)
    about = {k: team.songs_in((log or {}).get("songs") if isinstance(log, dict) else None) or {k[:200]: ""} for k, (_, _, log) in items.items()}
    with transaction.atomic():
        number = team.next_rev(client)
        stopped, blocked = team.screen(request, client, about, stamp)
        items = {k: v for k, v in items.items() if k not in stopped}
        saved = len(items)
        if not stopped or items:
            _hold(client, holds)
        if changes.save(client, items, request.user, _who(request), GLOBAL_DECISIONS):
            team.touch(client, number, (s for k in items for s in about[k]), stamp["page"], _who(request))
    if body.get("quiet"):
        return JsonResponse({"saved": saved, "blocked": blocked})
    return _clean_payload(client)


@gzip_page
@require_http_methods(["GET", "POST"])
def client_changes(request, client_id):
    """The Undo section (changes.py): every change made to a song in Muso vs LNV – undone, or made again."""
    client = get_object_or_404(Client, pk=client_id)
    if request.method == "POST":
        body = _body(request)
        ids = [int(i) for i in _list(body.get("undo")) if str(i).isdigit()]
        page = team.stamp_of(body)["page"]

        def check(songs):
            """Not on a song somebody else has open; the pages that have it loaded are told it changed."""
            songs, number = team.songs_in(songs), team.next_rev(client)
            _, why = team.screen(request, client, {"undo": songs}, {"page": page, "rev": None})
            if why:
                raise changes.Conflict(f"{team.sentence(why)}.")   # (the page says "Not saved:" before it)
            team.touch(client, number, songs, page, _who(request))
        try:
            if ids:
                undone = changes.undo(client, ids, request.user, _who(request), GLOBAL_DECISIONS, check)
            elif str(body.get("redo") or "").isdigit():
                undone = []
                changes.redo(client, int(body["redo"]), request.user, _who(request), GLOBAL_DECISIONS, check)
            else:
                return JsonResponse({"error": "Nothing to undo was sent"}, status=400)
        except changes.Conflict as e:
            return JsonResponse({"error": str(e)}, status=409)
        return JsonResponse({"undone": undone, "changes": changes.listing(client)})
    return JsonResponse({"changes": changes.listing(client)})


def _split_items(client, key, split, log):
    """v3.6.0: the ISRC a new song takes leaves the cell it was in – each LNV row's ISRC cell (a value picked) or the Muso
    recording's (its data corrected). One change with the song: undone together. Says in split what was there before."""
    keys = [f"pick:{r}:ISRC" for r in split["rows"]] if split["kind"] == "lnv" else [f"muso:{split['id']}:ISRC"]
    now = {d.key: d for d in client.clean_decisions.filter(key__in=keys)}
    for d in now.values():
        if split["isrc"] not in isrc_list((d.data or {}).get("value")):
            raise typed.TypedError({"isrc": f"{split['isrc']} is not in this cell any more – somebody changed it. Open the song again"})
    split["was"] = sorted(now)
    rest = [i for i in split["had"] if i != split["isrc"]]
    choice = "custom" if split["kind"] == "lnv" else "set"
    return {k: (choice, _checked(k, choice, {"value": rest}), log) for k in keys}


def _isrc_back(client, items):
    """v3.6.0: a song made from one ISRC taken away: the ISRC goes back where it was, its links to other songs go."""
    gone = [k for k, (choice, _, _) in items.items() if k.startswith("song:") and choice is None]
    out, now = {}, {}
    for d in client.clean_decisions.filter(key__in=gone).order_by("-id") if gone else []:
        split = (d.data or {}).get("split")
        if not split:
            continue
        log = {**(items[d.key][2] if isinstance(items[d.key][2], dict) else {}), "group": d.key}
        items[d.key] = (None, items[d.key][1], log)
        out[f"versionof:t{d.key[5:]}"] = (None, {}, log)
        keys = [f"pick:{r}:ISRC" for r in split["rows"]] if split["kind"] == "lnv" else [f"muso:{split['id']}:ISRC"]
        now.update({x.key: isrc_list((x.data or {}).get("value")) for x in client.clean_decisions.filter(key__in=[k for k in keys if k not in now])})
        for k in keys:
            if k not in now or split["isrc"] in now[k]:   # (put back meanwhile, or the file was replaced)
                continue
            have = {*now[k], split["isrc"]}
            now[k] = [i for i in split["had"] if i in have] + [i for i in now[k] if i not in split["had"]]
            as_file = k not in split.get("was", []) and now[k] == split["had"]
            choice = None if as_file else "custom" if split["kind"] == "lnv" else "set"
            out[k] = (choice, {} if as_file else {"value": now[k]}, log)
    return out


def _split_start(master, isrc, row, dsp=None, mine=()):
    """v3.6.0: what "Create new metadata" opens with: the LNV row's details, and who else has the ISRC. master: a
    MasterFile; mine: the LNV rows it is taken from."""
    parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
    song = next((s for s in parsed["songs"] if s["row"] == row), None)
    raw = _cached(f"master-row-{master.id}-{row}-{ENGINE_VERSION}", lambda: list(read_rows(master.file.path)[row - 1])) if song else None
    notes = [f"LNV row {s['row']} (“{s['title']}”) has this ISRC too – check that the LNV does not get it twice"
             for s in parsed["songs"] if s["row"] not in mine and isrc in s["isrcs"]][:3]
    if dsp and mine:
        titles = list(OrderedDict.fromkeys(r["title"] for r in _dsp_sheet(dsp)[0]["rows"] if isrc in r["isrcs"]))
        if titles:
            notes.append(f"{dsp.source} lists this ISRC as “{'”, “'.join(titles[:3])}” – do not give that recording a new row as well")
    return {"data": typed.from_row(_lnv_header(master), raw, song) if song else None, "notes": notes}


def _split_asked(request):
    """(ISRC, base row, the rows it is taken from) of ?split=…&row=…&mine=1,2 – None: something else is asked."""
    isrc = isrc_list(request.GET.get("split"))
    if not isrc:
        return None
    n = lambda x: int(x) if x.isascii() and x.isdigit() and len(x) < 9 else 0
    return isrc[0], n(request.GET.get("row", "")), {n(x) for x in request.GET.get("mine", "").split(",")[:200]} - {0}


def _lnv_header(master):
    return _cached(f"master-header-{master.id}-{ENGINE_VERSION}", lambda: list(read_rows(master.file.path)[0]))


@require_http_methods(["GET", "POST"])
def client_songs(request, client_id):
    """Add a song by typing it. GET: the form – the fields of the client's LNV. POST {data, key?, log?}: checked, then
    saved as a song added to the song data.to (key: an earlier one corrected). An ISRC the LNV or the Muso export
    already has is refused: that song is chosen from the sheet, not typed again."""
    client = get_object_or_404(Client, pk=client_id)
    master, dsp = client.active_master(), client.dsp_files.order_by("-uploaded_at").first()
    if not master or not dsp:
        return JsonResponse({"error": "Upload the LNV master and a DSP sheet first"}, status=409)
    try:
        header = _lnv_header(master)
        if request.method == "GET":
            if asked := _split_asked(request):
                return JsonResponse(_split_start(master, asked[0], asked[1], dsp, asked[2]))
            return JsonResponse(typed.form(header))
        body = _body(request)
        key = str(body.get("key") or "")
        was = client.clean_decisions.filter(key=key, choice="typed").first() if key else None
        if key and not was:
            return JsonResponse({"error": "This song is no longer there – it was removed or undone"}, status=409)
        # v3.6.0: made from one ISRC of a cell that has several – kept as it was when the song is corrected
        split = (was.data or {}).get("split") if was else typed.split_of(body["split"]) if body.get("split") else None
        data = typed.clean(body.get("data") if isinstance(body.get("data"), dict) else {}, header, split)
        parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
        sheet, _ = _dsp_sheet(dsp)
    except typed.TypedError as e:
        return JsonResponse({"error": str(e), "fields": e.fields}, status=422)
    except (FileNotFoundError, DriveError) as e:
        return JsonResponse({"error": f"A spreadsheet could not be opened: {e}"}, status=502)
    isrcs = set(isrc_list(data["isrc"])) - ({split["isrc"]} if split else set())   # (its own is in the files: moved here)
    # v2.5.14: the row whose own ISRC cell has it first – a row that holds it only in its society columns (the
    # Original holding its remix's ISRC) names the song by title, so that it can be found in the sheet
    row = next((s for s in parsed["songs"] if isrcs & set(isrc_list(s.get("isrc")))), None)
    held = next((s for s in parsed["songs"] if isrcs & set(s["isrcs"])), None)
    muso = next((r["title"] for r in sheet["rows"] if isrcs & set(r["isrcs"])), None)
    other = next((d.data.get("title") for d in client.clean_decisions.filter(key__startswith="song:").exclude(key=key) if set(isrc_list(data["isrc"])) & set(isrc_list(d.data.get("isrc")))), None)
    taken = f"LNV row {row['row']} (“{row['title']}”) has this ISRC already – choose it from the sheet" if row else \
        f"{dsp.source} has this ISRC already (“{muso}”) – choose it from the sheet" if muso else \
        f"LNV row {held['row']} (“{held['title']}”) has this ISRC in its society columns – choose that song from the sheet" if held else \
        f"You typed this ISRC already (“{other}”)" if other else ""
    if taken:
        return JsonResponse({"error": taken, "fields": {"isrc": taken}}, status=422)
    # v2.5.17: who added it ("Added by …") – the first one, kept when it is corrected
    data["by"] = str(((was.data or {}).get("by") if was else "") or _who(request))[:120]
    # v3.1.0: when it was added (kept when it is corrected) – "Added today" counts it
    data["at"] = str(((was.data or {}).get("at") if was else "") or timezone.now().isoformat())[:40]
    new = not key
    key = key or changes.new_key()
    log = body.get("log")
    items = {}
    if split:
        log = {**(log if isinstance(log, dict) else {}), "group": key}
    stamp = team.stamp_of(body)
    about = team.songs_in((body.get("log") or {}).get("songs") if isinstance(body.get("log"), dict) else None) or {key: data.get("title") or ""}
    with transaction.atomic():
        number = team.next_rev(client)
        _, blocked = team.screen(request, client, {key: about}, stamp)
        if blocked:
            return JsonResponse({"error": team.sentence(blocked)}, status=409)
        if split and new:
            try:
                items = _split_items(client, key, split, log)
            except typed.TypedError as e:
                return JsonResponse({"error": str(e), "fields": e.fields}, status=409)
        if split and data["place"] == "version" and (also := typed.also_of(body.get("also"))):
            items[f"versionof:t{key[5:]}"] = ("set", {"songs": [x["key"] for x in also], "value": [x["title"] for x in also]}, log)
        changes.save(client, {key: ("typed", data, log), **items}, request.user, _who(request), GLOBAL_DECISIONS)
        team.touch(client, number, about, stamp["page"], _who(request))
    return JsonResponse({"key": key})


def lnv_people(master):
    """v3.1.0: every person the LNV names, once per name: {name, ipi, joshua, role} – a name typed in Credits brings
    the Joshua ID (and CAE) the LNV has for it."""
    out = {}
    for s in master["songs"]:
        for g in ("composers", "authors", "publishers", "singers"):
            for p in s.get(g, []):
                k = " ".join(p["name"].lower().split())
                if not k:
                    continue
                have = out.setdefault(k, {"name": p["name"], "ipi": "", "joshua": "", "role": p.get("role") or ""})
                have["ipi"] = have["ipi"] or p.get("ipi") or ""
                j = p.get("joshua") or ""
                # (a society or role code written in that column – IPRS, NS, C – is no Joshua ID)
                have["joshua"] = have["joshua"] or ("" if re.fullmatch(r"[A-Za-z]{1,5}", j) else j)
    return [x for x in out.values() if x["ipi"] or x["joshua"]]


@require_http_methods(["GET"])
def client_people(request, client_id):
    """GET /api/clients/<id>/people/?stage=2 – v3.1.0: the people the client's LNV names with their CAE / IPI and Joshua
    ID (stage=2: the stage 2 LNV, LNV vs IPRS)."""
    client = get_object_or_404(Client, pk=client_id)
    if request.GET.get("stage") == "2":
        client.hold_masters()
        master = client.compare_master()
    else:
        master = client.active_master()
    if not master:
        return JsonResponse({"people": []})
    try:
        parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
    except (FileNotFoundError, DriveError, MasterFormatError):
        return JsonResponse({"people": []})
    return JsonResponse({"people": _cached(f"lnv-people-{master.id}-{ENGINE_VERSION}", lambda: lnv_people(parsed))})


@require_http_methods(["POST"])
def client_lists(request, client_id):
    """A list of the review screen as Excel, with the rows the screen shows: {name, sheets: [{name, header, rows}]}."""
    client = get_object_or_404(Client, pk=client_id)
    body = _body(request)
    sheets = []
    for s in _list(body.get("sheets")):
        header, rows = (s.get("header"), s.get("rows")) if isinstance(s, dict) else (None, None)
        if not isinstance(header, list) or not isinstance(rows, list) or not header or len(header) > 60 or len(rows) > 50000:
            return JsonResponse({"error": "The list could not be read"}, status=400)
        sheets.append({"name": s.get("name") or "List", "header": [str(h)[:80] for h in header],
                       "rows": [[v if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v if v is not None else "")[:2000] for v in r[:len(header)]]
                                for r in rows if isinstance(r, list)]})
    if not sheets or len(sheets) > 20:
        return JsonResponse({"error": "There is no list to download"}, status=400)
    name = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in f"{client.name}_{body.get('name') or 'list'}")[:120]
    return _xlsx(export.list_workbook(sheets), f"{name}_{date.today()}")


def _iprs_run(client):
    """The client's newest IPRS report that has its file."""
    return next((r for r in client.runs.filter(society="IPRS").order_by(*NEWEST_FIRST).prefetch_related("files")
                 if r.active_files()["iprs"]), None)


@require_http_methods(["GET"])
def client_steps(request, client_id):
    """The consolidate flow: ?step=1 the DSP sheet and the LNV, one case per song (review.py) · 3 the LNV against the
    IPRS report. Every answer carries the files and each step's counts (step 1: its own – the IPRS report is not
    worked out with every answer saved in step 2); ?row=N instead returns
    what the three files hold for that one LNV row. v2.7.0: kept ready for everyone on the client until something of it
    changes (ready.py)."""
    state = ready.mark(client_id)   # before anything else is read
    if state is None:
        raise Http404("No such client")
    step, row = request.GET.get("step", ""), request.GET.get("row")
    build = lambda: _steps(Client.objects.get(pk=client_id), state, step, row)
    return build() if row or step not in ("0", "1", "3") else ready.answer(request, f"steps{step}-{client_id}", state.steps, build)


def _steps(client, state, step, row=None):
    client.hold_masters()
    master = client.active_master()
    run = _iprs_run(client)
    dsp = client.dsp_files.order_by("-uploaded_at").first()
    answers = list(client.clean_decisions.all())
    files = {"lnv": _master_json(master), "dsp": _dsp_json(dsp), "iprs": None}
    if run:
        f = run.active_files()["iprs"]
        files["iprs"] = {"name": f.original_name, "uploaded_at": f.uploaded_at.isoformat(), "run": run.id,
                         "report_date": run.report_date.isoformat() if run.report_date else None, "works": None}
    lnv2 = client.stage2_master()
    files["lnv2"] = _master_json(lnv2)
    stage1 = _stage1_json(client)
    if stage1:   # answers changed after it was completed: the stage 2 LNV does not have them
        stage1["changed"] = any(d.updated_at > client.stage1_done_at for d in answers)
    out = {"files": files, "run": run.id if run else None, "source": dsp.source if dsp else "Muso", "rev": state.rev,
           "counts": {"1": None, "3": None}, "step": None, "stage1": stage1}
    if not master:
        return JsonResponse(out)
    decisions = _clean_decisions(client, answers, ready.shared("names", state, _name_answers))
    index = ipilist.index(state.ipi)
    saved = dsp.summary if dsp else None
    clean = None
    try:
        if dsp:
            _, dsp, clean = _clean_result(client, decisions, dsp, index)
        links = _decisions(run) if run and step != "1" else None
        result = compute(run, links) if run and step != "1" else None
        # step 2 reads the LNV as uploaded (stage 1); step 3 the one IPRS is checked against (stage 2, once there is one)
        parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
        compared = result["master"] if result and result.get("master") else parsed
        sheet, merge = _dsp_sheet(dsp) if dsp else (None, None)
    except (FileNotFoundError, DriveError) as e:
        return JsonResponse({"error": f"A spreadsheet could not be opened: {e}"}, status=502)
    if row:   # an LNV row of step 2: IPRS only where it is checked against this same LNV
        if not row.isdigit():
            return JsonResponse({"error": "row must be a row number"}, status=400)
        return JsonResponse({"records": steps.records_for_row(parsed, clean, None if lnv2 else result, int(row), out["source"])})
    built = {}
    if clean:
        built["1"] = review.build(sheet, merge, decisions, clean, parsed)
        if step == "1":
            known = ready.shared("remarks", state, remarks.rows)
            built["1"]["remarks"], built["1"]["remark_list"] = remarks.of(decisions, known), remarks.offered(known)
            built["1"]["version_kinds"] = ready.shared("kinds", state, kinds.added)   # the kinds of version reviewers added, for everyone
            built["1"]["song_lists"] = ready.shared("lists", state, songlists.added)   # v2.5.6: the languages, Types of Work, Work types added, for everyone
            built["1"]["updates"] = changes.updates(client, state.changes)   # last updated: the song to go on from
            # v2.5.4: when each song name was marked completed (the "Completed today" list)
            built["1"]["completed_at"] = {d.key[9:]: d.updated_at.isoformat() for d in answers if d.key.startswith("complete:") and d.choice == "yes"}
            # the names as the IPI / CAE list has them, for the review screens
            ipi.annotate_step(built["1"], index)
        # (v2.5.11: with the completed songs and their matches the step page counted)
        flow = {**((dsp.summary or {}).get("flow") or {}), "needs": built["1"]["counts"]["needs"], "songs": built["1"]["counts"]["songs"]}
        built["1"]["completed_count"] = flow.get("completed")
        dsp.summary = {**(dsp.summary or {}), "flow": flow}
        if dsp.summary != saved:   # the client list shows where the client is without computing
            DspFile.objects.filter(pk=dsp.pk).update(summary=dsp.summary)
        files["dsp"] = _dsp_json(dsp)
    if result and result.get("tunecodes"):
        aliases, _ = dataclean.learned(decisions)
        aliases = {**ipi.aliases(index, compared, []), **aliases}
        people = dataclean.People(aliases, dataclean._client_keys(compared["songs"], client.name), dataclean.rules_of(decisions))
        not_ours = _not_our_work(client)
        built["3"] = steps.step3(compared, result, links, not_ours, people, fill_plan(run, result, not_ours)["summary"])
        files["iprs"]["works"] = result["iprs"]["stats"]["works"]
    out["counts"] = {k: (built[k]["counts"] if k in built else None) for k in ("1", "3")}
    out["step"] = built.get(step)
    return JsonResponse(out)


def _typed_part(songs, parsed, arrange, plan=None):
    """The typed songs as the LNV takes them: each with the song it was added to as its original – its LNV row, else the
    new row it gets – and the song name it sits under. v2.5.17: one put in Original is merged into the song's one row
    (plan["keep"]: its title joins the Alternative work name, its ISRCs the ISRC cell, its links the row's) – or into
    the recording that is the Original's new row (plan["solo_rows"]); with neither it is the song's row itself."""
    by_row = {s["row"]: s for s in parsed["songs"]}
    out = []
    for t in songs:
        fam = t["family"]
        while fam in arrange["joins"]:
            fam = arrange["joins"][fam]
        data = t["data"]
        if data.get("place") in ("not_ours", "deleted"):   # v3.6.0: no row
            continue
        place = "original" if data.get("place") == "original" else "version"
        if place == "original" and data.get("split"):   # v3.6.0: a song of its own – never merged back into the one it left
            out.append({"key": t["key"], "data": data, "family": None, "original": None, "place": place})
            continue
        if place == "original" and plan is not None:
            isrcs = isrc_list(data.get("isrc"))
            names = [data.get("title") or "", *[x for x in re.split(r"\s*[;|]\s*", data.get("alt_title") or "") if x]]
            keep = next((r for r, m in plan["keep"].items() if m.get("family") == fam), None)
            if keep is not None:
                m = plan["keep"][keep]
                m["names"] = [*m["names"], *[x for x in names if clean_text(x)]]
                m["isrcs"] = list(OrderedDict.fromkeys([*m["isrcs"], *isrcs]))
                m["links"] = list(OrderedDict.fromkeys([*(m.get("links") or []), *(data.get("links") or [])]))
                out.append({"key": t["key"], "data": data, "family": fam, "original": None, "place": place, "merged": keep})
                continue
            lead = next((x for x in plan["solo_rows"] if x.get("family") == fam and x["class"] == "exact"), None)
            if lead is not None:
                lead["alt"] = [*lead["alt"], *[x for x in names if clean_text(x) and x not in lead["alt"]]]
                lead["isrcs"] = list(OrderedDict.fromkeys([*lead["isrcs"], *isrcs]))
                out.append({"key": t["key"], "data": data, "family": fam, "original": None, "place": place, "merged": "new"})
                continue
        if place == "original":   # no row of the song in the LNV: it is the song's row
            out.append({"key": t["key"], "data": data, "family": fam, "original": None, "place": place})
            continue
        home = next((by_row[r] for r in t["rows"] + (arrange["mains"].get(fam) or {}).get("rows", []) if r in by_row), None)
        original = {"title": home["title"], "album": home.get("movie", ""), "row": home["row"], "add": None} if home \
            else {"title": t["to_title"], "album": "", "row": None, "add": t["add"]} if t["to_title"] else None
        out.append({"key": t["key"], "data": data, "family": fam, "original": original, "place": place, **({"open": True} if data.get("place") == "check" else {})})
    return out


def _moved_isrcs(part, songs):
    """v3.6.0: an ISRC made a song of its own is that song's only: nothing the app adds by itself brings it back to a row
    (the Original's merged ISRCs, a linked row's). Another LNV row that has it by itself keeps it (the popup said so);
    so does a recording with no other ISRC."""
    gone, own = {}, part.get("lnv_isrcs") or {}
    for t in songs:
        if split := t["data"].get("split"):
            gone.setdefault(split["isrc"], set()).update(split.get("rows") or ())
    if not gone:
        return
    left = lambda v: [i for i in v or [] if i not in gone]
    for k in ("isrcs", "lnv_isrcs"):
        part[k] = {r: [i for i in v if i not in gone or (r not in gone[i] and i in own.get(r, ()))] for r, v in (part.get(k) or {}).items()}
    for k, xs in (("versions", part["versions"].get("rows", [])), ("adds", part["adds"])):
        new = [{**x, "isrcs": left(x["isrcs"])} if left(x.get("isrcs")) else x for x in xs]
        if k == "versions":
            part["versions"] = {**part["versions"], "rows": new}
        else:
            part["adds"] = new


def _dsp_part(decisions, master, dsp, clean):
    """What step 2 (Muso vs LNV) writes into the LNV – the reviewer's answers, else the app's – and the rows' order
    (each song's rows together under its main version, step 2's song names). (None, {}) without a DSP export."""
    if not clean:
        return None, {}
    choice = lambda item: (item.get("decision") or {}).get("choice")
    # fields the reviewer left blank on purpose: nothing fills them
    blank = {tuple(k.split(":", 2)[1:]) for k, d in decisions.items()
             if k.startswith("pick:") and (d.get("choice") == "blank" or d.get("choice") == "lnv" and not (d.get("data") or {}).get("value"))}
    part = {
        "fills": [f for f in clean["fills"] if choice(f) == "accept" and (str(f["row"]), review.FILL_FIELDS.get(f["field"], f["field"])) not in blank
                  and (str(f["row"]), f["field"]) not in blank],   # v2.5.11: a Duration left blank (step 2's own name)
        "adds": [m for m in clean["missing"] if choice(m) == "add"],
        "repeats": [{"row": r["row"], "keep": d["data"]["keep"]} for c in clean["duplicates"] for d in [c.get("decision") or {}]
                    if d.get("choice") == "duplicate" and not d.get("auto") and (d.get("data") or {}).get("keep")
                    for r in c["rows"] if r["row"] != d["data"]["keep"]],
        # the values the reviewer chose over the LNV's own: "pick:<row>:<field>" = muso (the DSP's) or custom (typed),
        # data.value
        "picks": [{"row": int(k.split(":")[1]), "field": k.split(":", 2)[2], "value": (d.get("data") or {}).get("value"), "choice": d.get("choice"),
                   **({"why": "typed by the reviewer"} if d.get("choice") == "custom" else {}),
                   **({"why": "the name in the IPI / CAE list, chosen by the reviewer", "ipis": (d.get("data") or {}).get("ipis") or []}
                      if d.get("choice") == "ipi" else {})}
                  for k, d in decisions.items() if k.startswith("pick:") and d.get("choice") in ("muso", "custom", "ipi", "blank")],
        # the fields where the reviewer chose a value (the LNV's own too): the IPI / CAE list does not change their names
        "kept": sorted({(int(k.split(":")[1]), k.split(":", 2)[2]) for k, d in decisions.items() if k.startswith("pick:")}),
        # v3.8.0: the LNV's own ISRC kept by the reviewer – written where the row has it only in its society columns
        "lnv_kept": {int(k.split(":")[1]): (d.get("data") or {})["value"] for k, d in decisions.items()
                     if k.startswith("pick:") and k.endswith(":ISRC") and d.get("choice") == "lnv" and (d.get("data") or {}).get("value")},
        "ipi": ipilist.index(),
        # every ISRC of each linked row, the LNV's and the DSP's
        "isrcs": clean.get("isrcs") or {},
        "source": dsp.source}
    # each version of a song the LNV lacks gets a row of its own
    parsed = _cached(f"master-parsed-{master.id}-{ENGINE_VERSION}", lambda: parse_master(master.file.path))
    sheet, merge = _dsp_sheet(dsp)
    # v2.3.0: every ISRC the LNV has for a row – its society columns' too: a blank ISRC cell gets them
    part["lnv_isrcs"] = {s["row"]: s["isrcs"] for s in parsed["songs"] if s.get("isrcs")}
    step = review.build(sheet, merge, decisions, clean, parsed)
    arrange = review.families(step["cases"])
    # the sections of step 2: an exact match is one row (its other rows merged into it), the possible matches and the
    # other versions one row each under it
    plan = review.export_plan(step["cases"], decisions, arrange)
    arrange = {**arrange, "rows": {**plan["rows"], **(arrange.get("rows") or {})}, "rank": plan["rank"], "isrc_rank": plan["isrc_rank"],
               "keep": {r: m["family"] for r, m in plan["keep"].items()}, "checked": plan["checked"], "isrc_checked": plan["isrc_checked"],
               "isrc_family": plan["isrc_family"]}
    # v2.5.14: a match linked to other songs is also an other version of each – its Orginal Title names them all: an LNV
    # row by its number, a recording beside no LNV row by its ISRCs (its new row)
    also = {"rows": {}, "isrcs": {}}
    typed_isrcs = {t["key"][5:]: isrc_list(t["data"].get("isrc")) for t in step["typed"]}
    for k, v in review.version_of(decisions).items():
        pairs = list(zip(v["songs"], v["titles"]))
        if k.isdigit():
            also["rows"][int(k)] = pairs
        elif k[:1] == "t":   # v2.5.17: a song typed by the reviewer – its new row, by its ISRCs
            also["isrcs"].update({i: pairs for i in typed_isrcs.get(k[1:]) or ()})
        elif (found := dataclean.part_of(clean, int(k[1:]), original=True)):
            also["isrcs"].update({i: pairs for i in found[1].get("isrcs") or ()})
    arrange["also"] = also
    # v2.5.13: a recording mapped onto another song sits under that song's name (its Orginal Title), whatever its title
    mapped = {i for rid in songmerge.moves(decisions) if (found := dataclean.part_of(clean, rid, original=True)) for i in found[1].get("isrcs") or ()}
    arrange["isrcs"] = {**{i: plan["isrc_family"][i] for i in mapped if i in plan["isrc_family"]}, **(arrange.get("isrcs") or {})}
    part["typed"] = _typed_part(step["typed"], parsed, arrange, plan)
    # v3.6.0: a song of its own made from an ISRC goes with the song it left in the Completed songs download
    arrange["isrc_family"] = {**arrange["isrc_family"], **{i: t["family"] for t in step["typed"] if t["data"].get("split") and t["family"]
                                                           for i in isrc_list(t["data"].get("isrc"))}}
    part["versions"] = dataclean.lnv_versions(clean, parsed["songs"], songmerge.moves(decisions))
    # a recording put in Original gets no row of its own (the Original row has it), nor does a deleted one
    gone = {x for rid in plan["gone"] if (found := dataclean.part_of(clean, rid)) for x in found[1].get("sheet") or ()}
    part["versions"]["rows"] = [v for v in part["versions"].get("rows", []) if not set(v.get("sheet") or ()) & gone]
    # every recording the reviewer checked beside no LNV row is in the LNV – also while its song is not answered yet
    have = {x for v in part["versions"]["rows"] for x in v.get("sheet") or ()}
    by_row = {s["row"]: s for s in parsed["songs"]}
    # the recordings of the songs added as new songs: never a second row (v2.2.1: the main version put in a section)
    adding = {x for m in part["adds"] for q in [m.get("original") or {}, *(m.get("parts") or [])] for x in q.get("sheet") or ()}
    for x in plan["solo_rows"]:
        found = dataclean.part_of(clean, x["id"], original=True)
        if not found:
            continue
        song, p = found
        if set(p.get("sheet") or ()) & adding:
            continue
        if set(p.get("sheet") or ()) & have:
            row = next(v for v in part["versions"]["rows"] if set(v.get("sheet") or ()) & set(p.get("sheet") or ()))
        else:
            home = by_row.get(x["home"])
            original = {"title": home["title"], "album": home.get("movie", ""), "row": home["row"], "add": None, "language": home.get("language", "")} if home \
                else {"title": x["main"], "album": "", "row": None, "add": None, "language": ""}
            row = {"lyricists": song["lyricists"], "composers": song["composers"], **p, **dataclean.typed_in(song, p), "original": original}
            part["versions"]["rows"].append(row)
            have.update(p.get("sheet") or ())
        if x.get("lead"):   # v2.2.1: the main version as the Original's new row – the song itself, no version
            row["lead"] = True
        # Original held recordings only: this one is the row, the others' titles its work names, their ISRCs its own
        if x.get("alt"):
            row["alt"] = list(OrderedDict.fromkeys([*(row.get("alt") or []), *x["alt"]]))
        if x.get("alt_movies"):   # v2.5.9: their films / albums it does not have
            row["alt_movies"] = list(OrderedDict.fromkeys([*(row.get("alt_movies") or []), *x["alt_movies"]]))
        if x.get("isrcs"):
            row["isrcs"] = list(OrderedDict.fromkeys([*(row.get("isrcs") or []), *x["isrcs"]]))
    # v2.2.1: the main version with a row of its own: its ISRCs leave the linked rows that only got them from it
    mine = {i for x in plan["solo_rows"] if x.get("main") and (found := dataclean.part_of(clean, x["id"], original=True))
            for i in found[1].get("isrcs") or ()}
    if mine:
        own = lambda k: set((by_row.get(int(k)) or {}).get("isrcs") or ()) if str(k).isdigit() else set()
        part["isrcs"] = {k: [i for i in v if i not in mine or i in own(k)] for k, v in part["isrcs"].items()}
    # the titles the reviewer chose, where each recording lands (after the older Title picks: they win)
    titles = dataclean.titles_of(decisions, songmerge.titles_now(sheet, merge, decisions))
    titled, part["versions"], part["adds"] = dataclean.apply_titles(clean, part["versions"], part["adds"], titles)
    # v2.3.3: a title chosen for one LNV row by itself ("pick:<row>:Title") wins there over its recording's
    own_titles = {int(k.split(":")[1]) for k, d in decisions.items() if k.startswith("pick:") and k.endswith(":Title") and d.get("choice")}
    part["picks"] += [t for t in titled if t["row"] not in own_titles]
    # the work name of the source that was not kept: the Alternative Work Name
    part["alternatives"] = dataclean.alternative_names(clean, titles, parsed["songs"])
    # v2.5.9: the film / album names of each row in Original / Other version: the ones it does not keep are its
    # Alternate Film / album
    part["films"] = plan.get("films") or {}
    # why a song was mapped: the Remark column, on the row the song has or gets
    part["remarks"], part["versions"], part["adds"] = dataclean.place_remarks(
        clean, part["versions"], part["adds"], {k: v["name"] for k, v in remarks.of(decisions).items()})
    # v3.8.0: a recording kept in Other version with the Original's ISRC ("sameisrc:m<id>") has it on its new row
    arrange["same_isrc"], arrange["solo_as"] = review.same_isrc_of(decisions), plan["solo_as"]
    asked = {int(k[1:]): v for k, v in arrange["same_isrc"].items() if k[:1] == "m"}
    part["versions"], part["adds"] = dataclean.isrcs_once(part["versions"], part["adds"], part["isrcs"], clean.get("isrc_rows") or {}, asked)
    _song_tags(part, decisions, plan, by_row)
    _new_row_alts(part, decisions)
    # Deleted in step 2: the LNV row leaves the file
    part["delete"] = sorted(set(plan["delete"]))
    # v3.3.0: Not our client – the matches put there (out of the file like Deleted) and the whole songs answered so: a
    # row each on the download's "Not our client" sheet
    whole = []
    for c in step["cases"]:
        if c["kind"] in ("names", "twice") or c["answer"].get("choice") != "not_ours":
            continue
        recs = [r for r in c["muso"] if r.get("in")] or c["muso"]
        orig = next((r for r in recs if r.get("part") == "original"), recs[0] if recs else None)
        if orig:
            isrcs = list(OrderedDict.fromkeys(i for r in recs for i in (r["fields"].get("ISRC") or [])))
            whole.append({"row": None, "song": c.get("title") or "", "what": "whole song" + (f" · {len(recs)} recordings" if len(recs) > 1 else "")
                          + (" (the app's answer)" if c["answer"].get("by") != "you" else ""), "fields": {**orig["fields"], "ISRC": isrcs}})
    part["not_ours"] = plan.get("not_ours", []) + whole + [
        {"row": None, "song": t["to_title"] or t["data"]["title"], "what": "one ISRC of the song", "fields": t["record"]["fields"]}
        for t in step["typed"] if t["data"].get("place") == "not_ours"]
    # the Original's one row: its other rows go, their titles join its Alternative Work Name, their ISRCs its ISRC cell
    part["merge"], part["links"] = {}, {}
    for keep, m in plan["keep"].items():
        part["merge"][keep] = m["drop"]
        part["links"][keep] = m.get("links") or []   # v2.4.0: every link goes on the Original
        if m["drop"] or len(m["names"]) > 1:
            chosen = next((p["value"] for p in reversed(part["picks"]) if p["row"] == keep and p["field"] == "Title" and p.get("value")), None)
            final = (chosen[0] if isinstance(chosen, list) else chosen) or m["names"][0]
            names = part["alternatives"].get(keep, [])
            part["alternatives"][keep] = names + [x for x in dataclean.other_names(final, *m["names"]) if not any(dataclean.same_name(x, y) for y in names)]
        if m["drop"] or m["isrcs"]:
            part["isrcs"] = {**part["isrcs"], keep: list(OrderedDict.fromkeys([*(part["isrcs"].get(keep) or []), *m["isrcs"]]))}
    _moved_isrcs(part, step["typed"])
    return part, arrange


# v2.5.9: what a recording beside no LNV row gets on its new row besides its song details: its Alternate title and
# Alternate Film / album, chosen in step 2 ("tag:m<recording id>:<field>") – the screen's NEW_ROW_ALTS
NEW_ROW_ALTS = {"Alternate title": "alt", "Alternate Film / album": "alt_movies"}


def _new_row_alts(part, decisions):
    """v2.5.9: the Alternate title and Alternate Film / album typed (or left blank: "") for a recording beside no LNV
    row, written on the new row it gets – over the ones it gets by itself (the Original's merged recordings)."""
    own = {}   # recording id -> {"alt": [...], "alt_movies": [...]}
    for k, v in review.tags_of(decisions).items():
        rid, _, field = k[5:].partition(":")
        if rid.isdigit() and field in NEW_ROW_ALTS:
            own.setdefault(int(rid), {})[NEW_ROW_ALTS[field]] = [clean_text(v)] if clean_text(v) else []
    if not own:
        return
    rows = [(v, v.get("sheet") or ()) for v in part["versions"].get("rows", [])]
    for m in part["adds"]:   # a song added as new: the row of its original (or the song itself)
        target = m.get("original") if "original" in m else m
        if target:
            rows.append((target, target.get("sheet") or ()))
    for row, ids in rows:
        mine = next((own[i] for i in ids if i in own), None)
        if mine:
            row.update(mine)


def _song_tags(part, decisions, plan, by_row):
    """v2.5.6: step 2's song details on the new rows – Language, Type of Work, Work type. A version names its Original's:
    the value picked on the Original's LNV row ("pick:<row>:<field>"), else that row's own – or, with the main version
    put in Original as a new row, the one picked for it – unless one was picked for the recording itself
    ("tag:m<id>:<field>": its "tags")."""
    cols = export.SONG_TAGS
    picked = {}   # (LNV row, column) -> value
    for k, d in decisions.items():
        row, _, field = k[5:].partition(":") if k.startswith("pick:") else ("", "", "")
        if field in cols and row.isdigit() and d.get("choice") in ("muso", "custom", "blank"):
            v = (d.get("data") or {}).get("value")
            picked[int(row), cols[field]] = "" if d.get("choice") == "blank" else str(v[0] if isinstance(v, list) and v else v or "")
    own = {}   # recording id -> {column: value}
    for k, v in review.tags_of(decisions).items():
        rid, _, field = k[5:].partition(":")
        if rid.isdigit() and field in cols:
            own.setdefault(int(rid), {})[cols[field]] = v
    # the main version as the Original's new row: its song's other new rows name its details
    lead = {x["family"]: own[x["id"]] for x in plan["solo_rows"] if x.get("lead") and x["id"] in own}
    by_lead = {x["id"]: lead[x["family"]] for x in plan["solo_rows"] if not x.get("lead") and x.get("family") in lead}

    def of_row(o):   # the Original's details: its LNV row's, the values picked on it over them
        if not o or o.get("row") not in by_row:
            return o
        home = by_row[o["row"]]
        return {**o, **{c: picked.get((o["row"], c), home.get(c, "")) for c in cols.values()}}
    for v in part["versions"].get("rows", []):
        o, ids = of_row(v.get("original")), v.get("sheet") or ()
        if o is not None and o.get("row") is None:
            o = {**o, **next((by_lead[i] for i in ids if i in by_lead), {})}
        v["original"] = o
        mine = next((own[i] for i in ids if i in own), None)
        if mine:
            v["tags"] = dict(mine)
    # a song added as new: its row's recording names its details – and its versions' Original's
    added = {}
    for m in part["adds"]:
        if m.get("origin"):
            m["origin"] = of_row(m["origin"])
        ids = ((m.get("original") or {}) if "original" in m else m).get("sheet") or ()
        mine = next((own[i] for i in ids if i in own), None)
        if mine:
            m["tags"] = dict(mine)
            added[m.get("key")] = mine
    for v in part["versions"].get("rows", []):
        o = v.get("original")
        if o and o.get("row") is None and o.get("add") in added:
            v["original"] = {**o, **added[o["add"]]}


def _stage1_lnv(client, order="song", rows="all", found=None):
    """found (v3.8.0): a list that gets the songs whose Other version has the Original's ISRC (export.same_isrcs).
    The stage 1 LNV: the client's LNV as uploaded with step 2's answers written in, the rows A–Z by song (each song's
    rows together under its main version) or by album. None without the LNV."""
    decisions = _clean_decisions(client)
    master, dsp, clean = _clean_result(client, decisions)
    if not master:
        return None
    part, arrange = _dsp_part(decisions, master, dsp, clean)
    # rows="checked": only the songs checked in step 2 (the download); "completed": only the songs saved to the LNV after
    # their preview (v2.3.0); "all": every row of the LNV (the stage 2 LNV)
    only = {"only_checked": rows in ("checked", "completed")}
    if rows == "completed":
        only["only_families"] = set(review.completed_of(decisions))
    return export.final_report(master.file.path, dsp=part, arrange={**arrange, **only, "found": found}, order=order)


ORDERS = ("song", "album")


def lnv_update_export(request, client_id):
    """?stage=1: the stage 1 LNV – step 2's result, A–Z by song or (?order=album) by album. Else the final LNV: the
    stage 2 LNV with step 3's answers (IPRS codes and statuses, the IPRS-only works, the values taken from IPRS) – or,
    for a client from before stages (no stage 2 LNV), the LNV as uploaded with both steps' answers. One file."""
    client = get_object_or_404(Client, pk=client_id)
    order = request.GET.get("order") if request.GET.get("order") in ORDERS else "song"
    name = client.name.replace(" ", "_")
    if request.GET.get("stage") != "1" and not stage2_open(request.user):   # v3.1.3: the stage 2 / final LNV
        return JsonResponse({"error": STAGE2_CLOSED}, status=403)
    try:
        if request.GET.get("stage") == "1":
            # the songs checked in step 2 (the default) – or ?rows=all, every row of the LNV
            rows = request.GET.get("rows") if request.GET.get("rows") in ("all", "completed") else "checked"
            found = []
            content = _stage1_lnv(client, order, rows, found)
            if content is None:
                return JsonResponse({"error": "Upload the LNV master first"}, status=409)
            if request.GET.get("preview") == "1":   # v2.3.0: the very file, as rows to look at before downloading it
                return JsonResponse({**export.lnv_preview(content), "shared": found})
            if request.GET.get("check") == "1":   # v3.8.0: asked before the download: the same ISRC in Original and Other version
                return JsonResponse({"shared": found})
            return _xlsx(content, f"{name}_LNV_stage1{'' if rows == 'all' else '_' + rows}{'_by_album' if order == 'album' else ''}_{date.today()}")
        run = _iprs_run(client)
        result = compute(run) if run else None
        lnv2 = client.stage2_master()
        if lnv2 and request.GET.get("classic") != "1":
            # v3.0.0: LNV vs IPRS as the reviewer answered it on the songs (?classic=1: the earlier match & review's)
            from .iprs_stage import final_lnv
            content = final_lnv(client)
            if content is not None:
                # v3.0.2: from step 3 (?stage=2) it is the stage 2 LNV – the same file, named so
                return _xlsx(content, f"{name}_LNV_{'stage2' if request.GET.get('stage') == '2' else 'final'}_{date.today()}")
        if lnv2:   # step 2 is in it already; its change list stays, step 3's goes on a sheet of its own
            if not (result and result.get("final")):
                return _xlsx(export.names_cased(lnv2.file.path), f"{name}_LNV_final_{date.today()}")
            content = export.final_report(lnv2.file.path, result["iprs"], result["final"], _master_edits(client),
                                          fill_plan(run, result), log_name="MRM changes IPRS")
            return _xlsx(content, f"{name}_LNV_final_{date.today()}")
        decisions = _clean_decisions(client)
        master, dsp, clean = _clean_result(client, decisions)
        if not master:
            return JsonResponse({"error": "Upload the LNV master first"}, status=409)
        part, arrange = _dsp_part(decisions, master, dsp, clean)
        if result and result.get("final"):
            content = export.final_report(master.file.path, result["iprs"], result["final"], _master_edits(client),
                                          fill_plan(run, result), part, arrange=arrange, order=order)
        else:
            content = export.final_report(master.file.path, dsp=part, arrange=arrange, order=order)
    except (FileNotFoundError, DriveError) as e:
        return JsonResponse({"error": f"The LNV could not be opened: {e}"}, status=502)
    return _xlsx(content, f"{name}_LNV_final_{date.today()}")


def merge_export(request, client_id):
    """Step 1's Excel: Merged Songs + All Songs, as MRM-Extractor writes it."""
    client = get_object_or_404(Client, pk=client_id)
    decisions = _clean_decisions(client)
    _, dsp, clean = _clean_result(client, decisions)
    if not clean:
        return JsonResponse({"error": "Upload the LNV master and a DSP sheet first"}, status=409)
    sheet, merge = _dsp_sheet(dsp)
    return _xlsx(songmerge.workbook(sheet, merge, decisions, steps.credits(clean)),
                 f"{client.name.replace(' ', '_')}_{dsp.source.replace(' ', '_')}_merged_{date.today()}")


@require_http_methods(["GET"])
def clean_rows(request, client_id):
    """Every column the DSP sheet holds for ?rows=<sheet row>,… – blank and "N/A" cells left out."""
    dsp = get_object_or_404(Client, pk=client_id).dsp_files.order_by("-uploaded_at").first()
    if not dsp:
        return JsonResponse({"error": "Upload a DSP sheet first"}, status=409)
    sheet, _ = _dsp_sheet(dsp)
    wanted = {int(x) for x in request.GET.get("rows", "").split(",") if x.strip().isdigit()}
    return JsonResponse({"rows": [
        {"row": r["row"], "fields": [{"name": h, "value": str(v).strip()} for h, v in zip(sheet["header"], r["cells"])
                                     if h and str(v or "").strip() and not dataclean.is_placeholder(v)
                                     and not str(v).startswith("Not provided")]}
        for r in sheet["rows"] if r["row"] in wanted]})


def clean_export(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    decisions = _clean_decisions(client)
    _, dsp, result = _clean_result(client, decisions)
    if not result:
        return JsonResponse({"error": "Upload the LNV master and a DSP sheet first"}, status=409)
    return _xlsx(export.clean_workbook(client, dsp.original_name, result),
                 f"{client.name.replace(' ', '_')}_data_clean_{dsp.source.replace(' ', '_')}_{date.today()}")


def _as_get(request):
    request.method = "GET"
    return request


@require_http_methods(["POST"])
def client_societies(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    codes = _list(_body(request).get("societies"))
    bad = [str(c) for c in codes if not isinstance(c, str) or c not in SOCIETY_CODES]
    if bad:
        return JsonResponse({"error": f"Not available yet: {', '.join(bad)}"}, status=400)
    for code in codes:
        ClientSociety.objects.get_or_create(client=client, society=code)
    return client_detail(_as_get(request), client_id)


@require_http_methods(["DELETE", "POST"])
def client_society(request, client_id, society):
    """DELETE removes a society that has no reports yet. POST starts a new report for it."""
    client = get_object_or_404(Client, pk=client_id)
    cs = get_object_or_404(ClientSociety, client=client, society=society)
    if request.method == "DELETE":
        # Remove the society completely: its reports (and files), its statuses and follow-ups, and any work
        # that only existed because of it (e.g. songs the IPRS report added).
        runs = list(client.runs.filter(society=society))
        for run in runs:
            _delete_run(run)
        Registration.objects.filter(work__client=client, society=society).delete()
        Task.objects.filter(client=client, society=society).delete()
        if society == "IPRS":
            client.works.filter(origin="iprs").delete()  # songs that only the IPRS report added
        if not client.runs.exists():
            client.works.all().delete()
        cs.delete()
        return client_detail(_as_get(request), client_id)
    data = _body(request)
    run = Run.objects.create(name=f"{client.name} – {society} report", client=client, society=society,
                             client_name=client.name, client_ipi=client.ipi,
                             report_date=_date(data.get("report_date")) or date.today())
    return JsonResponse(_run_json(run), status=201)


# ---------------------------------------------------------------- tasks

def _tasks_qs(client):
    return client.tasks.select_related("work", "opened_run", "closed_run").defer(*TASK_WORK_HEAVY, *TASK_RUN_HEAVY).prefetch_related(
        Prefetch("work__registrations", Registration.objects.only("id", "work_id", "society", "codes")))


def client_tasks(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    return JsonResponse({"tasks": [_task_json(t) for t in _tasks_qs(client)]})


def _apply(task, data, latest):
    if "state" in data and data["state"] in TASK_STATES and data["state"] != task.state:
        old = task.get_state_display()
        task.state = data["state"]
        task.closed_run = latest if data["state"] in Task.CLOSED else None
        TaskEvent.objects.create(task=task, kind="state", text=f"{old} → {task.get_state_display()}")
    if "owner" in data and (data["owner"] or "") != task.owner:
        task.owner = _text(data["owner"])[:100]
        TaskEvent.objects.create(task=task, kind="owner", text=f"Owner: {task.owner or 'nobody'}")
    if "due_date" in data:
        due = _date(data["due_date"])
        if due != task.due_date:
            task.due_date = due
            TaskEvent.objects.create(task=task, kind="due", text=f"Due date: {_iso(due) or 'none'}")
    if "note" in data and data["note"] != task.note:
        task.note = data["note"] or ""
        if task.note:
            TaskEvent.objects.create(task=task, kind="note", text=task.note)
    task.save()


@require_http_methods(["POST"])
def tasks_bulk(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    data = _body(request)
    ids = [int(i) for i in _list(data.get("ids")) if str(i).isdigit()]
    latest = latest_run(client)
    for task in client.tasks.filter(id__in=ids):
        _apply(task, data, latest)
    return JsonResponse({"tasks": [_task_json(t) for t in _tasks_qs(client)]})


@require_http_methods(["GET", "PATCH"])
def task_detail(request, task_id):
    task = get_object_or_404(Task.objects.select_related("work", "client", "opened_run", "closed_run"), pk=task_id)
    if request.method == "PATCH":
        _apply(task, _body(request), latest_run(task.client))
    return JsonResponse(_task_json(task, events=True))


# ---------------------------------------------------------------- works

def client_works(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    works = client.works.defer("sources", "alt_titles").prefetch_related(ROW_REGS, ROW_TASKS)
    return JsonResponse({"works": [_work_row(w) for w in works]})


def work_detail(request, work_id):
    work = get_object_or_404(Work.objects.select_related("client", "first_run", "last_run"), pk=work_id)
    tasks = work.tasks.select_related("work", "opened_run", "closed_run").defer(*TASK_WORK_HEAVY, *TASK_RUN_HEAVY).prefetch_related("events", "work__registrations")
    return JsonResponse({
        **_work_row(work), "client": _client_json(work.client), "alt_titles": work.alt_titles, "language": work.language,
        "category": work.category, "duration": work.duration, "master_row": work.master_row, "credits": work.credits,
        "sources": work.sources, "first_report": _iso(work.first_run.report_date) if work.first_run else None,
        "last_report": _iso(work.last_run.report_date) if work.last_run else None,
        "registration_detail": [{"society": r.society, "status": r.status, "label": r.get_status_label(), "codes": r.codes,
                                 "found_by": r.found_by, "issues": r.issues} for r in work.registrations.all()],
        "tasks": [_task_json(t, events=True) for t in tasks],
        "events": [{"kind": e.kind, "text": e.text, "at": e.at.isoformat()} for e in work.events.all()],
        "latest_run": work.client.runs.order_by(*NEWEST_FIRST).values_list("id", flat=True).first(),
    })


# ---------------------------------------------------------------- reports (runs)

@require_http_methods(["GET", "POST"])
def runs(request):
    if request.method == "POST":
        data = _body(request)
        client = team.visible_clients(request.user).filter(pk=data.get("client_id")).first() if data.get("client_id") else None
        if client is None and not is_admin(request.user):   # a report of no client is nobody's: only the admins see it
            return JsonResponse({"error": "Choose one of your clients"}, status=400)
        name = _text(data.get("name")) or (f"{client.name} – report" if client else "New report")
        run = Run.objects.create(name=name[:200], client=client, client_name=client.name if client else "",
                                 client_ipi=client.ipi if client else "",
                                 report_date=_date(data.get("report_date")) or date.today())
        return JsonResponse(_run_json(run), status=201)
    return JsonResponse({"runs": [_run_json(r) for r in (Run.objects.all() if is_admin(request.user) else Run.objects.filter(client__in=team.visible_clients(request.user))).select_related("client")]})


@require_http_methods(["GET", "PATCH", "DELETE"])
def run_detail(request, run_id):
    if request.method == "GET" and (state := ready.mark(run_id=run_id)):   # v2.7.0: kept ready, like the steps
        return _run_ready(run_id, state, request)
    run = get_object_or_404(Run, pk=run_id)
    if request.method == "DELETE":
        _delete_run(run)
        return JsonResponse({"deleted": run_id})
    if request.method == "PATCH":
        data = _body(request)
        if _text(data.get("name")):
            run.name = _text(data["name"])[:200]
        if "report_date" in data:
            run.report_date = _date(data["report_date"])
        if "confirmed_step" in data:
            step = _int_list([data["confirmed_step"]])
            if step is None:
                return JsonResponse({"error": "confirmed_step must be a number"}, status=400)
            run.confirmed_step = max(0, min(step[0], len(STEPS.get(run.society, []))))
        if "completed" in data:
            run.completed_at = timezone.now() if data["completed"] else None
        run.save()
    return JsonResponse(_payload(run))


def _run_ready(run_id, state, request=None):
    """The report's answer, kept ready for everyone on its client (ready.py). Without a request: only made."""
    build = lambda: JsonResponse(_payload(Run.objects.select_related("client").prefetch_related("files").get(pk=run_id)))
    slot = f"run-{run_id}"
    return ready.answer(request, slot, state.run, build) if request else ready.made(slot, state.run, build)


def _try_parse(path, kind):
    parser, error_type = PARSERS[kind]
    try:
        return parser(path), None
    except error_type as e:
        return None, {"error": str(e), "checks": getattr(e, "checks", [])}
    except Exception as e:  # unreadable / not a spreadsheet of this kind
        return None, {"error": f"Could not read the file: {e}"}


@require_http_methods(["POST"])
def upload(request, run_id, kind):
    """Upload one source file. kind = iprs / master / prs, or 'auto' to recognise it from its columns."""
    run = get_object_or_404(Run, pk=run_id)
    if kind not in PARSERS and kind != "auto":
        raise Http404("Unknown file type")
    if run.client and (busy := team.in_the_way(request, run.client, "Replace the report")):
        return busy
    uploaded = request.FILES.get("file")
    if not uploaded:
        return JsonResponse({"error": "No file was sent"}, status=400)
    # Validate before keeping the file: a file in the wrong format is rejected, never patched up.
    with tempfile.NamedTemporaryFile(suffix=Path(uploaded.name).suffix) as tmp:
        for chunk in uploaded.chunks():
            tmp.write(chunk)
        tmp.flush()
        if kind == "auto":
            parsed = None
            for candidate in (SourceFile.IPRS, SourceFile.MASTER, SourceFile.PRS):
                parsed, _ = _try_parse(tmp.name, candidate)
                if parsed is not None:
                    kind = candidate
                    break
            if parsed is None:
                return JsonResponse({"error": f"{uploaded.name} is not an IPRS work listing, an MRM master or a PRS works export"}, status=422)
        else:
            parsed, error = _try_parse(tmp.name, kind)
            if error:
                return JsonResponse(error, status=422)
    expected = run.society.lower()
    if kind == SourceFile.MASTER and run.client:
        return JsonResponse({"error": "This is our master. Upload it on the client page (it is shared by every society)."}, status=422)
    if run.client and kind != expected:
        return JsonResponse({"error": f"This is the {kind.upper()} file, but this is the {run.society} workspace. Upload it in the {kind.upper()} workspace."}, status=422)
    if kind == SourceFile.IPRS and run.client and run.client.ipi and parsed["client"]["ipi_name_no"] \
            and parsed["client"]["ipi_name_no"] != run.client.ipi:
        return JsonResponse({"error": f"This IPRS report is for {parsed['client']['name'].title()} (IPI {parsed['client']['ipi_name_no']}), "
                                      f"not {run.client.name} (IPI {run.client.ipi})."}, status=422)
    uploaded.seek(0)
    source = SourceFile(run=run, kind=kind, original_name=uploaded.name)
    try:
        source.file.save(uploaded.name, uploaded, save=False)   # store the file (Google Drive) before the database row
    except DriveError as e:
        return JsonResponse({"error": f"The file could not be saved: {e}"}, status=502)
    with transaction.atomic():
        if run.client:
            team.next_rev(run.client, "stage2_rev")
        source.save()
    if run.client and not run.client.ipi and kind == SourceFile.IPRS:
        Client.objects.filter(pk=run.client_id).update(ipi=parsed["client"]["ipi_name_no"])
    if kind == SourceFile.IPRS:
        info = parsed["client"]
        run.client_name, run.client_ipi = info["name"], info["ipi_name_no"]
        if run.client is None:
            run.client = (Client.objects.filter(ipi=info["ipi_name_no"]).first() if info["ipi_name_no"] else None) \
                or Client.objects.filter(name__iexact=info["name"]).first() \
                or Client.objects.create(name=info["name"].title(), ipi=info["ipi_name_no"])
        if run.name in ("New report", "New reporting run") and info["name"]:
            run.name = f"{info['name'].title()} – IPRS report"
    run.save()
    return JsonResponse({**_payload(run), "detected": kind})


@require_http_methods(["POST"])
def decide(request, run_id):
    """Reviewer links an IPRS work to a master row, rejects a suggestion, or clears the decision."""
    run = get_object_or_404(Run, pk=run_id)
    data = _body(request)
    if data.get("items"):
        # Many decisions in one go (one reprocessing instead of one per click):
        #   {internal_no, master_row, also_rows?}          link to that master song ("Confirm all"); also_rows are
        #                                                  further master rows that are the same song
        #   {internal_no, action: "new", rejected_rows}    none of the suggestions – the IPRS work is a new song
        if not isinstance(data["items"], list) or not all(isinstance(i, dict) and i.get("internal_no") not in (None, "") for i in data["items"]):
            return JsonResponse({"error": "items must be a list of {internal_no, …}"}, status=400)
        titles = {s["row"]: s["title"] for s in compute(run)["master"]["songs"]}
        if any(_int_list(i.get("rejected_rows")) is None or _int_list(i.get("also_rows")) is None
               or (i.get("action") != "new" and _int_list([i.get("master_row")]) is None) for i in data["items"]):
            return JsonResponse({"error": "master_row, rejected_rows and also_rows must be row numbers"}, status=400)
        items = {str(i["internal_no"]): i for i in data["items"]}
        with transaction.atomic():
            stopped, blocked = _run_guard(request, run, data, items)
            items = {k: v for k, v in items.items() if k not in stopped}
            existing = {d.internal_no: d for d in LinkDecision.objects.filter(run=run, internal_no__in=items)}
            for internal_no, item in items.items():
                decision = existing.get(internal_no) or LinkDecision(run=run, internal_no=internal_no)
                if item.get("action") == "new":
                    rows = [int(r) for r in item.get("rejected_rows") or []]
                    decision.master_row, decision.master_title, decision.also_rows = None, "", []
                    decision.rejected_rows = list(dict.fromkeys(decision.rejected_rows + rows))
                else:
                    row = int(item["master_row"])
                    also = [int(r) for r in item.get("also_rows") or [] if int(r) != row]
                    decision.master_row, decision.master_title, decision.also_rows = row, titles.get(row, ""), also
                    decision.rejected_rows = [r for r in decision.rejected_rows if r != row and r not in also]
                decision.updated_at = timezone.now()
                existing[internal_no] = decision
            LinkDecision.objects.bulk_create([d for d in existing.values() if d.pk is None])
            LinkDecision.objects.bulk_update([d for d in existing.values() if d.pk is not None],
                                             ["master_row", "master_title", "rejected_rows", "also_rows", "updated_at"])
        run.save()
        return JsonResponse(_payload(run, blocked))
    internal_no = str(data.get("internal_no") or "")
    action = data.get("action")
    if not internal_no or action not in ("link", "reject", "clear"):
        return JsonResponse({"error": "internal_no and action (link / reject / clear) are required"}, status=400)
    row = _int_list([data["master_row"]]) if data.get("master_row") is not None else [None]
    if row is None:
        return JsonResponse({"error": "master_row must be a row number"}, status=400)
    row = row[0]
    title = next((s["title"] for s in compute(run)["master"]["songs"] if s["row"] == row), "") if row and action == "link" else ""
    with transaction.atomic():
        _, blocked = _run_guard(request, run, data, [internal_no])
        if blocked:
            return JsonResponse({"error": f"Not saved: {team.sentence(blocked)}"}, status=409)
        if action == "clear":
            LinkDecision.objects.filter(run=run, internal_no=internal_no).delete()
        else:
            decision, _ = LinkDecision.objects.get_or_create(run=run, internal_no=internal_no)
            if action == "link":
                decision.master_row, decision.master_title, decision.also_rows = row, title, []
                decision.rejected_rows = [r for r in decision.rejected_rows if r != row]
            else:
                decision.master_row, decision.master_title, decision.also_rows = None, "", []
                if row is not None and row not in decision.rejected_rows:
                    decision.rejected_rows = decision.rejected_rows + [row]
            decision.save()
    run.save()
    return JsonResponse(_payload(run))


@require_http_methods(["POST"])
def master_edits(request, run_id):
    """Save which value to keep for fields where IPRS and our master differ (or our master is empty).
    Body: {"edits": [{"master_row", "field", "internal_no", "choice": "iprs" | "master" | null}]}; null clears it."""
    run = get_object_or_404(Run, pk=run_id)
    if not run.client:
        return JsonResponse({"error": "This report has no client"}, status=409)
    body = _body(request)
    edits = _list(body.get("edits"))
    for e in edits:
        if not isinstance(e, dict) or e.get("field") not in MasterEdit.FIELDS or e.get("choice") not in (MasterEdit.IPRS, MasterEdit.MASTER, None) \
                or not isinstance(e.get("master_row"), int) or _int_list([e["master_row"]]) is None:
            return JsonResponse({"error": "Each edit needs master_row, field and choice (iprs / master / null)"}, status=400)
    about = lambda e: str(e.get("internal_no") or f"M{e['master_row']}")
    with transaction.atomic():
        stopped, blocked = _run_guard(request, run, body, list(dict.fromkeys(map(about, edits))))
        for e in edits:
            if about(e) in stopped:
                continue
            key = {"client": run.client, "master_row": e["master_row"], "field": e["field"]}
            if e["choice"] is None:
                MasterEdit.objects.filter(**key).delete()
            else:
                MasterEdit.objects.update_or_create(**key, defaults={"choice": e["choice"], "internal_no": str(e.get("internal_no") or "")})
    return JsonResponse(_payload(run, blocked))


@require_http_methods(["POST"])
def song_flags(request, run_id):
    """Mark songs "Not our work" (or clear it). Body: {"keys": ["M12", "I2158…"], "on": true}."""
    run = get_object_or_404(Run, pk=run_id)
    if not run.client:
        return JsonResponse({"error": "This report has no client"}, status=409)
    data = _body(request)
    keys = [str(k) for k in _list(data.get("keys"))]
    if any(len(k) > SongFlag._meta.get_field("key").max_length for k in keys):
        return JsonResponse({"error": "keys must be songs of this report"}, status=400)
    titles = {r["key"]: r["title"] for r in (compute(run).get("final") or {}).get("rows", [])} if data.get("on") else {}
    # a song only IPRS has ("I2158…") is that work; the others are their LNV row
    about = {k: k[1:] if k[:1] == "I" and k[1:].isdigit() else k for k in keys}
    with transaction.atomic():
        stopped, blocked = _run_guard(request, run, data, list(dict.fromkeys(about.values())))
        keys = [k for k in keys if about[k] not in stopped]
        if data.get("on"):
            for key in keys:
                SongFlag.objects.update_or_create(client=run.client, key=key, flag=SongFlag.NOT_OUR_WORK,
                                                  defaults={"title": titles.get(key, "")[:300]})
        else:
            SongFlag.objects.filter(client=run.client, key__in=keys, flag=SongFlag.NOT_OUR_WORK).delete()
    return JsonResponse(_payload(run, blocked))


# ---------------------------------------------------------------- exports

EXPORT_NAMES = {
    "amend_lnv": "Amend_report_LNV", "registration_lnv": "Registration_report_LNV",
    "step1": "1_IPRS_validation_and_cleanup", "step2": "2_IPRS_one_line", "step3": "3_Mapping_with_master",
    "step5": "5_Tune_code_check", "all": "Full_workings", "final": "Updated_master_LNV",
}


def _xlsx(content, filename):
    response = HttpResponse(content, content_type=XLSX)
    # a client's name is part of it: nothing in it may end the name or start another header
    safe = re.sub(r'[^\w.()&+, -]+', "_", printable(str(filename)).replace("\r", " ").replace("\n", " ")).strip(". ")[:150] or "download"
    plain = safe.encode("ascii", "ignore").decode().strip("_. ") or "download"
    response["Content-Disposition"] = f'attachment; filename="{plain}.xlsx"' if plain == safe else \
        f"attachment; filename=\"{plain}.xlsx\"; filename*=UTF-8''{quote(safe)}.xlsx"
    return response


def download(request, run_id, name):
    run = get_object_or_404(Run, pk=run_id)
    if name not in EXPORT_NAMES:
        raise Http404("Unknown export")
    if run.society != "IPRS" and name in ("step1", "step2", "final"):
        return JsonResponse({"error": "That download belongs to the IPRS workspace"}, status=409)
    result = compute(run)
    needs = {"step1": "iprs", "step2": "iprs", "step3": "mapping", "step5": "tunecodes", "all": "iprs", "final": "final",
             "amend_lnv": "tunecodes", "registration_lnv": "tunecodes"}
    if run.society != "IPRS":
        needs["all"] = "tunecodes"
    if not result.get(needs[name]):
        return JsonResponse({"error": "Upload the files for this step first"}, status=409)
    if name in ("amend_lnv", "registration_lnv"):
        content = export.lnv_action_report(_inputs(run)["master"].file.path, result["iprs"], result["final"], result["tunecodes"],
                                           run.society, "Amend" if name == "amend_lnv" else "Registration")
        return _xlsx(content, f"{(run.client_name or 'client').title().replace(' ', '_')}_{run.society}_{run.report_date or ''}_{EXPORT_NAMES[name]}")
    if name == "final":
        content = export.final_report(_inputs(run)["master"].file.path, result["iprs"], result["final"], _master_edits(run.client),
                                      fill_plan(run, result))
    else:
        content = export.step_workbook(name, result)
    client = (run.client_name or "client").title().replace(" ", "_")
    return _xlsx(content, f"{client}_{run.report_date or ''}_{EXPORT_NAMES[name]}")


def verify(request, run_id):
    """Read back the files this report produces and check every step (IPRS reports)."""
    run = get_object_or_404(Run, pk=run_id)
    if run.society != "IPRS":
        return JsonResponse({"error": "Verification is available for IPRS reports"}, status=409)
    result = compute(run)
    if not result.get("final") or not result.get("tunecodes"):
        return JsonResponse({"error": "Upload the IPRS report and our master first"}, status=409)
    master = _inputs(run)["master"].file.path
    fill = fill_plan(run, result)
    edits = _master_edits(run.client)
    out = export.final_report(master, result["iprs"], result["final"], edits, fill)
    amend = export.lnv_action_report(master, result["iprs"], result["final"], result["tunecodes"], "IPRS", "Amend")
    reg = export.lnv_action_report(master, result["iprs"], result["final"], result["tunecodes"], "IPRS", "Registration")
    return JsonResponse(verify_run(master, out, result["iprs"], result["mapping"], result["final"], fill, result["tunecodes"],
                                   edits, result["iprs"]["client"], amend, reg))


def pair(request, run_id):
    """Every column of one IPRS work next to every column of a master row (?work=<internal no>&row=<master row>)."""
    run = get_object_or_404(Run, pk=run_id)
    result = compute(run)
    inputs = _inputs(run)
    work_no, row = request.GET.get("work", ""), request.GET.get("row", "")
    work = next((w for w in (result.get("iprs") or {}).get("works", []) if w["internal_no"] == work_no), None)
    master = result.get("master") or {}
    song = next((s for s in master.get("songs", []) if str(s["row"]) == row), None)
    if not work and not song:
        raise Http404("Unknown work and master row")
    return JsonResponse(build_pair(inputs["iprs"].file.path if inputs["iprs"] else None,
                                   inputs["master"].file.path if inputs["master"] else None,
                                   work, song, master.get("layout")))


def client_export(request, client_id, name):
    client = get_object_or_404(Client, pk=client_id)
    if name == "tasks":
        content = export.tasks_workbook(client, [_task_json(t, events=True) for t in _tasks_qs(client).prefetch_related("events")])
    elif name == "catalogue":
        content = export.catalogue_workbook(client, [_work_row(w) for w in client.works.defer("sources").prefetch_related("registrations", "tasks")])
    else:
        raise Http404("Unknown export")
    return _xlsx(content, f"{client.name.replace(' ', '_')}_{name}_{date.today()}")


def frontend(request, path=""):
    """Serve the built React app (frontend/dist) so one server runs everything."""
    dist = Path(settings.FRONTEND_DIST)
    try:
        target = (dist / path).resolve()
        if path and target.is_file() and dist.resolve() in target.parents:
            return FileResponse(open(target, "rb"))
    except (ValueError, OSError):   # an address no file can have (a null byte, a name too long)
        return HttpResponse("Not found", status=404)
    index = dist / "index.html"
    if not index.exists():
        return HttpResponse("Frontend not built yet. Run `npm run build` in frontend/ or use the Vite dev server.", status=503)
    response = FileResponse(open(index, "rb"), content_type="text/html")
    # v2.5.8: never kept by a browser or a proxy – after an update the next visit loads the new version's files
    response["Cache-Control"] = "no-cache"
    return response
