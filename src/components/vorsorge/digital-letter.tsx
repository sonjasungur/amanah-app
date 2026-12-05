"use client";

import { useId, useState } from "react";
import { Copy, Download, ExternalLink, Mail, Printer, X } from "lucide-react";
import type { DigitalLegacyItem } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { digitalCategoryOf } from "@/lib/vorsorge/digital-legacy";
import {
  FIELD_LABELS,
  NOT_STORED_FIELDS,
  SENDER_ROLES,
  fillLetter,
  mailtoHref,
  placeholdersOf,
  prefillValues,
  providerLink,
  templatesFor,
  type LetterTemplateSet,
} from "@/lib/vorsorge/digital-letters";
import { findSecretLike } from "@/lib/validation/secret-like";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

/** Fields the relatives type; the rest is prefilled from the folder and can be changed here. */
const EDITABLE_ORDER = [
  "todestag",
  ...NOT_STORED_FIELDS,
  "email_adresse_konto",
  "verstorbene_person.name",
  "verstorbene_person.geburtsdatum",
  "verstorbene_person.anschrift",
  "anbieter.name",
  "anbieter.anschrift",
  "konto_bezeichnung",
  "absender.name",
  "absender.anschrift",
  "absender.email",
  "absender.telefon",
  "ort",
  "datum",
];

/**
 * AP22 EA-18.3: a prefilled letter or e-mail draft for one account. Numbers are typed here and live
 * only in this dialog (component state): they are never written to the folder. Print, text file,
 * e-mail draft (mailto, no recipient) or copy – the relatives check and send it themselves.
 */
export function DigitalLetter({ item, set: templateSet, onClose }: { item: DigitalLegacyItem; set: LetterTemplateSet; onClose: () => void }) {
  const uid = useId();
  const store = useAmanahStore();
  const LETTER_STATUS = templateSet.status;
  const LETTER_RULE = templateSet.rule;
  const head = templateSet.briefkopf;
  const templates = templatesFor(templateSet.vorlagen, digitalCategoryOf(item));
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const template = templates.find((t) => t.id === templateId) ?? templates[0];
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...prefillValues(store, item), "absender.rolle": SENDER_ROLES[0] }));
  const [copied, setCopied] = useState(false);
  // Fable N14c: an empty list from the server must not break the dialog.
  if (!template) return null;
  const own = new Set(placeholdersOf(template, head));
  const fields = EDITABLE_ORDER.filter((k) => own.has(k));
  const letter = fillLetter(template, head, values);
  const mailto = mailtoHref(letter);
  const link = providerLink(template, item);
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));

  const download = () => {
    const blob = new Blob([`${letter.full}\n\n---\n${LETTER_STATUS}\n${LETTER_RULE}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${template.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(letter.full);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-primary/30 bg-card p-4 text-sm" role="dialog" aria-labelledby={`${uid}-title`} data-testid="digital-letter">
      <div className="flex items-start justify-between gap-3">
        <h3 id={`${uid}-title`} className="font-semibold text-base">Schreiben vorbereiten</h3>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Schreiben schließen">
          <X size={16} aria-hidden />
        </Button>
      </div>
      <p className="mt-1 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2" role="note" data-testid="digital-letter-rule">
        <b>{LETTER_RULE}</b> Keine automatische Kündigung.
      </p>
      <p className="mt-1 text-xs text-muted" data-testid="digital-letter-status">{LETTER_STATUS}</p>

      {templates.length > 1 && (
        <div className="mt-3">
          <Label htmlFor={`${uid}-template`}>Vorlage</Label>
          <Select id={`${uid}-template`} value={template.id} onChange={(e) => setTemplateId(e.target.value)} data-testid="digital-letter-template">
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.titel}</option>
            ))}
          </Select>
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {fields.map((key) => {
          const notStored = (NOT_STORED_FIELDS as readonly string[]).includes(key);
          const secret = notStored ? [] : findSecretLike(values[key]);
          return (
            <div key={key}>
              <Label htmlFor={`${uid}-${key}`}>{FIELD_LABELS[key] ?? key}</Label>
              <Input id={`${uid}-${key}`} value={values[key] ?? ""} onChange={(e) => set(key, e.target.value)} data-testid={`digital-letter-field-${key}`} autoComplete="off" />
              {notStored && <p className="text-xs text-muted mt-1">Wird nur in dieses Schreiben eingesetzt und nicht gespeichert.</p>}
              {secret.length > 0 && <p role="alert" className="text-xs text-danger mt-1">{secret[0].message}</p>}
            </div>
          );
        })}
        <div>
          <Label htmlFor={`${uid}-role`}>Absender: Rolle</Label>
          <Select id={`${uid}-role`} value={values["absender.rolle"]} onChange={(e) => set("absender.rolle", e.target.value)} data-testid="digital-letter-role">
            {SENDER_ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </Select>
        </div>
      </div>

      <div className="mt-3">
        <Label htmlFor={`${uid}-preview`}>Vorschau (Platzhalter in eckigen Klammern bitte ergänzen)</Label>
        <Textarea id={`${uid}-preview`} readOnly value={letter.full} rows={12} data-testid="digital-letter-preview" />
      </div>

      {template.schritte && (
        <ol className="mt-3 list-decimal pl-5 space-y-1" data-testid="digital-letter-steps">
          {template.schritte.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      {link && (
        <p className="mt-2">
          <a href={link} target="_blank" rel="noreferrer" className="underline text-primary inline-flex items-center gap-1" data-testid="digital-letter-provider-link">
            Formular des Anbieters öffnen <ExternalLink size={12} aria-hidden />
          </a>{" "}
          {!templateSet.freigegeben && <span className="text-xs text-muted">(Link ungeprüft)</span>}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2 text-xs text-muted">
        <div>
          <p className="font-medium text-foreground">Anlagen</p>
          <ul className="list-disc pl-4">{template.anlagen.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
        <div>
          <p className="font-medium text-foreground">Versandweg</p>
          <ul className="list-disc pl-4">{template.versandweg.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
        <div className="sm:col-span-2">
          <p className="font-medium text-foreground">Hinweise</p>
          <ul className="list-disc pl-4">{template.hinweise.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
        <div className="sm:col-span-2 break-all">
          <p className="font-medium text-foreground">Quellen</p>
          <ul className="list-disc pl-4">{template.quelle.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => window.print()} data-testid="digital-letter-print">
          <Printer size={14} className="mr-1" aria-hidden /> Drucken
        </Button>
        <Button size="sm" variant="outline" onClick={download} data-testid="digital-letter-download">
          <Download size={14} className="mr-1" aria-hidden /> Als Textdatei speichern
        </Button>
        {mailto ? (
          <a href={mailto} className="inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-sm min-h-[36px]" data-testid="digital-letter-mailto">
            <Mail size={14} className="mr-1" aria-hidden /> E-Mail-Entwurf öffnen
          </a>
        ) : (
          <span className="text-xs text-muted self-center" data-testid="digital-letter-mailto-too-long">Für einen E-Mail-Entwurf zu lang: bitte kopieren.</span>
        )}
        <Button size="sm" variant="outline" onClick={() => void copy()} data-testid="digital-letter-copy">
          <Copy size={14} className="mr-1" aria-hidden /> {copied ? "Kopiert" : "Text kopieren"}
        </Button>
      </div>

      {/* Only the letter is printed while this dialog is open. */}
      <div className="print-only doc-print-root" data-print-always="">
        <pre className="whitespace-pre-wrap font-sans text-sm">{letter.full}</pre>
        <p className="mt-6 text-xs">{LETTER_STATUS} {LETTER_RULE}</p>
      </div>
    </div>
  );
}
