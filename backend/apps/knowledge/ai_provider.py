"""Call the provider without returning its exceptions as generated text."""

import logging

import anthropic
from django.conf import settings

from . import ai_health
from .text_utils import usable_generated_text

logger = logging.getLogger(__name__)


class AIUnavailable(Exception):
    def __init__(self, message="AI insights are temporarily unavailable.", code="unavailable"):
        super().__init__(message)
        self.code = code


def require_workspace_ai(organization):
    if not organization.ai_processing_enabled:
        raise AIUnavailable("AI processing is disabled for this workspace.", "disabled")


def generate_text(prompt, max_tokens):
    api_key = (settings.ANTHROPIC_API_KEY or '').strip()
    if not api_key:
        raise AIUnavailable("AI is not configured for this deployment.", "unconfigured")
    try:
        client = anthropic.Anthropic(api_key=api_key, timeout=20.0, max_retries=1)
        response = client.messages.create(
            model="claude-haiku-4-5-20251001",
            max_tokens=max_tokens,
            messages=[{"role": "user", "content": prompt}],
        )
    except Exception as error:
        ai_health.record_failure(str(error))
        details = str(error).lower()
        logger.warning("AI provider request failed (%s)", type(error).__name__)
        if any(marker in details for marker in ('credit balance', 'billing', 'quota')):
            raise AIUnavailable("AI insights are unavailable because the provider’s credits are exhausted.", "billing") from None
        if isinstance(error, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
            raise AIUnavailable("The AI provider could not authorize this request.", "authorization") from None
        raise AIUnavailable() from None

    ai_health.record_success()
    result = usable_generated_text(''.join(block.text for block in response.content if block.type == 'text'))
    if not result:
        raise AIUnavailable("The AI provider returned an empty response.")
    return result
