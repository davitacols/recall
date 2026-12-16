from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.knowledge.ai_provider import AIUnavailable, require_workspace_ai
from apps.knowledge.text_utils import to_plain_text

from .ai_service import AIService


class InsightInput(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    content = serializers.CharField(required=False, allow_blank=True)
    content_type = serializers.CharField(max_length=70, default='conversation')


def _run_insight(request, operation, *, include_excerpt=False, min_length=1):
    serializer = InsightInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    fields = serializer.validated_data
    content = '\n\n'.join(value for value in (fields.get('title'), fields.get('content')) if value)
    if len(content) < min_length:
        return Response({'error': 'Add more content to generate insights.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        require_workspace_ai(request.user.organization)
        return Response(operation(content, fields['content_type']))
    except AIUnavailable as error:
        payload = {'error': str(error), 'code': error.code}
        if include_excerpt:
            payload['excerpt'] = to_plain_text(content, 420)
        response_status = status.HTTP_403_FORBIDDEN if error.code == 'disabled' else status.HTTP_503_SERVICE_UNAVAILABLE
        return Response(payload, status=response_status)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_insights(request):
    return _run_insight(request, AIService.generate_insights, include_excerpt=True, min_length=10)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_summary(request):
    return _run_insight(request, lambda content, kind: {'summary': AIService.generate_summary(content, kind)}, min_length=10)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def suggest_related(request):
    return _run_insight(request, lambda content, kind: {'suggestions': AIService.suggest_related_content(content, kind)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def extract_actions(request):
    return _run_insight(request, lambda content, kind: {'action_items': AIService.extract_action_items(content)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def suggest_tags(request):
    return _run_insight(request, lambda content, kind: {'tags': AIService.suggest_tags(content)})
