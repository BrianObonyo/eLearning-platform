"""
Sanity checks for the risk app's service layer.

Full model-accuracy testing belongs in risk_engine/tests/ (it already has
its own pytest suite against the standalone package). These tests only
check that the Django-side wiring — snapshot fetching, the "not enough
history" guard, and cohort aggregation — behaves correctly, using mocked
engine output so they don't need a trained model or real DB fixtures to
run in CI.
"""
from unittest.mock import patch
from datetime import date, timedelta

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.courses.models import Course
from apps.dashboards.models import PerformanceSnapshot
from apps.enrollment.models import Enrollment
from . import services


class ScoreStudentTests(TestCase):
    @patch("apps.risk.services._snapshots_for")
    def test_returns_none_when_not_enough_history(self, mock_snapshots):
        mock_snapshots.return_value = [{"week_start": "2026-01-01"}]  # 1 week, below MIN_HISTORY_WEEKS
        result = services.score_student(student_id=1, course_id=1)
        self.assertIsNone(result)

    @patch("apps.risk.services.get_engine")
    @patch("apps.risk.services._snapshots_for")
    def test_scores_when_enough_history(self, mock_snapshots, mock_get_engine):
        mock_snapshots.return_value = [{"week_start": f"2026-01-0{i}"} for i in range(1, 5)]
        mock_get_engine.return_value.score_student.return_value = {
            "student_id": 1, "course_id": 1, "student_health_score": 80,
            "risk_level": "low", "risk_probability": 0.1,
            "top_factors": ["Recent average score is strong"],
            "recommended_action": "On track — no action needed.",
        }
        result = services.score_student(student_id=1, course_id=1)
        self.assertEqual(result["risk_level"], "low")


class ScoreCourseCohortTests(TestCase):
    def setUp(self):
        self.instructor = User.objects.create_user(
            username="risk-instructor",
            email="risk-instructor@example.com",
            password="test-pass",
            role="instructor",
        )
        self.student = User.objects.create_user(
            username="risk-student",
            email="risk-student@example.com",
            password="test-pass",
            role="student",
        )
        self.course = Course.objects.create(title="Risk course", instructor=self.instructor)
        Enrollment.objects.create(student=self.student, course=self.course)

    @patch("apps.risk.services.get_engine")
    def test_cohort_fetches_only_the_latest_twelve_snapshots_in_one_batch(self, mock_get_engine):
        start = date(2026, 1, 5)
        PerformanceSnapshot.objects.bulk_create([
            PerformanceSnapshot(
                student=self.student,
                course=self.course,
                week_start=start + timedelta(days=7 * week),
            )
            for week in range(13)
        ])
        mock_get_engine.return_value.score_many.return_value = {
            "scored": [],
            "skipped_insufficient_history": ["1"],
        }

        services.score_course_cohort(self.course.id)

        snapshots_by_student = mock_get_engine.return_value.score_many.call_args.args[0]
        snapshots = snapshots_by_student[str(self.student.id)]
        self.assertEqual(len(snapshots), 12)
        self.assertEqual(snapshots[0]["week_start"], start + timedelta(days=7))
        self.assertEqual(snapshots[-1]["week_start"], start + timedelta(days=84))

    @patch("apps.risk.services.get_engine")
    def test_empty_course_does_not_load_model(self, mock_get_engine):
        Enrollment.objects.all().delete()

        result = services.score_course_cohort(self.course.id)

        self.assertEqual(result, {"scored": [], "skipped_insufficient_history": []})
        mock_get_engine.assert_not_called()

    @patch("apps.risk.services.get_engine")
    def test_deactivated_course_enrollment_is_not_scored(self, mock_get_engine):
        Enrollment.objects.filter(student=self.student, course=self.course).update(is_active=False)

        result = services.score_course_cohort(self.course.id)

        self.assertEqual(result, {"scored": [], "skipped_insufficient_history": []})
        mock_get_engine.assert_not_called()


class AdminRiskAvailabilityTests(TestCase):
    @patch("apps.risk.views.services.score_course_cohort", side_effect=services.RiskModelUnavailable)
    def test_admin_gets_service_unavailable_response_when_model_cannot_load(self, _mock_score):
        admin = User.objects.create_user(
            username="risk-admin",
            email="risk-admin@example.com",
            password="test-pass",
            role="admin",
        )
        instructor = User.objects.create_user(
            username="risk-course-instructor",
            email="risk-course-instructor@example.com",
            password="test-pass",
            role="instructor",
        )
        Course.objects.create(title="Risk course", instructor=instructor)
        client = APIClient()
        client.force_authenticate(user=admin)

        response = client.get("/api/risk/cohort/")

        self.assertEqual(response.status_code, 503)
        self.assertIn("temporarily unavailable", response.data["detail"])
