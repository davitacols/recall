from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db import transaction
from django.shortcuts import get_object_or_404
from .models import ConversationReply
from .reply_service import update_reply

@api_view(['PUT', 'DELETE'])
def reply_detail(request, reply_id):
    if request.method == 'PUT':
        update_reply(reply_id, request.user, request.data)
        return Response({'message': 'Updated'})

    try:
        reply = ConversationReply.objects.get(
            id=reply_id,
            author=request.user,
            conversation__organization_id=request.user.organization_id
        )
        
        reply.delete()
        return Response({'message': 'Deleted'})

    except ConversationReply.DoesNotExist:
        return Response({'error': 'Reply not found'}, status=status.HTTP_404_NOT_FOUND)


@api_view(['PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def reply_like(request, reply_id):
    reply = get_object_or_404(
        ConversationReply.objects.select_for_update(of=('self',)), pk=reply_id,
        conversation__organization_id=request.user.organization_id,
    )
    liked = request.method == 'PUT'
    if liked:
        reply.liked_by.add(request.user)
    else:
        reply.liked_by.remove(request.user)
    return Response({'liked': liked, 'like_count': reply.liked_by.count()})
