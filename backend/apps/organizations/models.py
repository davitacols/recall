from django.db import models
from django.contrib.auth.models import AbstractUser
from django.core.validators import RegexValidator
from django.utils import timezone
import uuid

class Organization(models.Model):
    name = models.CharField(max_length=255, db_index=True)
    slug = models.SlugField(
        unique=True, 
        validators=[RegexValidator(r'^[a-z0-9-]+$', 'Only lowercase letters, numbers, and hyphens')]
    )
    created_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True, db_index=True)
    
    # Branding
    logo = models.ImageField(upload_to='org_logos/', blank=True, null=True)
    primary_color = models.CharField(max_length=7, default='#000000', help_text='Hex color code')
    
    # Subscription/limits for enterprise features
    max_users = models.PositiveIntegerField(default=50)
    ai_processing_enabled = models.BooleanField(default=True)
    decision_drafts_enabled_at = models.DateTimeField(null=True, blank=True)
    
    class Meta:
        db_table = 'organizations'
        indexes = [
            models.Index(fields=['slug', 'is_active']),
        ]
    
    def __str__(self):
        return self.name

class User(AbstractUser):
    ROLE_CHOICES = [
        ('admin', 'Admin'),
        ('manager', 'Manager'), 
        ('contributor', 'Contributor')
    ]
    EXPERIENCE_MODE_CHOICES = [
        ('simple', 'Simple'),
        ('standard', 'Standard'),
        ('advanced', 'Advanced'),
    ]
    
    organization = models.ForeignKey(
        Organization, 
        on_delete=models.CASCADE, 
        related_name='users',
        db_index=True
    )
    role = models.CharField(
        max_length=20, 
        choices=ROLE_CHOICES, 
        default='contributor',
        db_index=True
    )
    
    # Profile fields
    full_name = models.CharField(max_length=255, blank=True)
    avatar = models.ImageField(upload_to='avatars/', blank=True, null=True)
    avatar_url = models.URLField(blank=True)
    bio = models.TextField(blank=True)
    timezone = models.CharField(max_length=50, default='UTC')
    
    # Activity tracking
    last_active = models.DateTimeField(null=True, blank=True)
    
    # Notification settings
    email_notifications = models.BooleanField(default=True)
    mention_notifications = models.BooleanField(default=True)
    reply_notifications = models.BooleanField(default=True)
    decision_notifications = models.BooleanField(default=True)
    task_notifications = models.BooleanField(default=True)
    goal_notifications = models.BooleanField(default=True)
    meeting_notifications = models.BooleanField(default=True)
    digest_frequency = models.CharField(
        max_length=20,
        choices=[
            ('realtime', 'Real-time'),
            ('hourly', 'Hourly'),
            ('daily', 'Daily'),
            ('weekly', 'Weekly'),
            ('never', 'Never')
        ],
        # Real-time so each notification is emailed immediately via the synchronous
        # path. Digest frequencies remain available as an opt-in for batched email.
        default='realtime'
    )
    marketing_opt_in = models.BooleanField(default=False, db_index=True)
    marketing_opt_in_at = models.DateTimeField(null=True, blank=True)
    marketing_unsubscribed_at = models.DateTimeField(null=True, blank=True)
    marketing_unsubscribe_token = models.UUIDField(default=uuid.uuid4, unique=True, db_index=True)
    experience_mode = models.CharField(max_length=20, choices=EXPERIENCE_MODE_CHOICES, default='standard')
    
    # Onboarding progress
    onboarding_completed = models.BooleanField(default=False)
    first_conversation_created = models.BooleanField(default=False)
    first_teammate_invited = models.BooleanField(default=False)
    first_decision_made = models.BooleanField(default=False)
    
    class Meta:
        db_table = 'users'
        unique_together = ['username', 'organization']
        constraints = [
            models.UniqueConstraint(fields=['organization', 'email'], name='users_org_email_unique'),
        ]
        indexes = [
            models.Index(fields=['organization', 'role']),
            models.Index(fields=['organization', 'is_active']),
        ]
    
    def get_full_name(self):
        return self.full_name or f"{self.first_name} {self.last_name}".strip() or self.username
    
    @property
    def can_manage_decisions(self):
        return self.role in ['admin', 'manager']
    
    @property
    def can_approve_decisions(self):
        return self.role == 'admin'

class Invitation(models.Model):
    ROLE_CHOICES = [
        ('admin', 'Admin'),
        ('manager', 'Manager'),
        ('contributor', 'Contributor')
    ]
    
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='invitations')
    email = models.EmailField()
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='contributor')
    token = models.UUIDField(default=uuid.uuid4, unique=True)
    invited_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    is_accepted = models.BooleanField(default=False)
    
    class Meta:
        db_table = 'invitations'
        unique_together = ['organization', 'email']
    
    def save(self, *args, **kwargs):
        if not self.expires_at:
            self.expires_at = timezone.now() + timezone.timedelta(days=7)
        super().save(*args, **kwargs)
    
    def is_valid(self):
        if self.is_accepted:
            return False
        if timezone.now() > self.expires_at:
            return False
        return True


class PartnerInquiry(models.Model):
    PARTNER_TYPE_CHOICES = [
        ('agency', 'Agency'),
        ('fractional', 'Fractional Operator'),
        ('consultant', 'Consultant'),
        ('ecosystem', 'Ecosystem Team'),
    ]
    STATUS_CHOICES = [
        ('new', 'New'),
        ('reviewing', 'Reviewing'),
        ('contacted', 'Contacted'),
        ('qualified', 'Qualified'),
        ('archived', 'Archived'),
    ]

    submitted_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='partner_inquiries',
    )
    owner = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_partner_inquiries',
    )
    organization = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='partner_inquiries',
    )
    full_name = models.CharField(max_length=255)
    work_email = models.EmailField(db_index=True)
    company_name = models.CharField(max_length=255, db_index=True)
    role_title = models.CharField(max_length=255)
    website = models.URLField(blank=True)
    partner_type = models.CharField(max_length=40, choices=PARTNER_TYPE_CHOICES, db_index=True)
    service_summary = models.TextField()
    consent_to_contact = models.BooleanField(default=False)
    source = models.CharField(max_length=50, default='partners-page')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new', db_index=True)
    internal_notes = models.TextField(blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True, db_index=True)
    contacted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'partner_inquiries'
        ordering = ['-submitted_at']
        indexes = [
            models.Index(fields=['status', '-submitted_at']),
            models.Index(fields=['partner_type', '-submitted_at']),
        ]

    def __str__(self):
        return f"{self.company_name} partner inquiry ({self.full_name})"


class UserFeedback(models.Model):
    FEEDBACK_TYPE_CHOICES = [
        ('general', 'General Product Feedback'),
        ('bug', 'Bug Report'),
        ('feature', 'Feature Request'),
        ('docs', 'Documentation'),
        ('pricing', 'Pricing Or Upgrade'),
        ('support', 'Support Or Onboarding'),
        ('testimonial', 'Testimonial'),
    ]
    SENTIMENT_CHOICES = [
        ('positive', 'Positive'),
        ('neutral', 'Neutral'),
        ('friction', 'Needs Improvement'),
    ]
    STATUS_CHOICES = [
        ('new', 'New'),
        ('reviewing', 'Reviewing'),
        ('contacted', 'Contacted'),
        ('resolved', 'Resolved'),
        ('archived', 'Archived'),
    ]

    submitted_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='feedback_submissions',
    )
    owner = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_feedback_submissions',
    )
    organization = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='feedback_submissions',
    )
    full_name = models.CharField(max_length=255)
    email = models.EmailField(db_index=True)
    company_name = models.CharField(max_length=255, blank=True, db_index=True)
    role_title = models.CharField(max_length=255, blank=True)
    feedback_type = models.CharField(max_length=40, choices=FEEDBACK_TYPE_CHOICES, db_index=True)
    sentiment = models.CharField(max_length=20, choices=SENTIMENT_CHOICES, default='neutral', db_index=True)
    rating = models.PositiveSmallIntegerField(default=4)
    current_page = models.CharField(max_length=500, blank=True)
    message = models.TextField()
    consent_to_contact = models.BooleanField(default=False)
    source = models.CharField(max_length=50, default='feedback-page')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new', db_index=True)
    internal_notes = models.TextField(blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True, db_index=True)
    contacted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'user_feedback'
        ordering = ['-submitted_at']
        indexes = [
            models.Index(fields=['status', '-submitted_at']),
            models.Index(fields=['feedback_type', '-submitted_at']),
            models.Index(fields=['sentiment', '-submitted_at']),
        ]

    def __str__(self):
        return f"{self.full_name} feedback ({self.feedback_type})"


class SavedSearch(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='saved_searches')
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    query = models.CharField(max_length=255)
    filters = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        db_table = 'saved_searches'
        ordering = ['-created_at']

class SearchAnalytics(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    query = models.CharField(max_length=255)
    results_count = models.PositiveIntegerField()
    searched_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        db_table = 'search_analytics'
        ordering = ['-searched_at']


# Agent budgets — see budget_models.py for OrgAgentBudget + OrgAgentBudgetMonth.
# Imported here so Django's app registry discovers them for migrations.
from apps.organizations.budget_models import (  # noqa: E402,F401
    OrgAgentBudget,
    OrgAgentBudgetMonth,
)

# Outbound webhooks — see webhook_models.py.
from apps.organizations.webhook_models import (  # noqa: E402,F401
    WebhookSubscription,
    WebhookDelivery,
)
