from django.db import IntegrityError, transaction
from rest_framework import mixins, permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.accounts.access import ADMIN, INSTRUCTOR, STUDENT, role_of
from apps.accounts.permissions import IsInstructorOrAdmin
from .models import Enrollment
from .serializers import EnrollmentSerializer


class EnrollmentStatusSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()


class EnrollmentViewSet(mixins.CreateModelMixin, mixins.ListModelMixin,
                        mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """
    Students enroll themselves (POST {"course": id}) and see only their own
    enrollments. Instructors see enrollments for courses THEY teach; admins
    see all. There is no general update: instructors/admins can only change
    enrollment access through the scoped status action. Students may remove
    only their own enrollment; their course work remains attached to their account.
    """
    serializer_class = EnrollmentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = Enrollment.objects.select_related("student", "course", "course__instructor")
        role = role_of(user)
        if role == STUDENT:
            qs = qs.filter(student=user)
            if self.request.query_params.get("include_inactive") != "true":
                qs = qs.filter(is_active=True)
        elif role == INSTRUCTOR:
            qs = qs.filter(course__instructor=user)
        elif role != ADMIN:
            qs = qs.none()
        course_id = self.request.query_params.get("course")
        if course_id:
            qs = qs.filter(course_id=course_id)
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        if role_of(user) != STUDENT:
            raise PermissionDenied("Only students can enroll in courses.")
        course = serializer.validated_data["course"]
        existing = Enrollment.objects.filter(student=user, course=course).first()
        if existing and existing.is_active:
            raise ValidationError("You are already enrolled in this course.")
        if existing:
            raise ValidationError(
                "Your access to this course is inactive. Contact the course instructor or an administrator."
            )
        try:
            serializer.save(student=user)
        except IntegrityError:  # double-click / concurrent request
            raise ValidationError("You are already enrolled in this course.")

    def perform_destroy(self, instance):
        if role_of(self.request.user) != STUDENT:
            raise PermissionDenied("Only students can remove their own enrollment.")
        instance.delete()

    @extend_schema(request=EnrollmentStatusSerializer, responses=EnrollmentSerializer)
    @action(
        detail=True,
        methods=["post"],
        permission_classes=[permissions.IsAuthenticated, IsInstructorOrAdmin],
        url_path="status",
    )
    def status(self, request, pk=None):
        serializer = EnrollmentStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            enrollment = self.get_queryset().select_for_update().filter(pk=pk).first()
            if enrollment is None:
                raise NotFound()
            enrollment.is_active = serializer.validated_data["is_active"]
            enrollment.save(update_fields=["is_active"])
        return Response(EnrollmentSerializer(enrollment, context=self.get_serializer_context()).data)
