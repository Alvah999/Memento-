# MEMENTOS V1 — PHASE 3 Cursor prompt

Continue after Phase 2 (core functionality) and free-tier readiness. Do not reopen paid infrastructure, production deploy, or Supabase cutover unless the user explicitly approves.

Read first:

- `docs/RELEASE_READINESS.md`
- `docs/UI_MN_TERMINOLOGY.md` (single source of Mongolian UI terms)

---

## MANDATORY — MONGOLIAN UI & MINIMAL COPY

Apply these rules across the entire MEMENTOS application.

### Language

- 95–100% of all user-facing text must be in natural Mongolian.
- English is permitted only for brand names, file extensions, established abbreviations and essential technical terminology.
- Never display Mongolian and English translations together.
- Translate navigation, buttons, labels, statuses, filters, dialogs, validation errors, notifications and tooltips.
- Preserve internal API fields, database values and status identifiers.

### Minimal text

Display only information necessary to understand the interface or perform an action.

Remove:

- Unnecessary subtitles.
- Decorative descriptions.
- Repeated headings.
- Marketing copy.
- Redundant instructions.
- Obvious explanations.
- Unnecessary section labels.
- Generic welcome messages outside the login experience.
- Technical information intended for developers.

Use short, natural Mongolian phrases.

### Visual communication

Use recognizable icons, avatars, progress indicators, status colors, spacing and typography instead of unnecessary text.

Do not remove essential accessibility labels, security warnings, validation messages or confirmation dialogs.

### Consistency

- Use `docs/UI_MN_TERMINOLOGY.md` as the centralized Mongolian terminology dictionary.
- Use identical terminology across every module.
- Audit every user-facing string before completing Phase 3.

The interface must feel natively Mongolian, minimal, premium and effortless to navigate.

### Standard terminology (must match the dictionary)

| English | MEMENTOS UI |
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
| Planned | Төлөвлөсөн |
| To do | Хийх |
| In progress | Хийгдэж буй |
| In review | Хянагдаж буй |
| Revision | Засварт |
| Done | Дууссан |
| Archived | Архивласан |
| Unknown | Тодорхойгүй |
| Submit for review | Хянуулах |
| Approve | Батлах |
| Request revision | Засварт буцаах |

### Copywriting examples

| Avoid | Use instead |
| --- | --- |
| Эндээс та өөрийн төслүүдийг удирдах боломжтой. | Төсөл |
| Шинэ төсөл үүсгэхийн тулд энд дарна уу. | + Төсөл |
| Таны өөрчлөлт амжилттай хадгалагдлаа. | Хадгаллаа |
| Та одоогоор ямар ч мэдэгдэл хүлээн аваагүй байна. | Мэдэгдэл алга |
| Файл байршуулахын тулд файл сонгоно уу. | Файл сонгох |

Design principle: **Илүү үйлдэл. Цөөн үг.**

This applies to every screen, including the Gatekeeper login and interactive dog uploader. Internal backend identifiers remain unchanged.

---

## Phase 3 objectives (after the UI audit)

1. Wire a shared UI strings / status-label helper from the terminology dictionary so modules do not invent synonyms (`Ажил` vs `Даалгавар`, etc.).
2. Strip redundant muted subtitles and English leftovers from sidebar, pages, toasts, empty states, reports headers, workload, login gate, and Golden Retriever uploader.
3. Keep Phase 2 behavior, free-tier constraints, and chat polling rules intact.
4. Re-run frontend build / typecheck; note any strings left intentionally in English.

Do not purchase, upgrade, deploy, or migrate production without explicit approval.
