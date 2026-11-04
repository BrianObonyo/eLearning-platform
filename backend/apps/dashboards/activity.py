from django.db.models import F, Max

from apps.progress.models import ActivityCompletion, VideoProgress
from apps.quizzes.models import QuestionnaireResponse, QuizAttempt
from apps.submissions.models import Submission


def latest_activity_by_student_course(course_ids, student_ids=None):
    course_ids = list(course_ids)
    if not course_ids or student_ids == []:
        return {}

    sources = (
        (ActivityCompletion, "activity__lesson__module__course_id", "completed_at"),
        (Submission, "activity__lesson__module__course_id", "submitted_at"),
        (QuizAttempt, "quiz__activity__lesson__module__course_id", "submitted_at"),
        (QuestionnaireResponse, "activity__lesson__module__course_id", "submitted_at"),
        (VideoProgress, "lesson__module__course_id", "updated_at"),
    )
    latest = {}
    for model, course_field, timestamp_field in sources:
        filters = {f"{course_field}__in": course_ids}
        queryset = model.objects.filter(**filters)
        if student_ids is not None:
            queryset = queryset.filter(student_id__in=student_ids)

        rows = queryset.values(
            "student_id",
            course_id=F(course_field),
        ).annotate(last_activity_at=Max(timestamp_field))
        for row in rows:
            key = (row["student_id"], row["course_id"])
            timestamp = row["last_activity_at"]
            if timestamp and (key not in latest or timestamp > latest[key]):
                latest[key] = timestamp

    return latest
