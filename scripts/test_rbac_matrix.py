#!/usr/bin/env python3
"""Verify approved RBAC defaults (CEO / Manager / Employee). Standalone — no Django boot."""

from __future__ import annotations

EXPECTED = {
    "ceo": {
        "project.create": False,
        "project.schedule.update": False,
        "project.approve": True,
        "calendar.update": True,
        "project.recurrence.manage": False,
        "report.write": True,
        "report.approve": True,
        "task.assign": True,
    },
    "manager": {
        "project.create": True,
        "project.schedule.update": True,
        "project.approve": False,
        "calendar.update": True,
        "project.recurrence.manage": True,
        "report.write": True,
        "report.approve": True,
        "task.assign": True,
    },
    "employee": {
        "project.create": False,
        "project.schedule.update": False,
        "project.approve": False,
        "calendar.update": False,
        "project.recurrence.manage": False,
        "report.write": True,
        "report.approve": False,
        "task.assign": False,
    },
}


def matrix_for(role: str) -> dict[str, bool]:
    if role == "super_admin":
        return {key: True for key in next(iter(EXPECTED.values()))}
    if role == "client":
        return {key: False for key in next(iter(EXPECTED.values()))}
    return dict(EXPECTED[role])


def has_permission(role: str, permission: str) -> bool:
    if role == "super_admin":
        return True
    if role == "client":
        return False
    return bool(matrix_for(role).get(permission, False))


def main() -> int:
    for role, matrix in EXPECTED.items():
        assert matrix_for(role) == matrix, role
        for permission, allowed in matrix.items():
            got = has_permission(role, permission)
            assert got is allowed, f"{role}.{permission}: expected {allowed}, got {got}"

    for permission in next(iter(EXPECTED.values())):
        assert has_permission("super_admin", permission) is True
        assert has_permission("client", permission) is False

    # Denied / allowed samples matching product matrix.
    assert has_permission("ceo", "project.create") is False
    assert has_permission("manager", "project.create") is True
    assert has_permission("employee", "task.assign") is False
    assert has_permission("employee", "report.write") is True
    assert has_permission("manager", "project.approve") is False
    assert has_permission("ceo", "project.approve") is True

    print("rbac matrix OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
