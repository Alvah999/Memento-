from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.accounts.models import User
from apps.domain.models import (
    Approval,
    Attachment,
    Brand,
    BrandMember,
    ChecklistItem,
    ClientBrand,
    Conversation,
    Department,
    EmployeeProfile,
    Holiday,
    LedgerEntry,
    Membership,
    Message,
    Notification,
    Organization,
    Project,
    ProjectFinance,
    ProjectMember,
    Task,
    Team,
)

PASSWORD = "MementoDemo12"


def user(email, first, last, phone=""):
    row, created = User.objects.get_or_create(email=email, defaults={"first_name": first, "last_name": last, "phone": phone, "email_verified": True})
    if created:
        row.set_password(PASSWORD)
        row.save()
    return row


class Command(BaseCommand):
    help = "Seed MEMENTO VIVERE demo workspace"

    def handle(self, *args, **options):
        if Organization.objects.filter(slug="memento").exists():
            self.stdout.write("Demo data already exists.")
            return
        org = Organization.objects.create(
            name="MEMENTO VIVERE",
            slug="memento",
            email="hello@memento.mn",
            phone="7700-1919",
            address="Сүхбаатар дүүрэг, Улаанбаатар",
            website="https://memento.mn",
        )
        admin = user("admin@memento.mn", "Сарангэрэл", "Бат", "99110001")
        ceo = user("ceo@memento.mn", "Тэмүүлэн", "Ган", "99110002")
        manager = user("manager@memento.mn", "Анударь", "Очир", "99110003")
        nomin = user("nomin@memento.mn", "Номин", "Эрдэнэ", "99110004")
        bate = user("baterdene@memento.mn", "Бат-Эрдэнэ", "Сүх", "99110005")
        client = user("client@memento.mn", "Энхтуяа", "Дорж", "88112233")
        roles = {
            admin: "super_admin",
            ceo: "ceo",
            manager: "manager",
            nomin: "employee",
            bate: "employee",
            client: "client",
        }
        for person, role in roles.items():
            Membership.objects.create(user=person, organization=org, role=role, status="active")
        creative = Department.objects.create(organization=org, name="Бүтээл")
        strategy = Department.objects.create(organization=org, name="Стратеги")
        profiles = [
            (admin, "Системийн админ", creative, "full_time"),
            (ceo, "Захирал", strategy, "full_time"),
            (manager, "Брэнд менежер", strategy, "full_time"),
            (nomin, "Арт директор", creative, "full_time"),
            (bate, "Контент бичигч", creative, "contract"),
        ]
        for person, position, department, employment in profiles:
            EmployeeProfile.objects.create(
                user=person,
                organization=org,
                position=position,
                department=department,
                employment_type=employment,
                weekly_hours=40,
                hire_date=timezone.localdate() - timedelta(days=400),
                skills="Кампанит ажил, визуал",
            )
        design = Team.objects.create(organization=org, department=creative, name="Дизайн", lead=nomin)
        design.members.add(nomin, manager)
        content = Team.objects.create(organization=org, department=creative, name="Контент", lead=bate)
        content.members.add(bate, nomin)

        salhi = Brand.objects.create(
            organization=org, name="VENTURA", client_name="Ventura LLC", contact_email="client@memento.mn",
            contact_phone="88112233", primary_manager=manager, status="active", color="#7148D8",
            description="Орчин үеийн ноолууран цуглуулга.", created_by=admin,
        )
        sukh = Brand.objects.create(
            organization=org, name="MOGUL+", client_name="Mogul Plus", contact_email="hello@mogul.mn",
            contact_phone="70101010", primary_manager=ceo, status="active", color="#5B3BB5",
            description="Зочид буудлын улирлын харилцаа.", created_by=admin,
        )
        tenger = Brand.objects.create(
            organization=org, name="MOGUL", client_name="Mogul LLC", contact_email="fly@mogul.mn",
            contact_phone="75000000", primary_manager=manager, status="paused", color="#9B7FE8",
            description="Дотоод аяллын багц. Түр зогссон.", created_by=admin,
        )
        blush = Brand.objects.create(
            organization=org, name="BLUSH", client_name="Blush Studio", contact_email="hello@blush.mn",
            contact_phone="99112200", primary_manager=manager, status="active", color="#C4A8FF",
            description="Гоо сайхны брэнд.", created_by=admin,
        )
        virtu = Brand.objects.create(
            organization=org, name="VIRTU", client_name="Virtu Group", contact_email="team@virtu.mn",
            contact_phone="77001122", primary_manager=ceo, status="active", color="#3D2A8C",
            description="Дижитал бүтээгдэхүүн.", created_by=admin,
        )
        for brand, members in ((salhi, [manager, nomin, bate]), (sukh, [ceo]), (tenger, [manager]), (blush, [manager, nomin]), (virtu, [ceo, bate])):
            for member in members:
                BrandMember.objects.get_or_create(brand=brand, user=member, defaults={"responsibility": "Баг"})
        ClientBrand.objects.create(brand=salhi, user=client)

        today = timezone.localdate()
        campaign = self.project(org, salhi, "Хаврын кампанит ажил", manager, admin, "in_progress", today - timedelta(days=20), today + timedelta(days=30), "medium", nomin, bate)
        logo = self.project(org, salhi, "Лого шинэчлэл", manager, admin, "done", today - timedelta(days=80), today - timedelta(days=10), "high", nomin)
        menu = self.project(org, sukh, "Өвлийн меню", ceo, admin, "in_progress", today - timedelta(days=5), today + timedelta(days=40), "low", ceo)
        ProjectFinance.objects.create(project=campaign, contract_amount=Decimal("1000000"))
        ProjectFinance.objects.create(project=logo, contract_amount=Decimal("500000"))
        ProjectFinance.objects.create(project=menu, contract_amount=Decimal("800000"))
        LedgerEntry.objects.create(project=campaign, kind="payment", amount=Decimal("600000"), happened_on=today - timedelta(days=10), note="Урьдчилгаа", created_by=manager)
        LedgerEntry.objects.create(project=campaign, kind="expense", amount=Decimal("300000"), happened_on=today - timedelta(days=6), category="Продакшн", note="Зураг авалт", created_by=manager)
        LedgerEntry.objects.create(project=logo, kind="payment", amount=Decimal("500000"), happened_on=today - timedelta(days=12), note="Бүрэн төлөлт", created_by=manager)
        LedgerEntry.objects.create(project=logo, kind="expense", amount=Decimal("120000"), happened_on=today - timedelta(days=20), category="Дизайн", note="Гадаад фонт", created_by=manager)

        visual = self.task(campaign, "Key visual", nomin, admin, "in_progress", today + timedelta(days=4), "high", "12")
        ChecklistItem.objects.create(task=visual, title="Найруулга батлах", is_done=True)
        ChecklistItem.objects.create(task=visual, title="Өнгөний хувилбар", is_done=False)
        Task.objects.create(project=campaign, parent=visual, title="Эх ноорог", status="done", priority="medium", due_date=today + timedelta(days=1), estimated_hours=Decimal("4"), primary_assignee=nomin, created_by=admin)
        copy = self.task(campaign, "Манифест копи", bate, admin, "todo", today + timedelta(days=6), "medium", "8")
        social = self.task(campaign, "Сошиал зургийн багц", nomin, admin, "in_review", today + timedelta(days=2), "urgent", "10")
        Approval.objects.create(task=social, requested_by=nomin, comment="Эхний 6 кадр бэлэн.")
        revision = self.task(campaign, "Багцын санал", nomin, admin, "revision", today - timedelta(days=1), "high", "6")
        Approval.objects.create(task=revision, status="revision", reason="Үнийн бүлгийг илүү тодорхой болгоно уу.", requested_by=nomin, decided_by=manager, decided_at=timezone.now())
        self.task(campaign, "Тайлангийн слайд", nomin, admin, "done", today - timedelta(days=2), "low", "5", done=True)
        self.task(logo, "Тэмдэгт систем", nomin, admin, "done", today - timedelta(days=15), "high", "16", done=True)
        self.task(menu, "Street food зураг", ceo, admin, "todo", today + timedelta(days=12), "medium", "8")

        lookbook = Attachment.objects.create(
            organization=org, brand=salhi, project=campaign, name="Lookbook v2", kind="link",
            external_url="https://example.com/salhi-lookbook", uploaded_by=nomin, description="Харилцагчид хуваалцсан хувилбар",
        )
        lookbook.shared_with.add(client)
        Attachment.objects.create(
            organization=org, brand=salhi, project=campaign, name="Дотоод бриф", kind="link",
            external_url="https://example.com/internal-brief", uploaded_by=manager, description="Дотоод материал",
        )
        chat = campaign.conversation
        Message.objects.create(conversation=chat, sender=manager, body="Key visual-ын өнгөний хувилбарыг өнөөдөр харна.")
        Message.objects.create(conversation=chat, sender=nomin, body="Нэг хувилбар бэлэн. Checklist-ийн сүүлийг хааж хяналтад өгнө.")
        Message.objects.create(conversation=chat, sender=bate, body="Манифестын эхний догол мөрийг чатаар хаялаа.")
        when = timezone.now() + timedelta(days=1)
        from apps.domain.models import CalendarEvent
        CalendarEvent.objects.create(
            organization=org, project=campaign, title="Дотоод хяналтын уулзалт",
            starts_at=when.replace(hour=10, minute=0, second=0, microsecond=0),
            ends_at=when.replace(hour=11, minute=0, second=0, microsecond=0),
            organizer=manager,
        )
        Holiday.objects.create(organization=org, date=today.replace(month=1, day=1), name="Шинэ жил")
        Notification.objects.create(recipient=nomin, kind="approval", message="«Багцын санал» засварт буцлаа.", url=f"/tasks?task={revision.id}")
        Notification.objects.create(recipient=manager, kind="approval", message="«Сошиал зургийн багц» хяналтад ирлээ.", url="/approvals")
        self.stdout.write(self.style.SUCCESS(f"Seeded MEMENTO VIVERE. Password: {PASSWORD}"))

    def project(self, org, brand, name, manager, creator, status, start, due, priority, *members):
        project = Project.objects.create(
            organization=org, brand=brand, name=name, status=status, priority=priority,
            start_date=start, due_date=due, primary_manager=manager, created_by=creator,
            description=f"{brand.name} — {name}",
            completed_at=timezone.now() if status == "done" else None,
        )
        Conversation.objects.create(project=project)
        seen = set()
        for member in (manager, *members):
            if member.id in seen:
                continue
            seen.add(member.id)
            ProjectMember.objects.create(project=project, user=member, project_role="manager" if member == manager else "member")
        return project

    def task(self, project, title, assignee, creator, status, due, priority, hours, done=False):
        return Task.objects.create(
            project=project, title=title, status=status, priority=priority, due_date=due,
            start_date=project.start_date, estimated_hours=Decimal(hours), primary_assignee=assignee,
            created_by=creator, completed_at=timezone.now() if done else None,
            description=f"{title} — {project.name}",
        )
