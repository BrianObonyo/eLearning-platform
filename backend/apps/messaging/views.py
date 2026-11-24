from datetime import timedelta
from mimetypes import guess_type

from django.contrib.auth import get_user_model
from django.db import IntegrityError
from django.db.models import Count, Prefetch, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import Role
from apps.engagement.services import create_notification

from .models import (
    Conversation,
    ConversationAccessAudit,
    ConversationReport,
    Message,
    Presence,
)
from .serializers import (
    ConversationReportCreateSerializer,
    ConversationReportListSerializer,
    ConversationReportSerializer,
    ConversationReportStatusSerializer,
    ConversationCreateSerializer,
    ConversationListResponseSerializer,
    ConversationSerializer,
    MessageCreateSerializer,
    MessagePageSerializer,
    MessageSerializer,
    PresenceStatusSerializer,
    RecipientSerializer,
    RecipientSearchResponseSerializer,
    TypingStatusSerializer,
)

User = get_user_model()
MESSAGE_PAGE_SIZE = 100


def _is_admin(user):
    return user.role == Role.ADMIN


def _visible_conversation_or_404(request, conversation_id, *, allow_report_access=True):
    conversation = get_object_or_404(
        Conversation.objects.select_related("participant_low", "participant_high"),
        pk=conversation_id,
    )
    if conversation.contains_user(request.user):
        return conversation
    if (
        allow_report_access
        and _is_admin(request.user)
        and conversation.reports.filter(
            status__in=(
                ConversationReport.Status.OPEN,
                ConversationReport.Status.IN_REVIEW,
            )
        ).exists()
    ):
        ConversationAccessAudit.objects.create(
            conversation=conversation,
            administrator=request.user,
        )
        return conversation
    raise NotFound()


class PresenceHeartbeatView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "messaging_presence_heartbeat"

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        Presence.objects.update_or_create(
            user=request.user,
            defaults={"last_active_at": timezone.now()},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RecipientSearchView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "messaging_recipients"

    @extend_schema(responses=RecipientSearchResponseSerializer)
    def get(self, request):
        query = request.query_params.get("search", "").strip()
        if len(query) < 2:
            return Response({"results": []})
        recipients = User.objects.filter(
            is_active=True,
            is_approved=True,
            email_verified=True,
            role__in=(Role.STUDENT, Role.INSTRUCTOR, Role.ADMIN),
        ).exclude(pk=request.user.pk).filter(
            Q(username__icontains=query)
            | Q(first_name__icontains=query)
            | Q(last_name__icontains=query)
        ).order_by("first_name", "last_name", "pk")[:25]
        return Response({"results": RecipientSerializer(recipients, many=True).data})


class ConversationListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "messaging_conversations"

    @extend_schema(responses=ConversationListResponseSerializer)
    def get(self, request):
        conversations = list(Conversation.objects.filter(
            Q(participant_low=request.user) | Q(participant_high=request.user)
        ).select_related("participant_low", "participant_high").annotate(
            unread_message_count=Count(
                "messages",
                filter=Q(messages__read_at__isnull=True)
                & ~Q(messages__sender_id=request.user.pk),
            )
        ).prefetch_related(
            Prefetch(
                "messages",
                queryset=Message.objects.select_related("sender").order_by(
                    "-created_at", "-pk"
                )[:1],
                to_attr="latest_messages",
            )
        )[:100])
        participant_ids = {
            participant_id
            for conversation in conversations
            for participant_id in (
                conversation.participant_low_id,
                conversation.participant_high_id,
            )
        }
        presence_by_user = Presence.objects.filter(
            user_id__in=participant_ids
        ).only("user_id", "last_active_at").in_bulk(field_name="user_id")
        serialized = ConversationSerializer(
            conversations,
            many=True,
            context={"request": request, "presence_by_user": presence_by_user},
        )
        return Response({"results": serialized.data})

    @extend_schema(
        request=ConversationCreateSerializer,
        responses={200: ConversationSerializer},
    )
    def post(self, request):
        recipient = get_object_or_404(
            User,
            pk=request.data.get("recipient"),
            is_active=True,
            is_approved=True,
            email_verified=True,
            role__in=(Role.STUDENT, Role.INSTRUCTOR, Role.ADMIN),
        )
        if recipient.pk == request.user.pk:
            raise PermissionDenied("You cannot start a conversation with yourself.")
        low_id, high_id = sorted((request.user.pk, recipient.pk))
        try:
            conversation, _ = Conversation.objects.get_or_create(
                participant_low_id=low_id,
                participant_high_id=high_id,
            )
        except IntegrityError:
            conversation = Conversation.objects.get(
                participant_low_id=low_id,
                participant_high_id=high_id,
            )
        return Response(
            ConversationSerializer(
                conversation,
                context={"request": request},
            ).data,
            status=status.HTTP_200_OK,
        )


class ConversationMessagesView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_throttles(self):
        throttle = ScopedRateThrottle()
        throttle.scope = (
            "messaging_send"
            if self.request.method == "POST"
            else "messaging_messages_read"
        )
        return [throttle]

    @extend_schema(responses=MessagePageSerializer)
    def get(self, request, conversation_id):
        conversation = _visible_conversation_or_404(request, conversation_id)
        messages = conversation.messages.select_related("sender")
        before = request.query_params.get("before")
        if before:
            if not before.isdecimal():
                return Response(
                    {"before": ["Use a valid message ID."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            messages = messages.filter(pk__lt=int(before))
        messages = messages.order_by("-created_at", "-pk")
        batch = list(messages[: MESSAGE_PAGE_SIZE + 1])
        has_more = len(batch) > MESSAGE_PAGE_SIZE
        batch = list(reversed(batch[:MESSAGE_PAGE_SIZE]))
        if conversation.contains_user(request.user):
            now = timezone.now()
            incoming_ids = [
                message.pk
                for message in batch
                if message.sender_id != request.user.pk and message.read_at is None
            ]
            if incoming_ids:
                Message.objects.filter(pk__in=incoming_ids).update(read_at=now)
                for message in batch:
                    if message.pk in incoming_ids:
                        message.read_at = now
        return Response(
            {
                "results": MessageSerializer(
                    batch,
                    many=True,
                    context={"request": request},
                ).data,
                "has_more": has_more,
            }
        )

    @extend_schema(
        request=MessageCreateSerializer,
        responses={201: MessageSerializer},
    )
    def post(self, request, conversation_id):
        conversation = _visible_conversation_or_404(request, conversation_id)
        if not conversation.contains_user(request.user):
            raise NotFound()
        serializer = MessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.save(conversation=conversation, sender=request.user)
        conversation.save(update_fields=["updated_at"])
        recipient = conversation.other_participant(request.user)
        sender_name = (request.user.get_full_name() or request.user.username)[:140]
        create_notification(
            recipient,
            "private_message",
            f"New message from {sender_name}",
            "You have a new private message.",
            f"/dashboard/messages?conversation={conversation.pk}",
        )
        return Response(
            MessageSerializer(message, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class MessageAttachmentDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: OpenApiTypes.BINARY})
    def get(self, request, message_id):
        message = get_object_or_404(
            Message.objects.select_related("conversation"),
            pk=message_id,
            attachment__gt="",
        )
        _visible_conversation_or_404(request, message.conversation_id)
        if not message.conversation.contains_user(request.user) and not _is_admin(request.user):
            raise NotFound()
        response = FileResponse(
            message.attachment.open("rb"),
            as_attachment=True,
            filename=message.attachment_name or "message.pdf",
            content_type="application/pdf",
        )
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response


class ConversationReportCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "messaging_reports"

    @extend_schema(
        request=ConversationReportCreateSerializer,
        responses={201: ConversationReportSerializer},
    )
    def post(self, request, conversation_id):
        conversation = _visible_conversation_or_404(
            request,
            conversation_id,
            allow_report_access=False,
        )
        if not conversation.contains_user(request.user):
            raise NotFound()
        serializer = ConversationReportCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = serializer.save(
            conversation=conversation,
            reported_by=request.user,
        )
        return Response(
            ConversationReportSerializer(report).data,
            status=status.HTTP_201_CREATED,
        )


class ConversationReportQueueView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses=ConversationReportListSerializer)
    def get(self, request):
        if not _is_admin(request.user):
            raise PermissionDenied("Only administrators can review reported conversations.")
        reports = ConversationReport.objects.filter(
            status__in=(ConversationReport.Status.OPEN, ConversationReport.Status.IN_REVIEW)
        ).select_related(
            "reported_by",
            "conversation__participant_low",
            "conversation__participant_high",
        )[:100]
        return Response(
            {"results": ConversationReportSerializer(reports, many=True).data}
        )

    @extend_schema(
        request=ConversationReportStatusSerializer,
        responses=ConversationReportSerializer,
    )
    def patch(self, request, report_id):
        if not _is_admin(request.user):
            raise PermissionDenied("Only administrators can update report status.")
        report = get_object_or_404(ConversationReport, pk=report_id)
        new_status = request.data.get("status")
        if new_status not in (
            ConversationReport.Status.IN_REVIEW,
            ConversationReport.Status.RESOLVED,
        ):
            return Response(
                {"status": ["Choose in_review or resolved."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        report.status = new_status
        report.reviewed_at = timezone.now()
        report.reviewed_by = request.user
        report.save(update_fields=("status", "reviewed_at", "reviewed_by"))
        return Response(ConversationReportSerializer(report).data)


class PresenceView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "messaging_presence_read"

    @extend_schema(responses=PresenceStatusSerializer)
    def get(self, request, conversation_id):
        conversation = _visible_conversation_or_404(
            request,
            conversation_id,
            allow_report_access=False,
        )
        if not conversation.contains_user(request.user):
            raise NotFound()
        participant = conversation.other_participant(request.user)
        presence = Presence.objects.filter(user=participant).only("last_active_at").first()
        online = bool(
            presence
            and timezone.now() - presence.last_active_at <= timedelta(seconds=120)
        )
        return Response(
            {
                "online": online,
                "last_active_at": (
                    None if online or presence is None else presence.last_active_at
                ),
            }
        )


class ConversationTypingView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_throttles(self):
        scope = (
            "messaging_typing_write"
            if self.request.method == "POST"
            else "messaging_typing_read"
        )
        throttle = ScopedRateThrottle()
        throttle.scope = scope
        return [throttle]

    def _conversation(self, request, conversation_id):
        conversation = _visible_conversation_or_404(
            request,
            conversation_id,
            allow_report_access=False,
        )
        if not conversation.contains_user(request.user):
            raise NotFound()
        return conversation

    @extend_schema(responses=TypingStatusSerializer)
    def get(self, request, conversation_id):
        conversation = self._conversation(request, conversation_id)
        participant = conversation.other_participant(request.user)
        presence = Presence.objects.filter(user=participant).only(
            "typing_conversation_id", "typing_updated_at"
        ).first()
        typing = bool(
            presence
            and presence.typing_conversation_id == conversation.pk
            and presence.typing_updated_at
            and timezone.now() - presence.typing_updated_at <= timedelta(seconds=6)
        )
        return Response({"typing": typing})

    @extend_schema(
        request=TypingStatusSerializer,
        responses=TypingStatusSerializer,
    )
    def post(self, request, conversation_id):
        conversation = self._conversation(request, conversation_id)
        serializer = TypingStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        now = timezone.now()
        if serializer.validated_data["typing"]:
            Presence.objects.update_or_create(
                user=request.user,
                defaults={
                    "last_active_at": now,
                    "typing_conversation": conversation,
                    "typing_updated_at": now,
                },
            )
        else:
            Presence.objects.filter(
                user=request.user,
                typing_conversation=conversation,
            ).update(
                last_active_at=now,
                typing_conversation=None,
                typing_updated_at=None,
            )
        return Response({"typing": serializer.validated_data["typing"]})


class ParticipantProfilePhotoView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        responses={
            (200, "image/*"): OpenApiTypes.BINARY,
            404: None,
        }
    )
    def get(self, request, conversation_id, user_id):
        conversation = _visible_conversation_or_404(request, conversation_id)
        if user_id not in (conversation.participant_low_id, conversation.participant_high_id):
            raise NotFound()
        participant = User.objects.filter(pk=user_id).only("profile_photo").first()
        if not participant or not participant.profile_photo:
            raise NotFound()
        response = FileResponse(
            participant.profile_photo.open("rb"),
            content_type=guess_type(participant.profile_photo.name)[0] or "application/octet-stream",
        )
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
