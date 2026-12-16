from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.contrib.auth.hashers import check_password, make_password
from django.conf import settings
from django.db import transaction
from django.db.models import Count
from django.db.models.functions import Lower
from django.utils import timezone
from datetime import timedelta
import logging
from .models import Organization, User
from .subscription_entitlements import (
    build_seat_limit_payload,
    get_or_create_subscription,
    get_subscription_seat_summary,
)
from apps.conversations.models import UserPreferences, Badge
from apps.notifications.models import Notification
from apps.users.auth_utils import check_rate_limit


logger = logging.getLogger(__name__)


def _normalize_role(role):
    if role == 'member':
        return 'contributor'
    return role


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def user_profile(request):
    """Get or update user profile"""
    user = request.user
    
    if request.method == 'GET':
        return Response({
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'full_name': user.full_name,
            'role': user.role,
            'bio': user.bio or '',
            'experience_mode': getattr(user, 'experience_mode', 'standard'),
            'avatar_url': user.avatar.url if user.avatar else None,
            'joined_at': user.date_joined,
            'last_login': user.last_login,
            'is_active': user.is_active,
            'organization': {
                'id': user.organization.id,
                'name': user.organization.name,
                'slug': user.organization.slug
            }
        })
    
    elif request.method == 'PUT':
        # Update allowed fields
        if 'full_name' in request.data:
            user.full_name = request.data['full_name']
        if 'bio' in request.data:
            user.bio = request.data['bio']
        if 'email' in request.data:
            # Check if email is already taken
            if User.objects.filter(email=request.data['email']).exclude(id=user.id).exists():
                return Response({'error': 'Email already in use'}, status=status.HTTP_400_BAD_REQUEST)
            user.email = request.data['email']
        if 'experience_mode' in request.data:
            requested_mode = str(request.data['experience_mode']).strip().lower()
            if requested_mode not in {'simple', 'standard', 'advanced'}:
                return Response({'error': 'experience_mode must be simple, standard, or advanced'}, status=status.HTTP_400_BAD_REQUEST)
            user.experience_mode = requested_mode
        
        user.save()
        
        return Response({
            'message': 'Profile updated successfully',
            'user': {
                'full_name': user.full_name,
                'email': user.email,
                'bio': user.bio,
                'experience_mode': getattr(user, 'experience_mode', 'standard'),
            }
        })


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def experience_settings(request):
    """Get or update user experience mode for simple/standard/advanced UI progression."""
    user = request.user
    if request.method == 'GET':
        return Response({
            'experience_mode': getattr(user, 'experience_mode', 'standard'),
            'recommended_home': '/business/tasks' if getattr(user, 'experience_mode', 'standard') == 'simple' else '/dashboard',
        })

    requested_mode = str(request.data.get('experience_mode', '')).strip().lower()
    if requested_mode not in {'simple', 'standard', 'advanced'}:
        return Response({'error': 'experience_mode must be simple, standard, or advanced'}, status=status.HTTP_400_BAD_REQUEST)
    user.experience_mode = requested_mode
    user.save(update_fields=['experience_mode'])
    return Response({
        'message': 'Experience mode updated',
        'experience_mode': requested_mode,
        'recommended_home': '/business/tasks' if requested_mode == 'simple' else '/dashboard',
    })

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_password(request):
    """Change user password"""
    user = request.user
    
    current_password = request.data.get('current_password')
    new_password = request.data.get('new_password')
    confirm_password = request.data.get('confirm_password')
    
    if not all([current_password, new_password, confirm_password]):
        return Response({'error': 'All fields are required'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Verify current password
    if not check_password(current_password, user.password):
        return Response({'error': 'Current password is incorrect'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Verify new passwords match
    if new_password != confirm_password:
        return Response({'error': 'New passwords do not match'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Validate password strength
    if len(new_password) < 8:
        return Response({'error': 'Password must be at least 8 characters'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Update password
    user.password = make_password(new_password)
    user.save()
    
    return Response({'message': 'Password changed successfully'})

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def user_stats(request):
    """Get user activity statistics"""
    user = request.user
    
    from apps.conversations.models import Conversation, ConversationReply
    from apps.decisions.models import Decision
    from datetime import timedelta
    
    week_ago = timezone.now() - timedelta(days=7)
    month_ago = timezone.now() - timedelta(days=30)
    
    stats = {
        'total_conversations': Conversation.objects.filter(author=user).count(),
        'total_replies': ConversationReply.objects.filter(author=user).count(),
        'total_decisions': Decision.objects.filter(decision_maker=user).count(),
        'this_week': {
            'conversations': Conversation.objects.filter(author=user, created_at__gte=week_ago).count(),
            'replies': ConversationReply.objects.filter(author=user, created_at__gte=week_ago).count(),
        },
        'this_month': {
            'conversations': Conversation.objects.filter(author=user, created_at__gte=month_ago).count(),
            'replies': ConversationReply.objects.filter(author=user, created_at__gte=month_ago).count(),
        },
        'badges_earned': Badge.objects.filter(user=user).count()
    }
    
    return Response(stats)

@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def notification_settings(request):
    """Get or update notification settings"""
    user = request.user
    
    if request.method == 'GET':
        return Response({
            'email_notifications': getattr(user, 'email_notifications', True),
            'mention_notifications': getattr(user, 'mention_notifications', True),
            'reply_notifications': getattr(user, 'reply_notifications', True),
            'decision_notifications': getattr(user, 'decision_notifications', True),
            'task_notifications': getattr(user, 'task_notifications', True),
            'goal_notifications': getattr(user, 'goal_notifications', True),
            'meeting_notifications': getattr(user, 'meeting_notifications', True),
            'workspace_activity_notifications': user.workspace_activity_notifications,
            'digest_frequency': user.digest_frequency,
            'marketing_opt_in': getattr(user, 'marketing_opt_in', False),
            'experience_mode': getattr(user, 'experience_mode', 'standard'),
        })
    
    elif request.method == 'PUT':
        update_fields = []
        for field in (
            'email_notifications', 'mention_notifications', 'reply_notifications',
            'decision_notifications', 'task_notifications', 'goal_notifications',
            'meeting_notifications', 'workspace_activity_notifications',
        ):
            if field in request.data:
                setattr(user, field, serializers.BooleanField().run_validation(request.data[field]))
                update_fields.append(field)
        if 'digest_frequency' in request.data:
            user.digest_frequency = serializers.ChoiceField(
                choices=User._meta.get_field('digest_frequency').choices,
            ).run_validation(request.data['digest_frequency'])
            update_fields.append('digest_frequency')
        if 'marketing_opt_in' in request.data:
            update_fields.extend(('marketing_opt_in', 'marketing_opt_in_at', 'marketing_unsubscribed_at'))
            wants_marketing = bool(request.data['marketing_opt_in'])
            if wants_marketing:
                user.marketing_opt_in = True
                if not user.marketing_opt_in_at:
                    user.marketing_opt_in_at = timezone.now()
                user.marketing_unsubscribed_at = None
            else:
                user.marketing_opt_in = False
                user.marketing_unsubscribed_at = timezone.now()
        if 'experience_mode' in request.data:
            requested_mode = str(request.data['experience_mode']).strip().lower()
            if requested_mode not in {'simple', 'standard', 'advanced'}:
                return Response({'error': 'experience_mode must be simple, standard, or advanced'}, status=status.HTTP_400_BAD_REQUEST)
            user.experience_mode = requested_mode
            update_fields.append('experience_mode')
        
        if update_fields:
            user.save(update_fields=update_fields)

        return Response({'message': 'Notification settings updated'})

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def organization_settings(request):
    """Get organization settings (admin only)"""
    user = request.user
    org = user.organization
    
    if user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    return Response({
        'id': org.id,
        'name': org.name,
        'slug': org.slug,
        'created_at': org.created_at,
        'total_users': org.users.count(),
        'active_users': org.users.filter(is_active=True).count(),
        'total_conversations': org.conversation_set.count(),
        'total_decisions': org.decision_set.count(),
        'settings': {
            'allow_public_signup': getattr(org, 'allow_public_signup', False),
            'require_approval': getattr(org, 'require_approval', True),
            'max_users': getattr(org, 'max_users', 100)
        }
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def email_duplicate_risk_report(request):
    """Report duplicate emails (case-insensitive) within the current organization."""
    user = request.user
    org = user.organization

    if user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    include_inactive_param = str(request.query_params.get('include_inactive', 'true')).strip().lower()
    include_inactive = include_inactive_param in {'1', 'true', 'yes', 'on'}

    users_qs = User.objects.filter(organization=org).exclude(email__isnull=True).exclude(email='')
    if not include_inactive:
        users_qs = users_qs.filter(is_active=True)

    duplicate_groups = (
        users_qs
        .annotate(email_norm=Lower('email'))
        .values('email_norm')
        .annotate(count=Count('id'))
        .filter(count__gt=1)
        .order_by('email_norm')
    )

    groups = []
    total_affected_users = 0
    for group in duplicate_groups:
        email_norm = group['email_norm']
        members = list(
            users_qs
            .filter(email__iexact=email_norm)
            .order_by('-is_active', '-last_login', 'id')
            .values('id', 'username', 'email', 'is_active', 'role', 'last_login', 'date_joined')
        )
        total_affected_users += len(members)
        groups.append({
            'email_normalized': email_norm,
            'count': group['count'],
            'users': members,
        })

    return Response({
        'organization': {
            'id': org.id,
            'slug': org.slug,
            'name': org.name,
        },
        'filters': {
            'include_inactive': include_inactive,
        },
        'summary': {
            'duplicate_groups': len(groups),
            'affected_users': total_affected_users,
        },
        'groups': groups,
    })

@api_view(['PUT'])
@permission_classes([IsAuthenticated])
def update_organization(request):
    """Update organization settings (admin only)"""
    user = request.user
    org = user.organization
    
    if user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    updated_fields = []
    if 'name' in request.data:
        org.name = request.data['name']
        updated_fields.append('name')
    if 'description' in request.data:
        org.description = request.data['description']
        updated_fields.append('description')
    if 'primary_color' in request.data:
        org.primary_color = request.data['primary_color']
        updated_fields.append('branding')
    if 'logo' in request.FILES:
        org.logo = request.FILES['logo']
        updated_fields.append('branding')
    
    org.save()
    
    # Notify all organization members
    if updated_fields:
        from apps.notifications.utils import create_notification
        org_users = User.objects.filter(organization=org, is_active=True).exclude(id=user.id)
        
        for member in org_users:
            create_notification(
                user=member,
                notification_type='organization_update',
                title='Organization settings updated',
                message=f'{user.full_name or user.username} updated the organization settings.',
                link='/'
            )
    
    return Response({'message': 'Organization updated', 'name': org.name})

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def organization_members(request):
    """Get organization members"""
    org = request.user.organization
    
    if not org:
        return Response([], status=status.HTTP_200_OK)
    
    include_inactive = str(request.query_params.get('include_inactive', '')).lower() in ['1', 'true', 'yes']
    members_qs = User.objects.filter(organization=org)
    if not include_inactive:
        members_qs = members_qs.filter(is_active=True)
    members = members_qs.order_by('full_name')
    
    members_data = []
    for member in members:
        display_name = member.full_name or member.get_full_name() or member.username
        members_data.append({
            'id': member.id,
            'username': member.username,
            'full_name': display_name,
            'email': member.email,
            'role': member.role,
            'joined_at': member.date_joined,
            'last_login': member.last_login,
            'is_active': member.is_active,
            'avatar_url': member.avatar.url if member.avatar else None
        })
    
    return Response(members_data)

@api_view(['PUT'])
@permission_classes([IsAuthenticated])
def update_member_role(request, user_id):
    """Update member role (admin only)"""
    if request.user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    try:
        member = User.objects.get(id=user_id, organization=request.user.organization)
        
        new_role = request.data.get('role')
        if new_role not in ['admin', 'manager', 'contributor']:
            return Response({'error': 'Invalid role'}, status=status.HTTP_400_BAD_REQUEST)
        
        member.role = new_role
        member.save()
        
        return Response({'message': 'Role updated', 'role': new_role})
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def remove_member(request, user_id):
    """Remove member from organization (admin only)"""
    if request.user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    if request.user.id == user_id:
        return Response({'error': 'Cannot remove yourself'}, status=status.HTTP_400_BAD_REQUEST)
    
    try:
        member = User.objects.get(id=user_id, organization=request.user.organization)
        member_name = member.full_name or member.username
        member.is_active = False
        member.save()
        
        return Response({'message': f'{member_name} removed successfully'})
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def invite_member(request):
    """Invite new member (admin only)"""
    if request.user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    auth_limits = getattr(settings, 'AUTH_RATE_LIMITS', {}) or {}
    invite_cfg = auth_limits.get('invite_send', {}) if isinstance(auth_limits, dict) else {}
    invite_limit = int(invite_cfg.get('limit', 20))
    invite_window = int(invite_cfg.get('window', 3600))
    if not check_rate_limit(
        f"settings_invite_member:{request.user.id}",
        action='settings_invite_member',
        limit=invite_limit,
        window=invite_window,
    ):
        logger.warning(
            "rate_limit_blocked endpoint=settings_invite_member subject=%s org=%s",
            request.user.id,
            request.user.organization_id,
        )
        return Response({'error': 'Too many invite attempts. Try again later.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    
    email = (request.data.get('email') or '').strip().lower()
    role = _normalize_role(request.data.get('role', 'contributor'))
    
    if not email:
        return Response({'error': 'Email required'}, status=status.HTTP_400_BAD_REQUEST)
    if role not in ['admin', 'manager', 'contributor']:
        return Response({'error': 'Invalid role'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Allow same email across different organizations; block only if active in this org.
    existing_user = User.objects.filter(
        email__iexact=email,
        organization=request.user.organization
    ).first()
    if existing_user and existing_user.is_active:
        return Response(
            {'error': 'User already exists in this organization'},
            status=status.HTTP_400_BAD_REQUEST
        )

    subscription = get_or_create_subscription(request.user.organization)
    seat_summary = get_subscription_seat_summary(
        subscription,
        pending_invite_email_to_ignore=email,
    )
    if not seat_summary['can_add_user']:
        return Response(
            build_seat_limit_payload(
                subscription,
                seat_summary=seat_summary,
                requested_seats=seat_summary['reserved_seats'] + 1,
            ),
            status=status.HTTP_402_PAYMENT_REQUIRED,
        )
    
    from apps.organizations.models import Invitation
    
    # Get or create invitation
    expires_at = timezone.now() + timedelta(days=7)
    invitation, created = Invitation.objects.get_or_create(
        organization=request.user.organization,
        email=email,
        is_accepted=False,
        defaults={
            'role': role,
            'invited_by': request.user,
            'expires_at': expires_at
        }
    )
    
    # Update role and expiration if invitation already exists
    if not created:
        invitation.role = role
        invitation.expires_at = expires_at
        invitation.save()
    
    email_sent = False
    invite_link = f"{settings.FRONTEND_URL}/invite/{invitation.token}"

    # Send invitation email when configured; still return link even if sending fails.
    try:
        from apps.notifications.email_service import send_invitation_email

        email_sent = send_invitation_email(email, invitation.token, request.user)
    except Exception:
        email_sent = False

    return Response({
        'message': 'Invitation created',
        'invitation_id': invitation.id,
        'email': email,
        'invite_link': invite_link,
        'email_sent': email_sent,
        'seat_summary': seat_summary,
    }, status=status.HTTP_201_CREATED)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def api_keys(request):
    """Get user API keys"""
    # Placeholder for API key management
    return Response({
        'keys': [],
        'message': 'API key management coming soon'
    })

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_api_key(request):
    """Generate new API key"""
    import secrets
    
    key = secrets.token_urlsafe(32)
    
    # TODO: Store API key in database
    
    return Response({
        'key': key,
        'created_at': timezone.now(),
        'message': 'Save this key securely. It will not be shown again.'
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_data(request):
    """Export user data"""
    user = request.user
    
    from apps.conversations.models import Conversation, ConversationReply
    from apps.decisions.models import Decision
    
    data = {
        'user': {
            'username': user.username,
            'email': user.email,
            'full_name': user.full_name,
            'joined_at': user.date_joined.isoformat()
        },
        'conversations': list(Conversation.objects.filter(author=user).values(
            'id', 'title', 'content', 'post_type', 'created_at'
        )),
        'replies': list(ConversationReply.objects.filter(author=user).values(
            'id', 'content', 'created_at'
        )),
        'decisions': list(Decision.objects.filter(decision_maker=user).values(
            'id', 'title', 'description', 'status', 'created_at'
        ))
    }
    
    return Response(data)

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_account(request):
    """Delete user account"""
    user = request.user
    
    password = request.data.get('password')
    confirm = request.data.get('confirm')
    
    if not password or confirm != 'DELETE':
        return Response({'error': 'Password and confirmation required'}, status=status.HTTP_400_BAD_REQUEST)
    
    if not check_password(password, user.password):
        return Response({'error': 'Incorrect password'}, status=status.HTTP_400_BAD_REQUEST)
    
    # Soft delete
    user.is_active = False
    user.email = f"deleted_{user.id}@deleted.com"
    user.save()
    
    return Response({'message': 'Account deleted'})

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def activity_log(request):
    """Get user activity log"""
    from apps.organizations.models import ActivityLog
    
    logs = ActivityLog.objects.filter(
        actor=request.user
    ).order_by('-created_at')[:50]
    
    logs_data = []
    for log in logs:
        logs_data.append({
            'id': log.id,
            'action_type': log.action_type,
            'title': log.title,
            'created_at': log.created_at,
            'details': log.details
        })
    
    return Response(logs_data)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def security_log(request):
    """Get security events"""
    # Placeholder for security logging
    return Response({
        'events': [
            {
                'type': 'login',
                'timestamp': request.user.last_login,
                'ip_address': request.META.get('REMOTE_ADDR'),
                'user_agent': request.META.get('HTTP_USER_AGENT')
            }
        ]
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_invitation_link(request):
    """Get invitation link for a specific invitation"""
    if request.user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    invitation_id = request.query_params.get('invitation_id')
    if not invitation_id:
        return Response({'error': 'invitation_id required'}, status=status.HTTP_400_BAD_REQUEST)
    
    from apps.organizations.models import Invitation
    from django.conf import settings
    
    try:
        invitation = Invitation.objects.get(id=invitation_id, organization=request.user.organization)
        return Response({
            'invitation_link': f"{settings.FRONTEND_URL}/invite/{invitation.token}"
        })
    except Invitation.DoesNotExist:
        return Response({'error': 'Invitation not found'}, status=status.HTTP_404_NOT_FOUND)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_invitation_links(request):
    """Get all pending invitation links (admin only)"""
    if request.user.role != 'admin':
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
    
    from apps.organizations.models import Invitation
    from django.conf import settings
    
    invitations = Invitation.objects.filter(
        organization=request.user.organization,
        is_accepted=False
    ).order_by('-created_at')
    
    links = []
    for inv in invitations:
        links.append({
            'id': inv.id,
            'email': inv.email,
            'role': _normalize_role(inv.role),
            'link': f"{settings.FRONTEND_URL}/invite/{inv.token}",
            'created_at': inv.created_at,
            'expires_at': inv.expires_at
        })
    
    return Response(links)
