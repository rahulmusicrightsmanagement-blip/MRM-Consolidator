"""v3.1.3 – Stage 2 (LNV vs IPRS, the stage 2 and the final LNV) open to the admins only while it is being built."""
from django.contrib.auth import get_user_model
from django.test import override_settings

from .tests_v300 import ApiTests as Base


class Stage2AdminsOnlyTests(Base):
    """The client is set up with Stage 2 open (as the suite runs); each test then closes it."""

    def urls(self):
        return [self.url, f"/api/clients/{self.cid}/stage2/", f"/api/clients/{self.cid}/steps/lnv/", f"/api/clients/{self.cid}/steps/lnv/?stage=2"]

    @override_settings(STAGE2_ADMIN_ONLY=True)
    def test_a_member_is_kept_out(self):
        me = self.client.get("/api/auth/me/").json()["user"]
        self.assertEqual((me["stage2"], me["stage2_admins_only"]), (False, True))
        for url in self.urls():
            res = self.client.get(url)
            self.assertEqual(res.status_code, 403, url)
            self.assertIn("admins only", res.json()["error"])
        self.assertEqual(self.client.post(self.url, {"items": []}, content_type="application/json").status_code, 403)
        # stage 1 stays open: its LNV download answers as before (no LNV master here – not a 403)
        self.assertNotEqual(self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1").status_code, 403)

    @override_settings(STAGE2_ADMIN_ONLY=True)
    def test_an_admin_tests_it(self):
        admin = get_user_model().objects.create_user("boss@example.com", "boss@example.com", "x", first_name="Boss", is_staff=True)
        self.client.force_login(admin)
        me = self.client.get("/api/auth/me/").json()["user"]
        self.assertEqual((me["stage2"], me["stage2_admins_only"]), (True, True))
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/stage2/").status_code, 200)

    @override_settings(STAGE2_ADMIN_ONLY=False)
    def test_open_to_every_member(self):
        me = self.client.get("/api/auth/me/").json()["user"]
        self.assertEqual((me["stage2"], me["stage2_admins_only"]), (True, False))
        self.assertEqual(self.client.get(self.url).status_code, 200)
