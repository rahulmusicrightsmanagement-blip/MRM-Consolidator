"""v2.5.4 – "Completed today": step 2 says when each song name was marked completed, so the list can show today's."""
from datetime import timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .models import CleanDecision
from .tests_v17 import Base


class CompletedAtTests(Base):
    def test_when_each_song_was_completed(self):
        self.assertEqual(self.step().get("completed_at"), {})
        before = timezone.now()
        self.save({"key": "complete:pyaar ka geet", "choice": "yes"})
        at = self.step()["completed_at"]
        self.assertEqual(list(at), ["pyaar ka geet"])
        self.assertGreaterEqual(parse_datetime(at["pyaar ka geet"]), before - timedelta(seconds=1))
        # completed on an earlier day: its own time stays (saving another answer does not move it)
        CleanDecision.objects.filter(key="complete:pyaar ka geet").update(updated_at=timezone.now() - timedelta(days=2))
        self.save({"key": "complete:pyaar ka geet", "choice": "yes"})
        self.assertLess(parse_datetime(self.step()["completed_at"]["pyaar ka geet"]), before - timedelta(days=1))
        # taken back: no longer completed, no time
        self.save({"key": "complete:pyaar ka geet", "choice": None})
        self.assertEqual(self.step()["completed_at"], {})
