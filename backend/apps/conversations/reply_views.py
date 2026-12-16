from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response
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
