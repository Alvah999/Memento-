# MEMENTOS — Mongolian UI terminology

Authority for every user-facing string. Backend identifiers, API fields, and status keys stay in English (`in_progress`, `in_review`, …). Only labels shown to people use this dictionary.

Design principle: **Илүү үйлдэл. Цөөн үг.**

## Rules

1. **95–100% Mongolian.** English only for brand names, file extensions, established abbreviations, and essential technical terms.
2. **Never bilingual.** Do not show Mongolian and English together on the same control.
3. **Minimal copy.** No subtitles, marketing, repeated headings, redundant instructions, developer notes, or generic welcomes outside login.
4. **Prefer visuals.** Icons, avatars, status color, progress, and spacing carry meaning before extra words.
5. **Keep** accessibility names, security warnings, validation errors, and confirmation dialogs — short Mongolian only.

## Module & navigation

| English (reference) | MEMENTOS UI |
| --- | --- |
| Dashboard | Хянах самбар |
| Brand | Брэнд |
| Projects | Төсөл |
| Tasks | Даалгавар |
| Materials | Материал |
| Chat | Чат |
| Calendar | Хуанли |
| Workload | Ачаалал |
| Reports | Тайлан |
| Settings | Тохиргоо |
| Notifications | Мэдэгдэл |
| Finance | Санхүү |
| CRM | CRM |
| People | Хүн |
| Approvals | Зөвшөөрөл |
| Portal | Портал |

## Status labels (display only)

| Internal value | MEMENTOS UI |
| --- | --- |
| `planned` | Төлөвлөсөн |
| `todo` | Хийх |
| `in_progress` | Хийгдэж буй |
| `in_review` | Хянагдаж буй |
| `revision` | Засварт |
| `done` | Дууссан |
| `archived` | Архивласан |
| Unknown (null capacity) | Тодорхойгүй |

## Actions

| English (reference) | MEMENTOS UI |
| --- | --- |
| Submit for review | Хянуулах |
| Approve | Батлах |
| Request revision | Засварт буцаах |
| Start | Эхлүүлэх |
| Complete | Дуусгах |
| Archive | Архивлах |
| Save | Хадгалах |
| Cancel | Болих |
| Delete | Устгах |
| Share | Хуваалцах |
| Upload / choose file | Файл сонгох |
| Login | Нэвтрэх |
| Logout | Гарах |
| Register | Бүртгүүлэх |

## Copy pattern

| Avoid | Use |
| --- | --- |
| Эндээс та өөрийн төслүүдийг удирдах боломжтой. | Төсөл |
| Шинэ төсөл үүсгэхийн тулд энд дарна уу. | + Төсөл |
| Таны өөрчлөлт амжилттай хадгалагдлаа. | Хадгаллаа |
| Та одоогоор ямар ч мэдэгдэл хүлээн аваагүй байна. | Мэдэгдэл алга |
| Файл байршуулахын тулд файл сонгоно уу. | Файл сонгох |

Toast / empty / confirm: one short phrase. Prefer verb or noun alone when the control is obvious.

## Out of scope for UI text

- API paths, JSON keys, RPC names, RLS helpers
- Status and role identifiers stored in the database
- Developer console logs and comments
- Brand product names (MEMENTO, BLUSH, MOGUL, …)
