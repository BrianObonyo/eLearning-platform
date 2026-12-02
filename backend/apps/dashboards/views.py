"""
Dashboard endpoints — read-only aggregation over data owned by other apps.
Matches brief sections 13, 14, 15 field-for-field.
"""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.db.models.functions import TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import permissions, serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema, inline_serializer

from apps.accounts.access import ADMIN, role_of
from apps.accounts.photos import student_profile_photo_path
from apps.accounts.models import AccountAuditEvent, EmailVerificationMethod
from apps.accounts.permissions import IsInstructorOrAdmin, IsAdmin
from apps.courses.models import Activity, Course, Lesson, Module
from apps.enrollment.models import Enrollment
from apps.progress.models import ActivityCompletion
from apps.submissions.models import Submission, SubmissionStatus
from .activity import latest_activity_by_student_course

User = get_user_model()


class AdminAccountPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


def admin_account_status(user):
    if not user.email_verified:
        return "pending_email_verification"
    if not user.is_approved:
        return "pending_admin_approval"
    if not user.is_active:
        return "suspended"
    return "active"


def admin_account_data(user):
    return {
        "id": user.pk,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "full_name": user.get_full_name(),
        "role": user.role,
        "email_verified": user.email_verified,
        "email_verification_method": user.email_verification_method or None,
        "email_verified_at": user.email_verified_at,
        "email_verified_by": (
            user.email_verified_by.get_full_name() or user.email_verified_by.email
            if user.email_verified_by
            else None
        ),
        "is_approved": user.is_approved,
        "is_active": user.is_active,
        "status": admin_account_status(user),
        "date_joined": user.date_joined,
    }


@method_decorator(never_cache, name="dispatch")
class StudentDashboardView(APIView):
    """
    GET /api/dashboard/student/
    "Where am I? What have I completed? What should I do next?" (section 13)
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        responses=inline_serializer(
            name="StudentDashboard",
            fields={
                "enrolled_courses": inline_serializer(
                    name="StudentDashboardCourse",
                    many=True,
                    fields={
                        "course_id": serializers.IntegerField(),
                        "course_title": serializers.CharField(),
                        "progress_percent": serializers.IntegerField(),
                        "current_module": serializers.CharField(allow_null=True),
                        "current_module_id": serializers.IntegerField(allow_null=True),
                        "current_lesson_id": serializers.IntegerField(allow_null=True),
                        "current_lesson_title": serializers.CharField(allow_null=True),
                        "modules": inline_serializer(
                            name="StudentDashboardModule",
                            many=True,
                            fields={
                                "module_id": serializers.IntegerField(),
                                "title": serializers.CharField(),
                                "order": serializers.IntegerField(),
                                "status": serializers.ChoiceField(
                                    choices=["done", "active", "locked"]
                                ),
                            },
                        ),
                        "completed": serializers.BooleanField(),
                    },
                ),
                "current_course": inline_serializer(
                    name="StudentCurrentCourse",
                    fields={
                        "course_id": serializers.IntegerField(),
                        "course_title": serializers.CharField(),
                        "progress_percent": serializers.IntegerField(),
                        "current_module": serializers.CharField(allow_null=True),
                        "current_module_id": serializers.IntegerField(allow_null=True),
                        "current_lesson_id": serializers.IntegerField(allow_null=True),
                        "current_lesson_title": serializers.CharField(allow_null=True),
                        "modules": inline_serializer(
                            name="StudentCurrentCourseModule",
                            many=True,
                            fields={
                                "module_id": serializers.IntegerField(),
                                "title": serializers.CharField(),
                                "order": serializers.IntegerField(),
                                "status": serializers.ChoiceField(
                                    choices=["done", "active", "locked"]
                                ),
                            },
                        ),
                        "completed": serializers.BooleanField(),
                    },
                    allow_null=True,
                ),
                "pending_labs": serializers.IntegerField(),
                "recent_grades": inline_serializer(
                    name="StudentRecentGrade",
                    many=True,
                    fields={
                        "activity": serializers.CharField(),
                        "grade": serializers.FloatField(allow_null=True),
                        "max_score": serializers.FloatField(),
                        "graded_at": serializers.DateTimeField(allow_null=True),
                        "feedback": serializers.CharField(allow_null=True),
                    },
                ),
                "upcoming_deadlines": inline_serializer(
                    name="StudentUpcomingDeadline",
                    many=True,
                    fields={
                        "activity_id": serializers.IntegerField(),
                        "title": serializers.CharField(),
                        "activity_type": serializers.CharField(),
                        "course_id": serializers.IntegerField(),
                        "course_title": serializers.CharField(),
                        "deadline": serializers.DateTimeField(),
                    },
                ),
                "last_activity_at": serializers.DateTimeField(allow_null=True),
            },
        )
    )
    def get(self, request):
        student = request.user
        enrollments = list(Enrollment.objects.filter(
            student=student, is_active=True, course__status=Course.Status.PUBLISHED
        ).select_related("course"))
        course_ids = [enrollment.course_id for enrollment in enrollments]
        modules_by_course = {}
        modules = list(
            Module.objects.filter(course_id__in=course_ids).order_by("course_id", "order")
        )
        for module in modules:
            modules_by_course.setdefault(module.course_id, []).append(module)

        module_ids = [module.id for module in modules]
        required_counts = dict(
            Activity.objects.filter(lesson__module_id__in=module_ids, is_required=True)
            .values("lesson__module_id")
            .annotate(total=Count("id"))
            .values_list("lesson__module_id", "total")
        )
        completed_counts = dict(
            ActivityCompletion.objects.filter(
                student=student,
                activity__lesson__module_id__in=module_ids,
                activity__is_required=True,
            )
            .values("activity__lesson__module_id")
            .annotate(total=Count("activity_id", distinct=True))
            .values_list("activity__lesson__module_id", "total")
        )
        module_completion = {
            module.id: (
                required_counts.get(module.id, 0) == 0
                or completed_counts.get(module.id, 0) >= required_counts[module.id]
            )
            for module in modules
        }

        courses_data = []
        unlocked_module_ids = []
        current_modules = []
        for enrollment in enrollments:
            course_modules = modules_by_course.get(enrollment.course_id, [])
            done = 0
            current_module = None
            module_path = []
            for index, module in enumerate(course_modules):
                unlocked = index == 0 or module_completion[course_modules[index - 1].id]
                complete = module_completion[module.id] if unlocked else False
                if complete:
                    done += 1
                elif unlocked and current_module is None:
                    current_module = module
                if unlocked:
                    unlocked_module_ids.append(module.id)
                module_path.append({
                    "module_id": module.id,
                    "title": module.title,
                    "order": module.order,
                    "status": "done" if complete else "active" if unlocked else "locked",
                })

            if current_module:
                current_modules.append(current_module.id)
            courses_data.append({
                "course_id": enrollment.course.id,
                "course_title": enrollment.course.title,
                "progress_percent": round((done / len(course_modules)) * 100) if course_modules else 0,
                "current_module": current_module.title if current_module else None,
                "current_module_id": current_module.id if current_module else None,
                "current_lesson_id": None,
                "current_lesson_title": None,
                "modules": module_path,
                "completed": done == len(course_modules) and bool(course_modules),
            })

        current_lessons = {}
        for lesson in Lesson.objects.filter(module_id__in=current_modules).order_by("module_id", "order"):
            current_lessons.setdefault(lesson.module_id, lesson)
        for course_data in courses_data:
            lesson = current_lessons.get(course_data["current_module_id"])
            if lesson:
                course_data["current_lesson_id"] = lesson.id
                course_data["current_lesson_title"] = lesson.title

        current_course = next(
            (course for course in courses_data if not course["completed"]),
            courses_data[0] if courses_data else None,
        )

        pending_labs = Submission.objects.filter(
            student=student, status=SubmissionStatus.SUBMITTED
        ).count()

        recent_grades = (
            Submission.objects.filter(student=student, status=SubmissionStatus.GRADED)
            .order_by("-graded_at")[:5]
        )
        grades_data = [
            {
                "activity": s.activity.title,
                "grade": s.grade,
                "max_score": s.activity.max_score,
                "graded_at": s.graded_at.isoformat() if s.graded_at else None,
                "feedback": s.feedback,
            }
            for s in recent_grades
        ]

        deadlines = []
        upcoming_activities = (
            Activity.objects.filter(
                lesson__module__course__enrollments__student=student,
                lesson__module__course__enrollments__is_active=True,
                lesson__module_id__in=unlocked_module_ids,
                deadline__gte=timezone.now(),
            )
            .exclude(completions__student=student)
            .select_related("lesson__module__course")
            .order_by("deadline", "id")
            .distinct()
        )
        for activity in upcoming_activities:
            deadlines.append({
                "activity_id": activity.id,
                "title": activity.title,
                "activity_type": activity.activity_type,
                "course_id": activity.lesson.module.course_id,
                "course_title": activity.lesson.module.course.title,
                "deadline": activity.deadline.isoformat(),
            })
            if len(deadlines) == 5:
                break

        recent_activity = latest_activity_by_student_course(course_ids, [student.id])
        last_activity_at = max(recent_activity.values(), default=None)

        return Response({
            "enrolled_courses": courses_data,
            "current_course": current_course,
            "pending_labs": pending_labs,
            "recent_grades": grades_data,
            "upcoming_deadlines": deadlines,
            "last_activity_at": last_activity_at,
        })


@method_decorator(never_cache, name="dispatch")
class InstructorDashboardView(APIView):
    """
    GET /api/dashboard/instructor/
    Pending submissions to review + students falling behind (section 14).
    """
    permission_classes = [permissions.IsAuthenticated, IsInstructorOrAdmin]

    @extend_schema(
        responses=inline_serializer(
            name="InstructorDashboard",
            fields={
                "pending_submissions": inline_serializer(
                    name="InstructorPendingSubmission",
                    many=True,
                    fields={
                        "submission_id": serializers.IntegerField(),
                        "student": serializers.CharField(),
                        "student_id": serializers.IntegerField(),
                        "student_profile_photo": serializers.CharField(allow_null=True),
                        "activity": serializers.CharField(),
                        "course": serializers.CharField(),
                        "submitted_at": serializers.DateTimeField(),
                    },
                ),
                "pending_submission_count": serializers.IntegerField(),
                "students_falling_behind": inline_serializer(
                    name="InstructorStudentFallingBehind",
                    many=True,
                    fields={
                        "student": serializers.CharField(),
                        "student_id": serializers.IntegerField(),
                        "student_profile_photo": serializers.CharField(allow_null=True),
                        "course": serializers.CharField(),
                        "last_activity_at": serializers.DateTimeField(allow_null=True),
                    },
                ),
                "my_courses": inline_serializer(
                    name="InstructorDashboardCourse",
                    many=True,
                    fields={
                        "id": serializers.IntegerField(),
                        "title": serializers.CharField(),
                    },
                ),
            },
        )
    )
    def get(self, request):
        instructor = request.user
        my_courses = list(
            Course.objects.only("id", "title").order_by("id")
            if role_of(instructor) == ADMIN
            else Course.objects.filter(instructor=instructor).only("id", "title").order_by("id")
        )
        course_ids = [course.id for course in my_courses]

        pending_submissions = (
            Submission.objects.filter(
                activity__lesson__module__course_id__in=course_ids,
                status=SubmissionStatus.SUBMITTED,
            )
            .select_related("student", "activity")
            .order_by("submitted_at")[:20]
        )
        pending_data = [
            {
                "submission_id": s.id,
                "student": s.student.get_full_name() or s.student.username,
                "student_id": s.student_id,
                "student_profile_photo": student_profile_photo_path(s.student),
                "activity": s.activity.title,
                "course": s.activity.lesson.module.course.title,
                "submitted_at": s.submitted_at,
            }
            for s in pending_submissions
        ]

        cutoff = timezone.now() - timedelta(days=7)
        falling_behind = []
        enrollments = list(
            Enrollment.objects.filter(course_id__in=course_ids, is_active=True)
            .select_related("student", "course")
        )
        student_ids = {enrollment.student_id for enrollment in enrollments}
        latest_activity = latest_activity_by_student_course(
            course_ids,
            student_ids,
        )
        for enrollment in enrollments:
            last_activity_at = latest_activity.get((enrollment.student_id, enrollment.course_id))
            has_no_recent_activity = (
                last_activity_at < cutoff
                if last_activity_at is not None
                else enrollment.enrolled_at < cutoff
            )
            if has_no_recent_activity:
                student = enrollment.student
                falling_behind.append({
                    "student": student.get_full_name() or student.username,
                    "student_id": student.id,
                    "student_profile_photo": student_profile_photo_path(student),
                    "course": enrollment.course.title,
                    "last_activity_at": last_activity_at,
                })

        return Response({
            "pending_submissions": pending_data,
            "pending_submission_count": Submission.objects.filter(
                activity__lesson__module__course_id__in=course_ids,
                status=SubmissionStatus.SUBMITTED,
            ).count(),
            "students_falling_behind": falling_behind,
            "my_courses": [{"id": c.id, "title": c.title} for c in my_courses],
        })


def admin_dashboard_analytics():
    current_month = timezone.localdate().replace(day=1)
    month_index = current_month.year * 12 + current_month.month - 1
    month_starts = []
    for offset in range(5, -1, -1):
        year, month_index_zero_based = divmod(month_index - offset, 12)
        month_starts.append(date(year, month_index_zero_based + 1, 1))

    end_year, end_month_zero_based = divmod(month_index + 1, 12)
    month_end = date(end_year, end_month_zero_based + 1, 1)
    enrollment_counts = {
        (row["month"].year, row["month"].month): row["count"]
        for row in Enrollment.objects.filter(
            enrolled_at__date__gte=month_starts[0],
            enrolled_at__date__lt=month_end,
        )
        .annotate(month=TruncMonth("enrolled_at"))
        .values("month")
        .annotate(count=Count("id"))
    }
    enrollments_by_month = [
        {
            "label": month_start.strftime("%b"),
            "count": enrollment_counts.get((month_start.year, month_start.month), 0),
        }
        for month_start in month_starts
    ]

    top_courses = [
        {
            "course_id": course.id,
            "title": course.title,
            "instructor": course.instructor.get_full_name() or course.instructor.username,
            "status": course.status,
            "active_enrollments": course.active_enrollment_count,
        }
        for course in Course.objects.select_related("instructor")
        .annotate(
            active_enrollment_count=Count(
                "enrollments",
                filter=Q(enrollments__is_active=True),
            )
        )
        .order_by("-active_enrollment_count", "title")[:5]
    ]

    submission_counts = dict(
        Submission.objects.values("status")
        .annotate(count=Count("id"))
        .values_list("status", "count")
    )
    submission_status_counts = [
        {
            "status": submission_status,
            "label": label,
            "count": submission_counts.get(submission_status, 0),
        }
        for submission_status, label in SubmissionStatus.choices
    ]

    recent_activity = []
    for enrollment in Enrollment.objects.select_related(
        "student", "course"
    ).order_by("-enrolled_at")[:5]:
        student_name = enrollment.student.get_full_name() or enrollment.student.username
        recent_activity.append({
            "id": f"enrollment-{enrollment.id}",
            "kind": "enrollment",
            "title": "New enrollment",
            "description": f"{student_name} enrolled in {enrollment.course.title}",
            "occurred_at": enrollment.enrolled_at,
        })

    for submission in Submission.objects.select_related(
        "student", "activity__lesson__module__course"
    ).order_by("-submitted_at")[:5]:
        student_name = submission.student.get_full_name() or submission.student.username
        course = submission.activity.lesson.module.course
        recent_activity.append({
            "id": f"submission-{submission.id}",
            "kind": "submission",
            "title": "Work submitted",
            "description": f"{student_name} submitted {submission.activity.title} for {course.title}",
            "occurred_at": submission.submitted_at,
        })

    for course in Course.objects.select_related("instructor").order_by("-created_at")[:3]:
        instructor_name = course.instructor.get_full_name() or course.instructor.username
        recent_activity.append({
            "id": f"course-{course.id}",
            "kind": "course",
            "title": "Course created",
            "description": f"{course.title} - {instructor_name}",
            "occurred_at": course.created_at,
        })

    for event in AccountAuditEvent.objects.select_related(
        "actor", "target"
    ).order_by("-created_at")[:5]:
        target_name = event.target.get_full_name() or event.target.username
        actor_name = "System"
        if event.actor:
            actor_name = event.actor.get_full_name() or event.actor.username
        recent_activity.append({
            "id": f"account-{event.id}",
            "kind": "account",
            "title": event.get_action_display(),
            "description": f"{target_name} - by {actor_name}",
            "occurred_at": event.created_at,
        })

    recent_activity.sort(key=lambda item: item["occurred_at"], reverse=True)

    return {
        "enrollments_by_month": enrollments_by_month,
        "top_courses": top_courses,
        "submission_status_counts": submission_status_counts,
        "recent_activity": [
            {**item, "occurred_at": item["occurred_at"].isoformat()}
            for item in recent_activity[:8]
        ],
    }


@method_decorator(never_cache, name="dispatch")
class AdminDashboardView(APIView):
    """
    GET /api/dashboard/admin/
    Platform-wide statistics (section 15).
    """
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    @extend_schema(
        responses=inline_serializer(
            name="AdminDashboard",
            fields={
                "total_students": serializers.IntegerField(),
                "total_instructors": serializers.IntegerField(),
                "total_courses": serializers.IntegerField(),
                "active_enrollments": serializers.IntegerField(),
                "pending_submissions": serializers.IntegerField(),
                "pending_learner_approval_count": serializers.IntegerField(),
                "enrollments_by_month": inline_serializer(
                    name="AdminEnrollmentMonth",
                    many=True,
                    fields={
                        "label": serializers.CharField(),
                        "count": serializers.IntegerField(),
                    },
                ),
                "top_courses": inline_serializer(
                    name="AdminTopCourse",
                    many=True,
                    fields={
                        "course_id": serializers.IntegerField(),
                        "title": serializers.CharField(),
                        "instructor": serializers.CharField(),
                        "status": serializers.CharField(),
                        "active_enrollments": serializers.IntegerField(),
                    },
                ),
                "submission_status_counts": inline_serializer(
                    name="AdminSubmissionStatusCount",
                    many=True,
                    fields={
                        "status": serializers.CharField(),
                        "label": serializers.CharField(),
                        "count": serializers.IntegerField(),
                    },
                ),
                "recent_activity": inline_serializer(
                    name="AdminRecentActivity",
                    many=True,
                    fields={
                        "id": serializers.CharField(),
                        "kind": serializers.CharField(),
                        "title": serializers.CharField(),
                        "description": serializers.CharField(),
                        "occurred_at": serializers.DateTimeField(),
                    },
                ),
                "registered_students": inline_serializer(
                    name="AdminRegisteredStudent",
                    many=True,
                    fields={
                        "id": serializers.IntegerField(),
                        "username": serializers.CharField(),
                        "full_name": serializers.CharField(),
                        "email": serializers.EmailField(),
                        "profile_photo": serializers.CharField(allow_null=True),
                        "enrolled_courses": inline_serializer(
                            name="AdminStudentCourse",
                            many=True,
                            fields={
                                "id": serializers.IntegerField(),
                                "title": serializers.CharField(),
                            },
                        ),
                    },
                ),
                        "pending_learner_approvals": inline_serializer(
                            name="AdminPendingLearnerApproval",
                            many=True,
                            fields={
                                "id": serializers.IntegerField(),
                                "username": serializers.CharField(),
                                "full_name": serializers.CharField(),
                                "email": serializers.EmailField(),
                                "email_verified": serializers.BooleanField(),
                                "date_joined": serializers.DateTimeField(),
                            },
                        ),
            },
        )
    )
    def get(self, request):
        students = User.objects.filter(
            role="student", is_approved=True, is_active=True
        ).order_by("username").prefetch_related(
            Prefetch(
                "enrollments",
                queryset=Enrollment.objects.filter(is_active=True)
                .select_related("course")
                .order_by("course__title"),
                to_attr="active_enrollments",
            )
        )
        registered_students = []
        for student in students:
            registered_students.append({
                "id": student.id,
                "username": student.username,
                "full_name": student.get_full_name(),
                "email": student.email,
                "profile_photo": student_profile_photo_path(student),
                "enrolled_courses": [
                    {"id": enrollment.course_id, "title": enrollment.course.title}
                    for enrollment in student.active_enrollments
                ],
            })

        pending_students = User.objects.filter(
            role="student", is_approved=False
        ).order_by("date_joined")

        return Response({
            "total_students": students.count(),
            "total_instructors": User.objects.filter(role="instructor").count(),
            "total_courses": Course.objects.count(),
            "active_enrollments": Enrollment.objects.filter(is_active=True).count(),
            "pending_submissions": Submission.objects.filter(status=SubmissionStatus.SUBMITTED).count(),
            **admin_dashboard_analytics(),
            "registered_students": registered_students,
            "pending_learner_approvals": [
                {
                    "id": student.id,
                    "username": student.username,
                    "full_name": student.get_full_name(),
                    "email": student.email,
                    "email_verified": student.email_verified,
                    "date_joined": student.date_joined,
                }
                for student in pending_students
            ],
            "pending_learner_approval_count": pending_students.count(),
        })


class PendingLearnerApprovalsView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    @extend_schema(
        responses=inline_serializer(
            name="PendingLearnerApproval",
            many=True,
            fields={
                "id": serializers.IntegerField(),
                "username": serializers.CharField(),
                "full_name": serializers.CharField(),
                "email": serializers.EmailField(),
                "email_verified": serializers.BooleanField(),
                "date_joined": serializers.DateTimeField(),
            },
        )
    )
    def get(self, request):
        pending_students = User.objects.filter(
            role="student", is_approved=False
        ).order_by("date_joined")
        return Response([
            {
                "id": student.id,
                "username": student.username,
                "full_name": student.get_full_name(),
                "email": student.email,
                "email_verified": student.email_verified,
                "date_joined": student.date_joined,
            }
            for student in pending_students
        ])


class AdminAccountListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def get(self, request):
        accounts = User.objects.filter(role__in=("student", "instructor")).select_related(
            "email_verified_by"
        )

        role = request.query_params.get("role", "").strip()
        if role:
            if role not in ("student", "instructor"):
                raise serializers.ValidationError({"role": "Choose student or instructor."})
            accounts = accounts.filter(role=role)

        verified = request.query_params.get("email_verified", "").strip().lower()
        if verified:
            if verified not in ("true", "false"):
                raise serializers.ValidationError(
                    {"email_verified": "Choose true or false."}
                )
            accounts = accounts.filter(email_verified=(verified == "true"))

        account_status = request.query_params.get("status", "").strip()
        status_filters = {
            "pending_email_verification": Q(email_verified=False),
            "pending_admin_approval": Q(email_verified=True, is_approved=False),
            "suspended": Q(is_approved=True, is_active=False),
            "active": Q(email_verified=True, is_approved=True, is_active=True),
        }
        if account_status:
            if account_status not in status_filters:
                raise serializers.ValidationError(
                    {"status": "Choose a supported account status."}
                )
            accounts = accounts.filter(status_filters[account_status])

        search = request.query_params.get("search", "").strip()
        if search:
            accounts = accounts.filter(
                Q(email__icontains=search)
                | Q(username__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )

        accounts = accounts.order_by("date_joined", "pk")
        paginator = AdminAccountPagination()
        page = paginator.paginate_queryset(accounts, request, view=self)
        return paginator.get_paginated_response([admin_account_data(user) for user in page])


class AdminAccountDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def get(self, request, account_id):
        account = get_object_or_404(
            User.objects.select_related("email_verified_by"),
            pk=account_id,
            role__in=("student", "instructor"),
        )
        data = admin_account_data(account)
        data["verification_history"] = [
            {
                "action": event.action,
                "actor": (
                    event.actor.get_full_name() or event.actor.email
                    if event.actor
                    else None
                ),
                "created_at": event.created_at,
            }
            for event in account.account_audit_events.select_related("actor")[:25]
        ]
        return Response(data)


class AdminVerifyAccountEmailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def post(self, request, account_id):
        with transaction.atomic():
            account = get_object_or_404(
                User.objects.select_for_update(),
                pk=account_id,
                role__in=("student", "instructor"),
            )
            if account.email_verified:
                return Response(
                    {"detail": "This account's email is already verified."},
                    status=status.HTTP_409_CONFLICT,
                )

            account.email_verified = True
            account.email_verification_method = EmailVerificationMethod.ADMIN
            account.email_verified_at = timezone.now()
            account.email_verified_by = request.user
            account.save(update_fields=[
                "email_verified",
                "email_verification_method",
                "email_verified_at",
                "email_verified_by",
            ])
            AccountAuditEvent.objects.create(
                actor=request.user,
                target=account,
                action=AccountAuditEvent.Action.EMAIL_ADMIN_VERIFIED,
            )

        return Response(admin_account_data(account))


class AdminApproveAccountView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def post(self, request, account_id):
        with transaction.atomic():
            account = get_object_or_404(
                User.objects.select_for_update(),
                pk=account_id,
                role__in=("student", "instructor"),
            )
            if account.is_approved:
                return Response(
                    {"detail": "This account has already been approved."},
                    status=status.HTTP_409_CONFLICT,
                )
            if not account.email_verified:
                return Response(
                    {"detail": "This account must have a verified email before approval."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            account.is_approved = True
            account.is_active = True
            account.save(update_fields=["is_approved", "is_active"])
            action = (
                AccountAuditEvent.Action.LEARNER_APPROVED
                if account.role == "student"
                else AccountAuditEvent.Action.INSTRUCTOR_APPROVED
            )
            AccountAuditEvent.objects.create(
                actor=request.user,
                target=account,
                action=action,
            )

        return Response(admin_account_data(account))


class AdminAccountStatusSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()


class AdminAccountStatusView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def post(self, request, account_id):
        serializer = AdminAccountStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        is_active = serializer.validated_data["is_active"]

        with transaction.atomic():
            account = get_object_or_404(
                User.objects.select_for_update(),
                pk=account_id,
                role__in=("student", "instructor"),
            )
            if not account.email_verified or not account.is_approved:
                return Response(
                    {"detail": "Only approved accounts with verified email can be suspended or reactivated."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if account.is_active == is_active:
                return Response(
                    {"detail": "This account already has the requested status."},
                    status=status.HTTP_409_CONFLICT,
                )

            account.is_active = is_active
            account.save(update_fields=["is_active"])
            AccountAuditEvent.objects.create(
                actor=request.user,
                target=account,
                action=(
                    AccountAuditEvent.Action.ACCOUNT_REACTIVATED
                    if is_active
                    else AccountAuditEvent.Action.ACCOUNT_SUSPENDED
                ),
            )

        return Response(admin_account_data(account))


class ApproveLearnerView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    @extend_schema(
        responses=inline_serializer(
            name="ApprovedLearner",
            fields={
                "id": serializers.IntegerField(),
                "username": serializers.CharField(),
                "full_name": serializers.CharField(),
                "email": serializers.EmailField(),
                "enrolled_courses": inline_serializer(
                    name="ApprovedLearnerCourse",
                    many=True,
                    fields={
                        "id": serializers.IntegerField(),
                        "title": serializers.CharField(),
                    },
                ),
            },
        )
    )
    def post(self, request, learner_id):
        with transaction.atomic():
            learner = get_object_or_404(
                User.objects.select_for_update(),
                pk=learner_id,
                role="student",
                is_approved=False,
            )
            if not learner.email_verified:
                return Response(
                    {"detail": "This learner must verify their email before approval."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            learner.is_approved = True
            learner.is_active = True
            learner.save(update_fields=["is_approved", "is_active"])
            AccountAuditEvent.objects.create(
                actor=request.user,
                target=learner,
                action=AccountAuditEvent.Action.LEARNER_APPROVED,
            )
        return Response({
            "id": learner.id,
            "username": learner.username,
            "full_name": learner.get_full_name(),
            "email": learner.email,
            "enrolled_courses": [],
        })
