from pathlib import Path
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Conversation, ConversationReport, Message, Presence

User = get_user_model()
ONLINE_WINDOW_SECONDS = 120


def participant_profile_photo_path(conversation_id, user_id):
    return (
        f"/messages/conversations/{conversation_id}/participants/"
        f"{user_id}/profile-photo/"
    )


class RecipientSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "name", "role")

    @extend_schema_field(OpenApiTypes.STR)
    def get_name(self, user):
        return user.get_full_name() or user.username


class ParticipantPresenceSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    role = serializers.CharField()
    profile_photo_url = serializers.CharField(allow_null=True)
    online = serializers.BooleanField()
    last_active_at = serializers.DateTimeField(allow_null=True)


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.SerializerMethodField()
    sender_profile_photo_url = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    read = serializers.SerializerMethodField()
    attachment_url = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = (
            "id",
            "sender_id",
            "sender_name",
            "sender_profile_photo_url",
            "is_mine",
            "content",
            "attachment_name",
            "attachment_url",
            "resource_url",
            "created_at",
            "read",
        )

    @extend_schema_field(OpenApiTypes.STR)
    def get_sender_name(self, message):
        return message.sender.get_full_name() or message.sender.username

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_sender_profile_photo_url(self, message):
        if not message.sender.profile_photo:
            return None
        return participant_profile_photo_path(
            message.conversation_id,
            message.sender_id,
        )

    @extend_schema_field(OpenApiTypes.BOOL)
    def get_is_mine(self, message):
        return message.sender_id == self.context["request"].user.pk

    @extend_schema_field(serializers.BooleanField(allow_null=True))
    def get_read(self, message):
        return message.read_at is not None if message.sender_id == self.context["request"].user.pk else None

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_attachment_url(self, message):
        if not message.attachment:
            return None
        return f"/messages/attachments/{message.pk}/download/"


class ConversationSerializer(serializers.ModelSerializer):
    participant = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()
    latest_message = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = ("id", "participant", "unread_count", "latest_message", "updated_at")

    @extend_schema_field(ParticipantPresenceSerializer)
    def get_participant(self, conversation):
        user = self.context["request"].user
        participant = conversation.other_participant(user)
        if participant is None:
            return None
        presence_by_user = self.context.get("presence_by_user")
        presence = (
            presence_by_user.get(participant.pk)
            if presence_by_user is not None
            else Presence.objects.filter(user=participant).only("last_active_at").first()
        )
        online = bool(
            presence
            and (timezone.now() - presence.last_active_at).total_seconds()
            <= ONLINE_WINDOW_SECONDS
        )
        return {
            "id": participant.pk,
            "name": participant.get_full_name() or participant.username,
            "role": participant.role,
            "profile_photo_url": (
                participant_profile_photo_path(conversation.pk, participant.pk)
                if participant.profile_photo
                else None
            ),
            "online": online,
            "last_active_at": (
                None if online or presence is None else presence.last_active_at
            ),
        }

    @extend_schema_field(OpenApiTypes.INT)
    def get_unread_count(self, conversation):
        if hasattr(conversation, "unread_message_count"):
            return conversation.unread_message_count
        return conversation.messages.exclude(
            sender_id=self.context["request"].user.pk
        ).filter(read_at__isnull=True).count()

    @extend_schema_field(MessageSerializer)
    def get_latest_message(self, conversation):
        prefetched = getattr(conversation, "latest_messages", None)
        if prefetched is not None:
            message = prefetched[0] if prefetched else None
            return MessageSerializer(message, context=self.context).data if message else None
        message = conversation.messages.order_by("-created_at", "-pk").first()
        return MessageSerializer(message, context=self.context).data if message else None

class ConversationListResponseSerializer(serializers.Serializer):
    results = ConversationSerializer(many=True)


class ConversationCreateSerializer(serializers.Serializer):
    recipient = serializers.IntegerField(min_value=1)


class MessagePageSerializer(serializers.Serializer):
    results = MessageSerializer(many=True)
    has_more = serializers.BooleanField()


class RecipientSearchResponseSerializer(serializers.Serializer):
    results = RecipientSerializer(many=True)


class MessageCreateSerializer(serializers.ModelSerializer):
    attachment = serializers.FileField(required=False, allow_null=True)

    class Meta:
        model = Message
        fields = ("content", "attachment", "resource_url")

    def validate_content(self, value):
        return value.strip()

    def validate_attachment(self, uploaded_file):
        if uploaded_file is None:
            return uploaded_file
        max_bytes = settings.MESSAGE_ATTACHMENT_MAX_UPLOAD_MB * 1024 * 1024
        if uploaded_file.size > max_bytes:
            raise serializers.ValidationError(
                f"PDF attachments must be {settings.MESSAGE_ATTACHMENT_MAX_UPLOAD_MB} MB or smaller."
            )
        if Path(uploaded_file.name).suffix.lower() != ".pdf":
            raise serializers.ValidationError("Only PDF attachments are allowed.")
        header = uploaded_file.read(1024)
        uploaded_file.seek(0)
        if b"%PDF-" not in header:
            raise serializers.ValidationError("The attachment does not appear to be a valid PDF.")
        return uploaded_file

    def validate_resource_url(self, value):
        if not value:
            return ""
        try:
            parsed = urlsplit(value)
        except ValueError as error:
            raise serializers.ValidationError(
                "Resource links must use a valid HTTPS URL."
            ) from error
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise serializers.ValidationError("Resource links must use a valid HTTPS URL.")
        return value

    def validate(self, attrs):
        if not any((attrs.get("content"), attrs.get("attachment"), attrs.get("resource_url"))):
            raise serializers.ValidationError(
                "Add a message, PDF attachment, or HTTPS resource link."
            )
        if attrs.get("attachment"):
            attrs["attachment_name"] = Path(attrs["attachment"].name).name[:255]
        return attrs


class ConversationReportCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConversationReport
        fields = ("reason",)

    def validate_reason(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Please describe why you are reporting this conversation.")
        return value


class ConversationReportSerializer(serializers.ModelSerializer):
    conversation_id = serializers.IntegerField(read_only=True)
    reported_by_name = serializers.SerializerMethodField()
    participant_names = serializers.SerializerMethodField()

    class Meta:
        model = ConversationReport
        fields = (
            "id",
            "conversation_id",
            "reported_by_name",
            "participant_names",
            "reason",
            "status",
            "created_at",
        )

    @extend_schema_field(OpenApiTypes.STR)
    def get_reported_by_name(self, report):
        return report.reported_by.get_full_name() or report.reported_by.username

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_participant_names(self, report):
        conversation = report.conversation
        return [
            user.get_full_name() or user.username
            for user in (conversation.participant_low, conversation.participant_high)
        ]


class ConversationReportListSerializer(serializers.Serializer):
    results = ConversationReportSerializer(many=True)


class PresenceStatusSerializer(serializers.Serializer):
    online = serializers.BooleanField()
    last_active_at = serializers.DateTimeField(allow_null=True)


class TypingStatusSerializer(serializers.Serializer):
    typing = serializers.BooleanField()


class ConversationReportStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=("in_review", "resolved"))
