from tempfile import TemporaryDirectory

from django.test import SimpleTestCase, override_settings

from apps.organizations.models import User
from .serializers import UserSerializer


class ConversationAvatarTests(SimpleTestCase):
    def test_author_uses_alternate_photo_if_uploaded_file_is_missing(self):
        with TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            user = User(
                username='reply-author',
                avatar='avatars/missing.png',
                avatar_url='https://example.com/avatar.png',
            )
            self.assertEqual(UserSerializer(user).data['avatar'], user.avatar_url)
            user.avatar_url = ''
            self.assertIsNone(UserSerializer(user).data['avatar'])
