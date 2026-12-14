import { Wallet, Folder, CalendarDays, Tag, Paperclip, X } from "lucide-react";
import "./finance-view.css";

export type ExpenseDraft = {
  name: string;
  projectId: string;
  category: string;
  amount: string;
  date: string;
  description: string;
};

export type ExpenseEditorLabels = {
  title: string;
  close: string;
  name: string;
  project: string;
  general: string;
  category: string;
  pickCategory: string;
  amount: string;
  date: string;
  note: string;
  attach: string;
  saveDraft: string;
  submit: string;
  saving: string;
};

type Props = {
  labels: ExpenseEditorLabels;
  draft: ExpenseDraft;
  projects: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  saving: boolean;
  requireProject?: boolean;
  onChange: (draft: ExpenseDraft) => void;
  onAttach: (files: FileList) => void;
  onSave: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

export function ExpenseEditor(props: Props) {
  const update = (key: keyof ExpenseDraft, value: string) => props.onChange({ ...props.draft, [key]: value });
  const labels = props.labels;

  return (
    <form
      className="fin-editor"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <header>
        <h2>{labels.title}</h2>
        <button type="button" className="fin-icon" aria-label={labels.close} onClick={props.onClose}>
          <X size={20} />
        </button>
      </header>

      <input
        className="fin-title-input"
        placeholder={labels.name}
        aria-label={labels.name}
        value={props.draft.name}
        onChange={(event) => update("name", event.target.value)}
      />

      <div className="fin-properties">
        <label className="fin-property">
          <span>
            <Folder size={16} /> {labels.project}
          </span>
          <select
            name="project"
            required={props.requireProject}
            value={props.draft.projectId}
            onChange={(event) => update("projectId", event.target.value)}
          >
            <option value="">{labels.general}</option>
            {props.projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>

        <label className="fin-property">
          <span>
            <Tag size={16} /> {labels.category}
          </span>
          <select
            name="category"
            required
            value={props.draft.category}
            onChange={(event) => update("category", event.target.value)}
          >
            <option value="">{labels.pickCategory}</option>
            {props.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

        <label className="fin-property">
          <span>
            <Wallet size={16} /> {labels.amount}
          </span>
          <input
            name="amount"
            type="number"
            min="1"
            step="1"
            required
            placeholder="0 ₮"
            value={props.draft.amount}
            onChange={(event) => update("amount", event.target.value)}
          />
        </label>

        <label className="fin-property">
          <span>
            <CalendarDays size={16} /> {labels.date}
          </span>
          <input
            name="date"
            type="date"
            required
            value={props.draft.date}
            onChange={(event) => update("date", event.target.value)}
          />
        </label>
      </div>

      <textarea
        name="note"
        placeholder={labels.note}
        aria-label={labels.note}
        rows={3}
        value={props.draft.description}
        onChange={(event) => update("description", event.target.value)}
      />

      <label className="fin-attachment">
        <Paperclip size={20} />
        {labels.attach}
        <input
          type="file"
          multiple
          accept="image/*,.pdf"
          className="fin-visually-hidden"
          onChange={(event) => {
            if (event.target.files?.length) props.onAttach(event.target.files);
          }}
        />
      </label>

      <footer>
        <button className="fin-button" type="button" disabled={props.saving} onClick={props.onSave}>
          {labels.saveDraft}
        </button>
        <button className="fin-button primary" type="submit" disabled={props.saving}>
          {props.saving ? labels.saving : labels.submit}
        </button>
      </footer>
    </form>
  );
}
