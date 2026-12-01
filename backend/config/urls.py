from django.contrib import admin
from django.urls import include, path

admin.site.site_header = "MEMENTO OS Admin"
admin.site.site_title = "MEMENTO OS Admin"
admin.site.index_title = "Operations dashboard"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.domain.urls")),
]
