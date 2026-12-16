from celery import shared_task

from apps.knowledge.ai_provider import AIUnavailable, require_workspace_ai
from apps.knowledge.text_utils import usable_generated_text

from .ai_processor import AIProcessor
from .models import Conversation


@shared_task
def process_conversation_ai(conversation_id):
    conversation = Conversation.objects.select_related('organization').filter(pk=conversation_id).first()
    if conversation is None:
        return

    try:
        require_workspace_ai(conversation.organization)
        processor = AIProcessor()
        summary = usable_generated_text(processor.generate_summary(conversation.content))
        if not summary:
            raise AIUnavailable("The AI provider returned no usable summary.")
        action_items = processor.extract_action_items(conversation.content)
        keywords = processor.extract_keywords(conversation.content)
    except AIUnavailable as error:
        updates = {'ai_processing_error': str(error)}
        if conversation.ai_summary and not usable_generated_text(conversation.ai_summary):
            updates.update(ai_summary='', ai_processed=False)
        Conversation.objects.filter(pk=conversation_id, content=conversation.content).update(**updates)
        return

    Conversation.objects.filter(pk=conversation_id, content=conversation.content).update(
        ai_summary=summary,
        ai_action_items=action_items,
        ai_keywords=keywords,
        ai_processed=True,
        ai_processing_error='',
    )
    return f"Processed conversation {conversation_id}"
