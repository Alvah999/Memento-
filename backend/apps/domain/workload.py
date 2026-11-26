"""Workload & overlap aggregation (Proposed v1.1).

Computes from existing Projects/Tasks/assignees/capacity — no duplicated business records.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Iterable

from django.db.models import Q
from django.utils import timezone

from .access import INTERNAL, membership_for, project_detail_qs, require_roles
from .models import EmployeeProfile, Membership, Project, Task

CANCELLED = {"cancelled", "canceled"}
ACTIVE_PROJECT = {"planned", "in_progress", "in_review", "paused"}
ACTIVE_TASK = {"todo", "in_progress", "in_review", "revision"}


def _local_today() -> date:
    return timezone.localdate()


def _parse_date(value: str | None, fallback: date) -> date:
    if not value:
        return fallback
    return date.fromisoformat(value[:10])


def _period_bounds(granularity: str, anchor: date) -> tuple[date, date, list[date]]:
    if granularity == "day":
        start = anchor.replace(day=1)
        if start.month == 12:
            end = date(start.year + 1, 1, 1) - timedelta(days=1)
        else:
            end = date(start.year, start.month + 1, 1) - timedelta(days=1)
        columns = [start + timedelta(days=i) for i in range((end - start).days + 1)]
        return start, end, columns
    if granularity == "week":
        monday = anchor - timedelta(days=(anchor.weekday()))
        start = monday - timedelta(weeks=3)
        columns = [start + timedelta(weeks=i) for i in range(8)]
        end = columns[-1] + timedelta(days=6)
        return start, end, columns
    if granularity == "year":
        start = date(anchor.year - 2, 1, 1)
        columns = [date(y, 1, 1) for y in range(anchor.year - 2, anchor.year + 2)]
        end = date(columns[-1].year, 12, 31)
        return start, end, columns
    # month
    start = date(anchor.year, 1, 1)
    columns = [date(anchor.year, m, 1) for m in range(1, 13)]
    end = date(anchor.year, 12, 31)
    return start, end, columns


def _bucket_key(granularity: str, day: date, columns: list[date]) -> date | None:
    if granularity == "day":
        return day if day in set(columns) else None
    if granularity == "week":
        monday = day - timedelta(days=day.weekday())
        return monday if monday in set(columns) else None
    if granularity == "year":
        key = date(day.year, 1, 1)
        return key if key in set(columns) else None
    key = date(day.year, day.month, 1)
    return key if key in set(columns) else None


def _bucket_end(granularity: str, key: date) -> date:
    if granularity == "day":
        return key
    if granularity == "week":
        return key + timedelta(days=6)
    if granularity == "year":
        return date(key.year, 12, 31)
    if key.month == 12:
        return date(key.year + 1, 1, 1) - timedelta(days=1)
    return date(key.year, key.month + 1, 1) - timedelta(days=1)


def _intervals_overlap(a_start: date, a_end: date, b_start: date, b_end: date) -> bool:
    return a_start <= b_end and b_start <= a_end


def _task_window(task: Task) -> tuple[date, date]:
    start = task.start_date or task.due_date
    end = task.due_date or start
    if end < start:
        start, end = end, start
    return start, end


def _project_window(project: Project) -> tuple[date, date]:
    start, end = project.start_date, project.due_date
    if end < start:
        start, end = end, start
    return start, end


def _scoped_people(membership):
    profiles = EmployeeProfile.objects.filter(organization=membership.organization).select_related("user", "department")
    if membership.role == "employee":
        profiles = profiles.filter(user=membership.user)
    return list(profiles)


def _scoped_tasks(membership):
    projects = project_detail_qs(membership)
    return (
        Task.objects.filter(project__in=projects, parent__isnull=True, archived=False)
        .exclude(status__in=CANCELLED)
        .select_related("project__brand", "primary_assignee")
        .prefetch_related("contributors__user")
    )


def _assignees(task: Task) -> set:
    users = {task.primary_assignee_id}
    for row in task.contributors.all():
        users.add(row.user_id)
    return users


def build_workload(membership, *, granularity="month", anchor: date | None = None, brand: str | None = None, person_id: str | None = None):
    require_roles(membership, INTERNAL)
    today = _local_today()
    anchor = anchor or today
    granularity = granularity if granularity in {"day", "week", "month", "year"} else "month"
    start, end, columns = _period_bounds(granularity, anchor)

    people = _scoped_people(membership)
    if person_id:
        people = [p for p in people if str(p.user_id) == person_id]

    tasks = list(_scoped_tasks(membership))
    if brand:
        brand_l = brand.strip().lower()
        tasks = [t for t in tasks if t.project.brand.name.lower() == brand_l]

    # Exclude cancelled/archived projects via task.project status
    tasks = [t for t in tasks if t.project.status not in CANCELLED and not t.project.archived]

    undated: list[dict] = []
    # person -> bucket -> {project_ids, task_ids, effort}
    matrix: dict = defaultdict(lambda: defaultdict(lambda: {"project_ids": set(), "task_ids": set(), "effort": Decimal("0"), "flags": set()}))
    person_tasks: dict = defaultdict(list)

    for task in tasks:
        if task.status == "done" or task.status not in ACTIVE_TASK:
            continue
        start_d, end_d = _task_window(task)
        cursor = max(start_d, start)
        last = min(end_d, end)
        if cursor > last:
            continue
        for user_id in _assignees(task):
            person_tasks[user_id].append(task)
            day = cursor
            while day <= last:
                key = _bucket_key(granularity, day, columns)
                if key is not None:
                    cell = matrix[user_id][key]
                    first_in_bucket = task.id not in cell["task_ids"]
                    cell["project_ids"].add(task.project_id)
                    cell["task_ids"].add(task.id)
                    if first_in_bucket:
                        if task.estimated_hours and task.estimated_hours > 0:
                            cell["effort"] += task.estimated_hours
                        else:
                            cell["flags"].add("unknown_effort")
                    if task.start_date is None:
                        cell["flags"].add("deadline_coincidence")
                day += timedelta(days=1)

    # Overlaps per person within the selected period only
    conflicts = []
    for profile in people:
        uid = profile.user_id
        assigned = [t for t in person_tasks.get(uid, []) if t.status in ACTIVE_TASK]
        for i, a in enumerate(assigned):
            a_s, a_e = _task_window(a)
            for b in assigned[i + 1 :]:
                b_s, b_e = _task_window(b)
                if not _intervals_overlap(a_s, a_e, b_s, b_e):
                    continue
                cursor = max(a_s, b_s, start)
                last = min(a_e, b_e, end)
                if cursor > last:
                    continue
                kind = "deadline_coincidence" if a.start_date is None or b.start_date is None else "task_concurrency"
                day = cursor
                while day <= last:
                    key = _bucket_key(granularity, day, columns)
                    if key is not None:
                        matrix[uid][key]["flags"].add(kind)
                        matrix[uid][key]["flags"].add("conflict")
                    day += timedelta(days=1)
                conflicts.append(
                    {
                        "kind": kind,
                        "person_id": str(uid),
                        "left": {"id": str(a.id), "title": a.title, "project": a.project.name, "start": a_s.isoformat(), "end": a_e.isoformat()},
                        "right": {"id": str(b.id), "title": b.title, "project": b.project.name, "start": b_s.isoformat(), "end": b_e.isoformat()},
                    }
                )
        project_windows: dict = {}
        for task in assigned:
            pid = task.project_id
            p_s, p_e = _project_window(task.project)
            if pid not in project_windows:
                project_windows[pid] = [p_s, p_e, task.project]
            else:
                project_windows[pid][0] = min(project_windows[pid][0], p_s)
                project_windows[pid][1] = max(project_windows[pid][1], p_e)
        project_items = list(project_windows.items())
        for i, (pid_a, (a_s, a_e, proj_a)) in enumerate(project_items):
            for pid_b, (b_s, b_e, proj_b) in project_items[i + 1 :]:
                if not _intervals_overlap(a_s, a_e, b_s, b_e):
                    continue
                cursor = max(a_s, b_s, start)
                last = min(a_e, b_e, end)
                if cursor > last:
                    continue
                day = cursor
                while day <= last:
                    key = _bucket_key(granularity, day, columns)
                    if key is not None:
                        matrix[uid][key]["flags"].add("project_concurrency")
                        matrix[uid][key]["flags"].add("conflict")
                    day += timedelta(days=1)
                conflicts.append(
                    {
                        "kind": "project_concurrency",
                        "person_id": str(uid),
                        "left": {"id": str(proj_a.id), "title": proj_a.name, "project": proj_a.name, "start": a_s.isoformat(), "end": a_e.isoformat()},
                        "right": {"id": str(proj_b.id), "title": proj_b.name, "project": proj_b.name, "start": b_s.isoformat(), "end": b_e.isoformat()},
                    }
                )
    rows = []
    conflict_people = 0
    overload_people = 0
    for profile in people:
        uid = profile.user_id
        cells = []
        person_conflict = False
        person_overload = False
        # period totals use distinct IDs across whole range (not sum of daily)
        all_projects = set()
        all_tasks = set()
        hours_by_task = {task.id: task.estimated_hours for task in person_tasks.get(uid, []) if task.status in ACTIVE_TASK}
        for col in columns:
            cell = matrix[uid][col]
            all_projects |= cell["project_ids"]
            all_tasks |= cell["task_ids"]
            capacity = profile.weekly_hours or None
            missing = capacity is None or "unknown_effort" in cell["flags"]
            # scale capacity roughly by granularity slice
            if not cell["task_ids"]:
                percent = None if capacity is None else 0
            elif missing:
                percent = None
            elif granularity == "day":
                day_cap = Decimal(capacity) / Decimal("5")
                percent = None if day_cap == 0 else round(float(cell["effort"] * 100 / day_cap))
            elif granularity == "week":
                percent = None if capacity == 0 else round(float(cell["effort"] * 100 / capacity))
            elif granularity == "month":
                month_cap = Decimal(capacity) * Decimal("4")
                percent = None if month_cap == 0 else round(float(cell["effort"] * 100 / month_cap))
            else:
                year_cap = Decimal(capacity) * Decimal("52")
                percent = None if year_cap == 0 else round(float(cell["effort"] * 100 / year_cap))
            flags = sorted(cell["flags"])
            if percent is not None and percent > 100:
                flags = sorted(set(flags) | {"capacity_overload"})
                person_overload = True
            if "conflict" in flags:
                person_conflict = True
            density = min(1.0, (len(cell["task_ids"]) / 6.0) + (len(cell["project_ids"]) / 8.0))
            cells.append(
                {
                    "key": col.isoformat(),
                    "projects": len(cell["project_ids"]),
                    "tasks": len(cell["task_ids"]),
                    "effort_hours": str(cell["effort"]),
                    "workload_percent": percent,
                    "density": round(density, 2),
                    "flags": flags,
                }
            )
        if person_conflict:
            conflict_people += 1
        if person_overload:
            overload_people += 1
        effort = sum((hours_by_task.get(task_id) or Decimal("0") for task_id in all_tasks), Decimal("0"))
        missing_effort = any((hours_by_task.get(task_id) or Decimal("0")) <= 0 for task_id in all_tasks)
        # summary percent for period — distinct task hours, not a sum of every day
        capacity = profile.weekly_hours or None
        if capacity is None or missing_effort:
            summary_percent = None
        elif not all_tasks:
            summary_percent = 0
        elif granularity == "month":
            summary_percent = round(float(effort * 100 / (Decimal(capacity) * Decimal("4")))) if capacity else None
        elif granularity == "week":
            # 8 weeks shown — use average open effort vs weekly capacity on current week only
            current_week = today - timedelta(days=today.weekday())
            week_cell = matrix[uid][current_week] if current_week in set(columns) else None
            week_unknown = week_cell is not None and "unknown_effort" in week_cell["flags"]
            summary_percent = None if not week_cell or not capacity or week_unknown else round(float(week_cell["effort"] * 100 / capacity))
        else:
            summary_percent = None if not capacity else round(float(effort * 100 / (Decimal(capacity) * (Decimal("52") if granularity == "year" else Decimal("1")))))
        rows.append(
            {
                "person": {
                    "id": str(uid),
                    "name": profile.user.full_name,
                    "email": profile.user.email,
                    "department": profile.department.name if profile.department_id else "",
                    "weekly_hours": profile.weekly_hours,
                },
                "totals": {
                    "projects": len(all_projects),
                    "tasks": len(all_tasks),
                    "effort_hours": str(effort),
                    "workload_percent": summary_percent,
                },
                "cells": cells,
            }
        )

    return {
        "granularity": granularity,
        "anchor": anchor.isoformat(),
        "start": start.isoformat(),
        "end": end.isoformat(),
        "columns": [c.isoformat() for c in columns],
        "legend": [
            {"id": "density", "label": "Density heatmap (counts)"},
            {"id": "project_concurrency", "label": "Project concurrency"},
            {"id": "task_concurrency", "label": "Task concurrency"},
            {"id": "deadline_coincidence", "label": "Same-day / deadline coincidence"},
            {"id": "capacity_overload", "label": "Capacity overload (>100%)"},
        ],
        "summary": {
            "people": len(rows),
            "conflict_people": conflict_people,
            "overload_people": overload_people,
            "conflicts": len(conflicts),
        },
        "rows": rows,
        "conflicts": conflicts[:50],
        "undated": undated,
    }


def build_workload_detail(membership, *, person_id: str, day: date, granularity: str = "day", brand: str | None = None):
    require_roles(membership, INTERNAL)
    granularity = granularity if granularity in {"day", "week", "month", "year"} else "day"
    range_start = day
    range_end = _bucket_end(granularity, day)
    tasks = list(_scoped_tasks(membership))
    if brand:
        brand_l = brand.strip().lower()
        tasks = [t for t in tasks if t.project.brand.name.lower() == brand_l]
    tasks = [
        t
        for t in tasks
        if t.status in ACTIVE_TASK
        and not t.project.archived
        and t.project.status not in CANCELLED
        and person_id in {str(uid) for uid in _assignees(t)}
    ]
    items = []
    for task in tasks:
        start_d, end_d = _task_window(task)
        if not _intervals_overlap(start_d, end_d, range_start, range_end):
            continue
        items.append(
            {
                "kind": "task",
                "id": str(task.id),
                "title": task.title,
                "status": task.status,
                "project": {"id": str(task.project_id), "name": task.project.name, "brand": task.project.brand.name},
                "start": start_d.isoformat(),
                "end": end_d.isoformat(),
                "estimated_hours": str(task.estimated_hours),
                "assignee": {"id": str(task.primary_assignee_id), "name": task.primary_assignee.full_name},
                "date_only": task.start_date is None,
                "url": f"/tasks?task={task.id}",
            }
        )
    overlaps = []
    for i, a in enumerate(items):
        for b in items[i + 1 :]:
            if _intervals_overlap(date.fromisoformat(a["start"]), date.fromisoformat(a["end"]), date.fromisoformat(b["start"]), date.fromisoformat(b["end"])):
                overlaps.append({"left_id": a["id"], "right_id": b["id"], "kind": "deadline_coincidence" if a["date_only"] or b["date_only"] else "task_concurrency"})
    return {
        "person_id": person_id,
        "day": day.isoformat(),
        "granularity": granularity,
        "range_start": range_start.isoformat(),
        "range_end": range_end.isoformat(),
        "items": items,
        "overlaps": overlaps,
    }
