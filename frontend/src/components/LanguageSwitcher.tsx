import { useLocale, type Locale } from "../lib/i18n";

const OPTIONS: { id: Locale; label: string }[] = [
  { id: "mn", label: "MN" },
  { id: "en", label: "EN" },
];

/** Compact MN | EN locale toggle for the shell header and auth screens. */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();

  return (
    <div
      className={`mementos-lang-switcher ${className}`.trim()}
      role="group"
      aria-label={t("theme.language")}
    >
      {OPTIONS.map((option, index) => (
        <span key={option.id} className="mementos-lang-option">
          {index > 0 ? <span className="mementos-lang-sep" aria-hidden="true">|</span> : null}
          <button
            type="button"
            className={locale === option.id ? "is-active" : undefined}
            aria-pressed={locale === option.id}
            aria-label={option.id === "mn" ? "Монгол" : "English"}
            onClick={() => setLocale(option.id)}
          >
            {option.label}
          </button>
        </span>
      ))}
    </div>
  );
}
