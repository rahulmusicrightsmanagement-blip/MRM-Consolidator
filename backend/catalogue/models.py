from django.conf import settings
from django.db import models


# Report order. Spelled out because SQLite and Postgres put reports without a date at opposite ends by default.
NEWEST_FIRST = (models.F("report_date").desc(nulls_last=True), models.F("created_at").desc())
OLDEST_FIRST = (models.F("report_date").asc(nulls_first=True), models.F("created_at").asc())


class Client(models.Model):
    """A rightsholder MRM manages, identified by their IPI name number."""
    name = models.CharField(max_length=200)
    ipi = models.CharField(max_length=20, blank=True, db_index=True)
    # who handles the client, as text: since v2.6.0 the names of the users assigned to it (ClientAssignment)
    owner = models.CharField(max_length=100, blank=True)
    due_date = models.DateField(null=True, blank=True)
    home_society = models.CharField(max_length=20, default="IPRS")
    created_at = models.DateTimeField(auto_now_add=True)
    # Muso vs LNV (step 2, the stage 1 LNV) marked completed: when and by whom. Then the client is in LNV vs IPRS.
    stage1_done_at = models.DateTimeField(null=True, blank=True)
    stage1_done_by = models.CharField(max_length=254, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    _held = None

    def hold_masters(self):
        """Read all its LNVs at once: the ones below are then taken from these, not asked for one by one. For an answer
        that only reads – an LNV uploaded after this is not seen by this object."""
        self._held = list(self.masters.order_by("-uploaded_at"))
        return self

    def _newest(self, stage):
        if self._held is not None:
            return next((m for m in self._held if m.stage == stage), None)
        return self.masters.filter(stage=stage).order_by("-uploaded_at").first()

    def active_master(self):
        """The LNV as uploaded – the stage 1 LNV step 2 checks against the Muso export."""
        return self._newest(MasterFile.STAGE1)

    def stage2_master(self):
        """The stage 2 LNV: step 2's result (made when step 2 is completed) or the corrected one uploaded in its place."""
        return self._newest(MasterFile.STAGE2)

    def compare_master(self):
        """The LNV the societies are checked against: the stage 2 LNV, else (a client from before stages) the uploaded one."""
        return self.stage2_master() or self.active_master()


class ClientAssignment(models.Model):
    """v2.6.0: a user who works on the client. Only they – and the admins – see it; at most team.MAX_ASSIGNEES of them."""
    client = models.ForeignKey(Client, related_name="assignments", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="client_assignments", on_delete=models.CASCADE)
    assigned_by = models.CharField(max_length=254, blank=True)
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("client", "user")]
        ordering = ["id"]


class SongLock(models.Model):
    """v2.6.0: the song a user has open now – nobody else can check it meanwhile. The page says so again every few
    seconds; a lock not renewed for team.LIVE_SECONDS (window closed, computer asleep) is nobody's any more."""
    client = models.ForeignKey(Client, related_name="song_locks", on_delete=models.CASCADE)
    song = models.CharField(max_length=200)                     # the song's key, as the Undo section lists it · "r<run>:<work>" in step 3
    title = models.CharField(max_length=200, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="+", on_delete=models.CASCADE)
    page = models.CharField(max_length=40, blank=True)          # the browser tab that holds it
    since = models.DateTimeField()
    seen_at = models.DateTimeField()

    class Meta:
        unique_together = [("client", "song")]
        ordering = ["since", "id"]


class SongTouch(models.Model):
    """v2.6.0: the last save on a song: its number in the client's order of saves, and the page that made it. A page
    that loaded the song before another one's save cannot write over it (team.screen)."""
    client = models.ForeignKey(Client, related_name="song_touches", on_delete=models.CASCADE)
    song = models.CharField(max_length=200)
    rev = models.BigIntegerField()
    page = models.CharField(max_length=40, blank=True)
    by = models.CharField(max_length=254, blank=True)

    class Meta:
        unique_together = [("client", "song")]


class ReviewState(models.Model):
    """v2.6.0: the client's saves, numbered one after another. files_rev: the save count when the LNV or Muso sheet was
    last replaced (step 2's rows are other ones since); stage2_rev: the same for the stage 2 LNV and the IPRS report."""
    client = models.OneToOneField(Client, primary_key=True, related_name="review_state", on_delete=models.CASCADE)
    rev = models.BigIntegerField(default=0)
    files_rev = models.BigIntegerField(default=0)
    stage2_rev = models.BigIntegerField(default=0)


def master_path(instance, filename):
    return f"clients/{instance.client_id}/{'lnv2' if instance.stage == MasterFile.STAGE2 else 'master'}/{filename}"


class MasterFile(models.Model):
    """One LNV of a client. Stage 1: the LNV as uploaded, checked against the Muso export in step 2. Stage 2: the LNV
    after step 2 (made from its answers, or the corrected file uploaded in its place) – the one IPRS is checked against.
    Older versions are kept."""
    STAGE1, STAGE2 = 1, 2
    UPLOAD, FROM_STAGE1 = "upload", "stage1"

    client = models.ForeignKey(Client, related_name="masters", on_delete=models.CASCADE)
    file = models.FileField(upload_to=master_path, max_length=300)
    original_name = models.CharField(max_length=255)
    stats = models.JSONField(default=dict, blank=True)
    stage = models.PositiveSmallIntegerField(default=STAGE1)
    origin = models.CharField(max_length=20, default=UPLOAD)   # upload · stage1 (made from step 2's answers)
    uploaded_by = models.CharField(max_length=254, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)


SOCIETIES = [
    {"code": "IPRS", "name": "IPRS", "country": "India", "kind": "Home society", "file": "IPRS work listing (.xlsx)", "available": True},
    {"code": "PRS", "name": "PRS for Music", "country": "UK", "kind": "Foreign society", "file": "PRS 'my works' export (.csv / .xlsx)", "available": True},
    {"code": "ASCAP", "name": "ASCAP", "country": "USA", "kind": "Foreign society", "file": "", "available": False},
    {"code": "BMI", "name": "BMI", "country": "USA", "kind": "Foreign society", "file": "", "available": False},
    {"code": "SOCAN", "name": "SOCAN", "country": "Canada", "kind": "Foreign society", "file": "", "available": False},
    {"code": "GEMA", "name": "GEMA", "country": "Germany", "kind": "Foreign society", "file": "", "available": False},
    {"code": "IMRO", "name": "IMRO", "country": "Ireland", "kind": "Foreign society", "file": "", "available": False},
    {"code": "MLC", "name": "The MLC", "country": "USA (mechanical)", "kind": "Foreign society", "file": "", "available": False},
]
SOCIETY_CODES = {s["code"] for s in SOCIETIES if s["available"]}


class ClientSociety(models.Model):
    """A society this client is reconciled with. Each one has its own workspace and reports."""
    client = models.ForeignKey(Client, related_name="societies", on_delete=models.CASCADE)
    society = models.CharField(max_length=20)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("client", "society")]
        ordering = ["added_at", "id"]


class Run(models.Model):
    """One reporting run for one client: an IPRS report, the master and society exports."""
    name = models.CharField(max_length=200)
    client = models.ForeignKey(Client, related_name="runs", null=True, blank=True, on_delete=models.SET_NULL)
    client_name = models.CharField(max_length=200, blank=True)
    client_ipi = models.CharField(max_length=20, blank=True)
    society = models.CharField(max_length=20, default="IPRS")  # the one society this report checks
    report_date = models.DateField(null=True, blank=True)  # date of the society report this run reconciles
    confirmed_step = models.IntegerField(default=0)         # steps the user has confirmed in the society workspace
    completed_at = models.DateTimeField(null=True, blank=True)
    # Headline numbers saved after each computation so lists and the dashboard load instantly.
    summary = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return self.name

    def active_file(self, kind):
        return self.files.filter(kind=kind).order_by("-uploaded_at").first()

    def active_files(self):
        """{kind: newest file or None} for every kind, in one query (none if the files were prefetched)."""
        newest = {}
        for f in sorted(self.files.all(), key=lambda f: f.uploaded_at, reverse=True):
            newest.setdefault(f.kind, f)
        return {kind: newest.get(kind) for kind, _ in SourceFile.KINDS}


def upload_path(instance, filename):
    return f"runs/{instance.run_id}/{instance.kind}/{filename}"


class SourceFile(models.Model):
    IPRS, MASTER, PRS = "iprs", "master", "prs"
    KINDS = [(IPRS, "IPRS report"), (MASTER, "MRM master (LNV)"), (PRS, "PRS works export")]

    run = models.ForeignKey(Run, related_name="files", on_delete=models.CASCADE)
    kind = models.CharField(max_length=20, choices=KINDS)
    file = models.FileField(upload_to=upload_path)
    original_name = models.CharField(max_length=255)
    uploaded_at = models.DateTimeField(auto_now_add=True)


class LinkDecision(models.Model):
    """A reviewer's decision on how one IPRS work maps to the master. Kept per client so it carries to later reports."""
    run = models.ForeignKey(Run, related_name="decisions", on_delete=models.CASCADE)
    internal_no = models.CharField(max_length=40)
    master_row = models.IntegerField(null=True, blank=True)
    master_title = models.CharField(max_length=300, blank=True)
    rejected_rows = models.JSONField(default=list, blank=True)
    # Other master rows that are the same song (e.g. a pathos or reprise version sharing the IPRS tunecode).
    also_rows = models.JSONField(default=list, blank=True)
    note = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("run", "internal_no")]


class Work(models.Model):
    """The golden record for one musical work of one client. Survives across reports."""
    client = models.ForeignKey(Client, related_name="works", on_delete=models.CASCADE)
    mrm_id = models.CharField(max_length=20)                 # W-0001 … stable per client
    title = models.CharField(max_length=300)
    alt_titles = models.JSONField(default=list, blank=True)
    identifiers = models.JSONField(default=dict, blank=True)  # {"IPRS": [...], "PRS": [...], "ISWC": [...], "ISRC": [...]}
    language = models.CharField(max_length=60, blank=True)
    category = models.CharField(max_length=120, blank=True)
    duration = models.CharField(max_length=20, blank=True)
    origin = models.CharField(max_length=10, default="master")  # master / iprs (added from the IPRS report)
    master_row = models.IntegerField(null=True, blank=True)
    credits = models.JSONField(default=list, blank=True)      # golden credits [{name, role, ipi, share, sources}]
    sources = models.JSONField(default=dict, blank=True)      # latest per-source snapshot (iprs works, master row, prs works, match)
    first_run = models.ForeignKey(Run, related_name="+", null=True, on_delete=models.SET_NULL)
    last_run = models.ForeignKey(Run, related_name="+", null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("client", "mrm_id")]
        ordering = ["title"]


class Registration(models.Model):
    """Where one work stands at one society, as of the latest report."""
    REGISTERED, NOT_REGISTERED, NEEDS_AMEND, DUPLICATE = "registered", "not_registered", "needs_amend", "duplicate"
    LABELS = {REGISTERED: "Registered", NOT_REGISTERED: "Not registered", NEEDS_AMEND: "Needs amendment", DUPLICATE: "Duplicate registrations"}

    @classmethod
    def label(cls, status):
        return cls.LABELS.get(status, status)

    def get_status_label(self):
        return self.label(self.status)

    work = models.ForeignKey(Work, related_name="registrations", on_delete=models.CASCADE)
    society = models.CharField(max_length=20)
    status = models.CharField(max_length=20)
    codes = models.JSONField(default=list, blank=True)
    found_by = models.CharField(max_length=60, blank=True)
    issues = models.JSONField(default=list, blank=True)
    last_run = models.ForeignKey(Run, related_name="+", null=True, on_delete=models.SET_NULL)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("work", "society")]


class Task(models.Model):
    """One follow-up for one work at one society (or in our master), tracked until it is fixed."""
    REGISTER, ADD_CREDIT, CORRECT, MERGE, FIX_MASTER = "register", "add_client_credit", "correct_credits", "merge_duplicates", "fix_master"
    TYPES = [(REGISTER, "Register"), (ADD_CREDIT, "Add client credit"), (CORRECT, "Correct writers / shares"),
             (MERGE, "Merge duplicate registrations"), (FIX_MASTER, "Fix our master")]
    OPEN, IN_PROGRESS, SUBMITTED, VERIFIED, DONE, DISMISSED = "open", "in_progress", "submitted", "verified", "done", "dismissed"
    STATES = [(OPEN, "Open"), (IN_PROGRESS, "In progress"), (SUBMITTED, "Submitted"), (VERIFIED, "Verified in report"),
              (DONE, "Done"), (DISMISSED, "Dismissed")]
    CLOSED = {VERIFIED, DONE, DISMISSED}

    client = models.ForeignKey(Client, related_name="tasks", on_delete=models.CASCADE)
    work = models.ForeignKey(Work, related_name="tasks", on_delete=models.CASCADE)
    society = models.CharField(max_length=20)   # IPRS / PRS / MASTER
    type = models.CharField(max_length=30, choices=TYPES)
    state = models.CharField(max_length=20, choices=STATES, default=OPEN)
    detail = models.JSONField(default=list, blank=True)   # the reasons from the latest report
    owner = models.CharField(max_length=100, blank=True)
    due_date = models.DateField(null=True, blank=True)
    note = models.TextField(blank=True)
    opened_run = models.ForeignKey(Run, related_name="+", null=True, on_delete=models.SET_NULL)
    closed_run = models.ForeignKey(Run, related_name="+", null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("work", "society", "type")]


class TaskEvent(models.Model):
    task = models.ForeignKey(Task, related_name="events", on_delete=models.CASCADE)
    kind = models.CharField(max_length=30)   # created / state / note / owner / due / auto_verified / reopened / updated
    text = models.TextField()
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["at", "id"]


class WorkEvent(models.Model):
    """What happened to a work over time: first seen, status changes per society, identifiers added."""
    work = models.ForeignKey(Work, related_name="events", on_delete=models.CASCADE)
    run = models.ForeignKey(Run, related_name="+", null=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=30)
    text = models.TextField()
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["at", "id"]


class MasterEdit(models.Model):
    """The reviewer's choice for one field of one master song where IPRS and our master disagree (or the master is
    empty): "iprs" writes the IPRS value into the master, "master" keeps ours. Kept per client so it carries to
    later reports; applied when the updated master (LNV) is downloaded."""
    IPRS, MASTER = "iprs", "master"
    FIELDS = ["Title", "Alternate title", "Duration", "ISWC", "ISRC", "Language", "Film / album", "Singers",
              "Authors", "Composers", "Publishers"]

    client = models.ForeignKey(Client, related_name="master_edits", on_delete=models.CASCADE)
    master_row = models.IntegerField()
    field = models.CharField(max_length=20)
    internal_no = models.CharField(max_length=40)  # the IPRS work the value comes from
    choice = models.CharField(max_length=10)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("client", "master_row", "field")]


class SongFlag(models.Model):
    """A reviewer's mark on one song of a client's master, e.g. "Not our work". key = M<master row> or I<IPRS no>."""
    NOT_OUR_WORK = "not_our_work"

    client = models.ForeignKey(Client, related_name="song_flags", on_delete=models.CASCADE)
    key = models.CharField(max_length=40)
    flag = models.CharField(max_length=30, default=NOT_OUR_WORK)
    title = models.CharField(max_length=300, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("client", "key", "flag")]


def dsp_path(instance, filename):
    return f"clients/{instance.client_id}/dsp/{filename}"


class DspFile(models.Model):
    """One DSP sheet (Muso, Apple Music or Spotify, from MRM-Extractor) checked against the client's LNV in Data clean.
    One sheet at a time: the newest is used, older ones are kept."""
    client = models.ForeignKey(Client, related_name="dsp_files", on_delete=models.CASCADE)
    file = models.FileField(upload_to=dsp_path, max_length=300)
    original_name = models.CharField(max_length=255)
    source = models.CharField(max_length=20)          # Muso / Apple Music / Spotify / DSP
    sheet = models.CharField(max_length=100, blank=True)
    stats = models.JSONField(default=dict, blank=True)
    summary = models.JSONField(default=dict, blank=True)  # headline numbers of the latest match, for the client page
    uploaded_at = models.DateTimeField(auto_now_add=True)


class NameAlias(models.Model):
    """A reviewer's answer to "is this one person?" for two writer spellings (key = name:<key a>|<key b>). Shared by
    every client: once "Loy Mendonsa" is "Aloysuis Peter Mendonsa", it is for all catalogues."""
    key = models.CharField(max_length=300, unique=True)
    choice = models.CharField(max_length=20)   # same · different
    data = models.JSONField(default=dict, blank=True)
    decided_by = models.CharField(max_length=254, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class CleanDecision(models.Model):
    """A reviewer's decision on one Data clean review item (key = dup:… / isrc:… / name:… / junk:… / missing:… /
    fill:… / link:…). Kept per client; "same person" and link decisions also teach the next match."""
    client = models.ForeignKey(Client, related_name="clean_decisions", on_delete=models.CASCADE)
    key = models.CharField(max_length=300)
    choice = models.CharField(max_length=20)
    data = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("client", "key")]


class IprsAnswer(models.Model):
    """v3.0.0: a reviewer's answer in LNV vs IPRS (step 3), per client – where an IPRS work goes ("w:<work>"), the title /
    album it adds ("t:<work>"), its ISRC added or not ("i:<work>"), a CAE taken from IPRS ("c:<work>:<ipi>"), a song
    saved ("done:<song>"). Cleared when the stage 2 LNV is replaced (its rows are other ones). engine/iprs_review.py"""
    client = models.ForeignKey(Client, related_name="iprs_answers", on_delete=models.CASCADE)
    key = models.CharField(max_length=200)
    data = models.JSONField(default=dict, blank=True)
    by = models.CharField(max_length=254, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("client", "key")]


class IprsChange(models.Model):
    """v3.0.1: one change a reviewer made in LNV vs IPRS (step 3), as its Undo section lists it – like CleanChange: the
    songs it concerns, what it did in plain words, each answer it touched before and after. closed: made on a stage 2
    LNV or IPRS report replaced since – it can no longer be undone."""
    client = models.ForeignKey(Client, related_name="iprs_changes", on_delete=models.CASCADE)
    songs = models.JSONField(default=list)
    lines = models.JSONField(default=list)
    keys = models.JSONField(default=list)
    items = models.JSONField(default=list)     # [{"key", "before": data | null, "after": data | null}]
    by = models.CharField(max_length=254, blank=True)
    at = models.DateTimeField(auto_now_add=True)
    undone_at = models.DateTimeField(null=True, blank=True)
    undone_by = models.CharField(max_length=254, blank=True)
    closed = models.BooleanField(default=False)

    class Meta:
        ordering = ["-id"]


class IpiUpload(models.Model):
    """One upload of the IPI / CAE member list (or the list cleared): what it changed. The newest id is the list's
    version – the matches and names that used the list are worked out again when it changes."""
    original_name = models.CharField(max_length=255, blank=True)
    kind = models.CharField(max_length=10, default="upload")   # upload · replace (names not in the file removed) · clear
    stats = models.JSONField(default=dict, blank=True)          # {"names", "members", "added", "updated", "unchanged", "removed", "kept"}
    uploaded_by = models.CharField(max_length=254, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)


class IpiName(models.Model):
    """One name of the IPI / CAE member list: a member's real name (PA), a pseudonym (PP) or a group name (PG), with its
    IPI name number. key = <member>|<IPI name number> (or the name type and name when the list has no number)."""
    key = models.CharField(max_length=120, unique=True)
    member = models.CharField(max_length=40, db_index=True)    # the base number (I-…), else the list's own SR_NO
    member_name = models.CharField(max_length=300)              # the member's PA name, as the screens show it
    name = models.CharField(max_length=300)
    type = models.CharField(max_length=4)                       # PA · PP · PG …
    ipi = models.CharField(max_length=11, blank=True, db_index=True)
    role = models.CharField(max_length=4, blank=True)           # C · A · CA · E …
    internal_no = models.CharField(max_length=40, blank=True)
    sr = models.CharField(max_length=20, blank=True)
    added_in = models.ForeignKey(IpiUpload, related_name="+", null=True, on_delete=models.SET_NULL)
    changed_in = models.ForeignKey(IpiUpload, related_name="+", null=True, on_delete=models.SET_NULL)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["member_name", "member", "type", "name"]


class CleanChange(models.Model):
    """One change a reviewer made to a song in Muso vs LNV, as the Undo section lists it: the songs it concerns, what it
    did in plain words, and each decision it touched before and after. Undoing puts the "before" back; a later change
    on the same decisions is undone with it. closed: made on a sheet replaced since – it can no longer be undone."""
    client = models.ForeignKey(Client, related_name="clean_changes", on_delete=models.CASCADE)
    songs = models.JSONField(default=list)     # [{"key", "title"}] – a song moved from A to B is listed under both
    lines = models.JSONField(default=list)     # what changed, one short line each
    keys = models.JSONField(default=list)      # the decisions it touched
    items = models.JSONField(default=list)     # [{"key", "before": {"choice", "data"} | null, "after": … | null}]
    by = models.CharField(max_length=254, blank=True)
    at = models.DateTimeField(auto_now_add=True)
    undone_at = models.DateTimeField(null=True, blank=True)
    undone_by = models.CharField(max_length=254, blank=True)
    closed = models.BooleanField(default=False)

    class Meta:
        ordering = ["-id"]


class Remark(models.Model):
    """One entry of the Remark dropdown (Settings), shared by every user and client: why a song that is not in the LNV
    is mapped to an exact or possible match. A song keeps its remark's id, so a name edited here is the name everywhere
    – also in the Remark column of the next LNV download. Removed ones are not offered any more; songs keep them."""
    name = models.CharField(max_length=120)
    help = models.CharField(max_length=400, blank=True)   # what it means, shown under the name
    position = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)
    updated_by = models.CharField(max_length=254, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "id"]


class SongListValue(models.Model):
    """v2.5.6: a value a reviewer added to one of step 2's lists – Language, Type of Work, Work type – beside the app's
    own; shared by every user and client, each name once per list (case aside)."""
    field = models.CharField(max_length=30)
    name = models.CharField(max_length=60)
    position = models.PositiveIntegerField(default=0)
    created_by = models.CharField(max_length=254, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["field", "position", "id"]


class VersionKind(models.Model):
    """v2.2.1: a kind of version added by a reviewer (beside the app's own: Lofi, Remix …) – shared by every user and
    client, each name once (case aside). A match in Other version keeps the name in its class decision ("type")."""
    name = models.CharField(max_length=60)
    position = models.PositiveIntegerField(default=0)
    created_by = models.CharField(max_length=254, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "id"]
