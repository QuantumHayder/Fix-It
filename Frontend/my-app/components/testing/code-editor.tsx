"use client";

import Editor from "@monaco-editor/react";

type Props = {
  label: string; // for screen readers
  value: string;
  // Monaco has no Gherkin mode, so feature files are shown as plain text
  language: "python" | "plaintext";
  readOnly?: boolean;
  onChange?: (value: string) => void;
};

export default function CodeEditor({ label, value, language, readOnly = false, onChange }: Props) {
  return (
    <div aria-label={label} className="overflow-hidden rounded-xl border border-hero/10">
      <Editor
        height="22rem"
        language={language}
        value={value}
        theme="vs-dark"
        onChange={(next) => onChange?.(next ?? "")}
        loading={<p className="p-4 text-sm text-hero-muted">Loading editor…</p>}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 13,
          tabSize: 4,
          wordWrap: "on",
          scrollBeyondLastLine: false,
          automaticLayout: true,
        }}
      />
    </div>
  );
}
