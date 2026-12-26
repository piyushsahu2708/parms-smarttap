from django.contrib import admin
from django.urls import include, path
from rest_framework_simplejwt.views import TokenRefreshView
from core.views import EmailOrUsernameLoginView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/token/', EmailOrUsernameLoginView.as_view(), name='token_obtain_pair'),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('api/', include('core.urls')),
]
