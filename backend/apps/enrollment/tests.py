from django.test import TestCase
from rest_framework.test import APITestCase

from apps.accounts.testing import World, client_for
from .models import Enrollment


class EnrollmentStatusTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.world = World()

    def test_instructor_can_deactivate_and_restore_access_in_their_course(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_1,
            course=self.world.course_a,
        )
        client = client_for(self.world.instructor_a)
        endpoint = f"/api/enrollments/{enrollment.id}/status/"

        deactivated = client.post(endpoint, {"is_active": False}, format="json")

        self.assertEqual(deactivated.status_code, 200, deactivated.data)
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_active)
        self.assertTrue(Enrollment.objects.filter(pk=enrollment.pk).exists())
        self.assertNotIn(
            enrollment.id,
            {row["id"] for row in client_for(self.world.student_1).get("/api/enrollments/").data},
        )
        self.assertEqual(
            client_for(self.world.student_1)
            .get(f"/api/progress/course/{self.world.course_a.id}/")
            .status_code,
            404,
        )

        restored = client.post(endpoint, {"is_active": True}, format="json")

        self.assertEqual(restored.status_code, 200, restored.data)
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_active)

    def test_student_can_request_inactive_enrollments_to_see_why_access_is_paused(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_1,
            course=self.world.course_a,
        )
        enrollment.is_active = False
        enrollment.save(update_fields=["is_active"])
        client = client_for(self.world.student_1)

        default_response = client.get("/api/enrollments/")
        inclusive_response = client.get("/api/enrollments/?include_inactive=true")

        self.assertNotIn(enrollment.id, {row["id"] for row in default_response.data})
        inactive = next(row for row in inclusive_response.data if row["id"] == enrollment.id)
        self.assertFalse(inactive["is_active"])

    def test_instructor_cannot_deactivate_enrollment_in_another_instructors_course(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_2,
            course=self.world.course_b,
        )

        response = client_for(self.world.instructor_a).post(
            f"/api/enrollments/{enrollment.id}/status/",
            {"is_active": False},
            format="json",
        )

        self.assertEqual(response.status_code, 404)
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_active)

    def test_deactivation_only_affects_the_selected_course(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_2,
            course=self.world.course_a,
        )

        response = client_for(self.world.instructor_a).post(
            f"/api/enrollments/{enrollment.id}/status/",
            {"is_active": False},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            client_for(self.world.student_2)
            .get(f"/api/progress/course/{self.world.course_b.id}/")
            .status_code,
            200,
        )
        self.assertEqual(
            client_for(self.world.student_2)
            .get(f"/api/progress/course/{self.world.course_a.id}/")
            .status_code,
            404,
        )

    def test_student_cannot_deactivate_their_own_course_access(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_1,
            course=self.world.course_a,
        )

        response = client_for(self.world.student_1).post(
            f"/api/enrollments/{enrollment.id}/status/",
            {"is_active": False},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_active)

    def test_admin_can_deactivate_access_without_deleting_enrollment(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_1,
            course=self.world.course_a,
        )

        response = client_for(self.world.admin).post(
            f"/api/enrollments/{enrollment.id}/status/",
            {"is_active": False},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_active)
        self.assertTrue(Enrollment.objects.filter(pk=enrollment.pk).exists())

    def test_status_endpoint_rejects_missing_or_non_boolean_status(self):
        enrollment = Enrollment.objects.get(
            student=self.world.student_1,
            course=self.world.course_a,
        )
        client = client_for(self.world.instructor_a)
        endpoint = f"/api/enrollments/{enrollment.id}/status/"

        missing_status = client.post(endpoint, {}, format="json")
        non_boolean_status = client.post(endpoint, {"is_active": "invalid"}, format="json")

        self.assertEqual(missing_status.status_code, 400)
        self.assertEqual(non_boolean_status.status_code, 400)
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_active)
