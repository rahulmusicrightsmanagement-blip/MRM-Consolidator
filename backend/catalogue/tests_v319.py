"""v3.1.9 – malformed requests answer 400 (or are ignored), never a server error (found by the integration fuzz run)."""
import json

from django.contrib.auth import get_user_model

from .tests_v300 import ApiTests as Base


class MalformedRequestTests(Base):
    def send(self, method, url, body):
        res = getattr(self.client, method)(url, json.dumps(body), content_type="application/json")
        self.assertLess(res.status_code, 500, f"{method} {url} {body}: {res.content[:200]}")
        return res

    def test_never_a_server_error(self):
        boss = get_user_model().objects.create_user("boss@example.com", "boss@example.com", "x", is_staff=True)
        other = get_user_model().objects.create_user("m@example.com", "m@example.com", "x")
        self.client.force_login(boss)
        cid = self.cid
        run = self.client.get(f"/api/clients/{cid}/").json()
        run = next(iter((run.get("runs") or [{}])), {}).get("id") or 1
        cases = [
            ("patch", f"/api/users/{other.id}/", {"name": 5}),
            ("patch", f"/api/users/{other.id}/", {"password": 5}),
            ("post", "/api/users/", {"email": 3, "name": [1], "password": 4}),
            ("post", "/api/auth/password/", {"current": 5, "new": ["x"]}),
            ("post", f"/api/runs/{run}/decisions/", {"items": 3}),
            ("post", f"/api/runs/{run}/decisions/", {"items": [{"internal_no": "1", "master_row": "x"}]}),
            ("post", f"/api/runs/{run}/decisions/", {"items": [{"internal_no": "1", "action": "new", "rejected_rows": ["a"]}]}),
            ("post", f"/api/clients/{cid}/iprs-review/", {"items": 3}),
            ("post", f"/api/clients/{cid}/iprs-review/", {"undo": 5}),
            ("post", f"/api/clients/{cid}/changes/", {"undo": 5}),
            ("post", f"/api/clients/{cid}/societies/", {"societies": 5}),
            ("post", f"/api/clients/{cid}/societies/", {"societies": [5]}),
            ("post", f"/api/clients/{cid}/societies/IPRS/", {"report_date": 5}),
            ("post", f"/api/clients/{cid}/societies/IPRS/", {"report_date": "2026-13-45"}),
            ("post", f"/api/clients/{cid}/tasks/bulk/", {"ids": 5}),
            ("post", f"/api/clients/{cid}/tasks/bulk/", {"ids": ["x"]}),
            ("post", "/api/runs/", {"report_date": 5}),
            ("patch", f"/api/runs/{run}/", {"report_date": 5, "name": 7}),
            ("patch", f"/api/clients/{cid}/", {"name": 5, "owner": [1], "due_date": 3}),
            ("post", "/api/clients/", {"name": None, "ipi": {}, "owner": 5}),
            ("post", f"/api/clients/{cid}/lists/", {"sheets": 5}),
            ("post", f"/api/runs/{run}/master-edits/", {"edits": 5}),
            ("post", f"/api/runs/{run}/master-edits/", {"edits": [5]}),
        ]
        for method, url, body in cases:
            self.send(method, url, body)

    def test_bad_values_are_refused_plainly(self):
        res = self.send("post", f"/api/clients/{self.cid}/societies/", {"societies": [5]})
        self.assertEqual(res.status_code, 400)
        self.assertIn("5", res.json()["error"])
        boss = get_user_model().objects.create_user("boss@example.com", "boss@example.com", "x", is_staff=True)
        other = get_user_model().objects.create_user("m@example.com", "m@example.com", "x", first_name="Mona")
        self.client.force_login(boss)
        self.assertEqual(self.send("patch", f"/api/users/{other.id}/", {"name": 5}).status_code, 400)
        other.refresh_from_db()
        self.assertEqual(other.first_name, "Mona")   # a number is no name: refused, the name kept
