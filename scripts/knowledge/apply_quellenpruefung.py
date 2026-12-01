#!/usr/bin/env python3
"""Apply the source-check edit sets (Opus Quellenprüfung 01.12.2026, KORREKTURLISTE.md) to the knowledge articles.

Owner decision 01.12.2026: Islamic content goes out only after the internal source check. Every edit names the
Opus ids it implements. Nothing is deleted:
- KORRIGIEREN: `new` replaces the exact `old` text; `refsAdd`/`refsRemove` change the paragraph's refs;
  `sourcesAdd` copies an identical source object (same ref) from another article.
- ZURÜCKSTELLEN: `withhold: true` marks the whole paragraph/field as withheld (`withheld`, `withheldUntil`,
  `withheldReason`); `withholdParts` lists exact substrings that are cut from the delivered text. Text stays in the
  data, so a withheld statement comes back with one change (e.g. once an owner question is decided).
Delivery honours these marks in src/modules/islamic-knowledge/full-articles/delivery.ts.

Article fields: paragraphs, summary, differingOpinions, faq[i] (whole or question/answer), topics[i].<field>
(entry page) and, in p27-meta.json, leadAnswer/nextStep/readerQuestion. Non-paragraph marks are kept in the
article's (or meta entry's) `withheldFields` map. Every touched article gets its version raised by one (meta-only
changes raise the p26 article); status stays DRAFT and reviews must be empty.

Usage: python3 scripts/knowledge/apply_quellenpruefung.py <edits.json>…
"""
import json
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "src/modules/islamic-knowledge/full-articles"
FILES = {"p26": BASE / "p26-articles.json", "p27": BASE / "p27-articles.json", "meta": BASE / "p27-meta.json"}


def load():
    return {k: json.loads(p.read_text(encoding="utf-8")) for k, p in FILES.items()}


def article_in(data, file, aid):
    if file == "p27":
        if data["p27"].get("einstieg", {}).get("id") == aid:
            return data["p27"]["einstieg"]
        for a in data["p27"]["articles"]:
            if a["id"] == aid:
                return a
    if file == "p26":
        for a in data["p26"]["articles"]:
            if a["id"] == aid:
                return a
    if file == "meta":
        return data["meta"]["articles"][aid]
    raise SystemExit(f"{file}: unknown article {aid}")


def any_source(data, aid, ref):
    for file in ("p27", "p26"):
        try:
            a = article_in(data, file, aid)
        except SystemExit:
            continue
        for kind, lst in a.get("sources", {}).items():
            for s in lst or []:
                if s.get("ref") == ref:
                    return kind, s
    raise SystemExit(f"source {ref} not found in {aid}")


def mark(target, e, key_prefix=""):
    reason = "; ".join(e["opusIds"])
    if e.get("withhold"):
        target[key_prefix + "withheld"] = True
        target[key_prefix + "withheldUntil"] = e.get("withheldUntil")
        target[key_prefix + "withheldReason"] = reason
    if e.get("withholdParts"):
        target[key_prefix + "withheldParts"] = [{"text": t, "until": e.get("withheldUntil"), "reason": reason} for t in e["withholdParts"]]


def apply(data, e, touched):
    file, aid, field = e["file"], e["articleId"], e["field"]
    art = article_in(data, file, aid)
    new = e.get("new")
    if field == "paragraph":
        secs = art["sections"]
        if "sectionIndex" in e:
            sec = secs[e["sectionIndex"]]
            if sec["key"] != e["sectionKey"]:
                raise SystemExit(f"{aid}: section {e['sectionIndex']} is {sec['key']}")
        else:
            cands = [s for s in secs if s["key"] == e["sectionKey"]]
            sec = next((s for s in cands if e["paragraphIndex"] < len(s["paragraphs"]) and s["paragraphs"][e["paragraphIndex"]]["text"] == e["old"]), None)
            if sec is None:
                raise SystemExit(f"{aid} {e['sectionKey']}[{e['paragraphIndex']}]: old text not found")
        p = sec["paragraphs"][e["paragraphIndex"]]
        if p["text"] != e["old"]:
            raise SystemExit(f"{aid} {e['sectionKey']}[{e['paragraphIndex']}]: old text differs")
        if new is not None:
            p["text"] = new
        refs = list(p.get("refs") or [])
        for r in e.get("refsAdd") or []:
            if r not in refs:
                refs.append(r)
        refs = [r for r in refs if r not in (e.get("refsRemove") or [])]
        if refs or p.get("refs") is not None:
            p["refs"] = refs
        mark(p, e)
    elif field in ("summary", "differingOpinions", "leadAnswer", "nextStep", "readerQuestion"):
        if art.get(field) != e["old"]:
            raise SystemExit(f"{aid} {field}: old text differs")
        if new is not None:
            art[field] = new
        if e.get("withhold") or e.get("withholdParts"):
            slot = art.setdefault("withheldFields", {}).setdefault(field, {})
            mark(slot, e)
    elif field == "faq":
        f = art["faq"][e["faqIndex"]]
        sub = e.get("faqField")
        if sub:
            if f[sub] != e["old"]:
                raise SystemExit(f"{aid} faq[{e['faqIndex']}].{sub}: old text differs")
            if new is not None:
                f[sub] = new
            if e.get("withhold") or e.get("withholdParts"):
                mark(art.setdefault("withheldFields", {}).setdefault(f"faq.{e['faqIndex']}.{sub}", {}), e)
        else:
            if f["question"] != e["old"]:
                raise SystemExit(f"{aid} faq[{e['faqIndex']}]: question differs")
            mark(f, e)
        f["refs"] = [r for r in list(f.get("refs") or []) + [r for r in (e.get("refsAdd") or []) if r not in (f.get("refs") or [])] if r not in (e.get("refsRemove") or [])]
    elif field == "topic":
        t = art["topics"][e["topicIndex"]]
        sub = e["topicField"]
        if t[sub] != e["old"]:
            raise SystemExit(f"{aid} topic[{e['topicIndex']}].{sub}: old text differs")
        if new is not None:
            t[sub] = new
        if e.get("withhold") or e.get("withholdParts"):
            mark(art.setdefault("withheldFields", {}).setdefault(f"topic.{e['topicIndex']}.{sub}", {}), e)
        if "refsRemove" in e or e.get("refsAdd"):
            # topic articles links are not sources; refs of topics live on the entry page's paragraphs
            pass
    else:
        raise SystemExit(f"unknown field {field}")
    for s in e.get("sourcesAdd") or []:
        target = art if file != "meta" else article_in(data, "p26", aid)
        kind, src = any_source(data, s["fromArticle"], s["ref"])
        lst = target["sources"].setdefault(kind, [])
        if not any(x.get("ref") == s["ref"] for x in lst):
            lst.append(json.loads(json.dumps(src)))
    touched[(file if file != "meta" else "p26", aid)] = True


OWN = {"quran": ["quran"], "tafsir": ["tafsir", "quran"], "hadith": ["hadith"], "fatwa": ["fatwa"], "recht": ["law"]}


def move_foreign_refs(art):
    """A paragraph cites only its own kind of source (fullArticleIssues); other added refs go to seeAlso."""
    kind_of = {s["ref"]: k for k, lst in art.get("sources", {}).items() for s in (lst or [])}
    moved = 0
    for sec in art.get("sections", []):
        for p in sec["paragraphs"]:
            own = OWN.get(p["kind"])
            if not own or not p.get("refs"):
                continue
            foreign = [r for r in p["refs"] if kind_of.get(r) not in own]
            if foreign:
                p["refs"] = [r for r in p["refs"] if r not in foreign]
                p["seeAlso"] = list(p.get("seeAlso") or []) + [r for r in foreign if r not in (p.get("seeAlso") or [])]
                moved += len(foreign)
    return moved


def main():
    data = load()
    touched = {}
    count = 0
    for path in sys.argv[1:]:
        for e in json.loads(Path(path).read_text(encoding="utf-8")):
            apply(data, e, touched)
            count += 1
    for (file, aid) in touched:
        art = article_in(data, file, aid)
        if art.get("status") != "DRAFT" or art.get("reviews"):
            raise SystemExit(f"{aid}: only unreviewed drafts may be corrected")
        art["version"] += 1
        move_foreign_refs(art)
    for k, p in FILES.items():
        p.write_text(json.dumps(data[k], ensure_ascii=False, indent=2 if k == "meta" else 1) + ("\n" if p.read_text(encoding="utf-8").endswith("\n") else ""), encoding="utf-8")
    print(f"edits applied: {count}; versions raised: {len(touched)}")


if __name__ == "__main__" and not (len(sys.argv) > 1 and sys.argv[1] in ("--nachtrag", "--v3")):
    main()


# ---------------------------------------------------------------------------------------------------------------
# Addendum K-Q1/K-Q3 (KORREKTURLISTE-NACHTRAG-KQ1-KQ3.md): lifts, keeps or re-marks earlier withholds.
# Usage: python3 scripts/knowledge/apply_quellenpruefung.py --nachtrag <edits.json>
# ---------------------------------------------------------------------------------------------------------------

def holders(data, e):
    art = article_in(data, e["file"], e["articleId"])
    f = e["field"]
    if f == "paragraph":
        sec = art["sections"][e["sectionIndex"]] if e.get("sectionIndex") is not None else next(s for s in art["sections"] if s["key"] == e["sectionKey"])
        p = sec["paragraphs"][e["paragraphIndex"]]
        return art, p, "text", [p]
    if f == "faq":
        q = art["faq"][e["faqIndex"]]
        sub = e.get("faqField")
        if sub:
            slot = art.setdefault("withheldFields", {}).setdefault(f"faq.{e['faqIndex']}.{sub}", {})
            return art, q, sub, [q, slot]
        return art, q, "question", [q]
    if f == "topic":
        t = art["topics"][e["topicIndex"]]
        slot = art.setdefault("withheldFields", {}).setdefault(f"topic.{e['topicIndex']}.{e['topicField']}", {})
        return art, t, e["topicField"], [slot]
    slot = art.setdefault("withheldFields", {}).setdefault(f, {})
    return art, art, f, [slot]


def apply_nachtrag(data, e, touched):
    art, target, key, marks = holders(data, e)
    if target[key] != e["old"]:
        raise SystemExit(f"{e['articleId']} {e['field']}: old text differs ({e['opusIds'][0]})")
    if e.get("new") is not None:
        target[key] = e["new"]
    reason = "Nachtrag K-Q1/K-Q3: " + "; ".join(e["opusIds"])
    for m in marks:
        if e.get("unwithhold"):
            for k in ("withheld", "withheldUntil", "withheldReason"):
                m.pop(k, None)
        drop = set(e.get("unwithholdParts") or [])
        if drop and m.get("withheldParts"):
            m["withheldParts"] = [p for p in m["withheldParts"] if p["text"] not in drop]
        if e.get("v2") == "Z" or e.get("rewithhold"):
            for p in m.get("withheldParts") or []:
                if p.get("until") and "K-Q" in p["until"] and "K-Q4" not in p["until"]:
                    p["until"] = e.get("withheldUntil")
            if m.get("withheld"):
                m["withheldUntil"] = e.get("withheldUntil")
        if not m.get("withheldParts"):
            m.pop("withheldParts", None)
    if e.get("rewithhold"):
        m = marks[-1] if e["field"] in ("faq",) and e.get("faqField") else marks[0]
        m["withheld"] = True
        m["withheldUntil"] = e.get("withheldUntil")
        m["withheldReason"] = reason
    for t in e.get("rewithholdParts") or []:
        m = marks[-1] if e["field"] == "faq" and e.get("faqField") else marks[0]
        m.setdefault("withheldParts", []).append({"text": t, "until": e.get("withheldUntil"), "reason": reason})
    if e["field"] == "paragraph":
        refs = [r for r in list(target.get("refs") or []) + [r for r in (e.get("refsAdd") or []) if r not in (target.get("refs") or [])] if r not in (e.get("refsRemove") or [])]
        if refs or target.get("refs") is not None:
            target["refs"] = refs
    elif e["field"] == "faq":
        target["refs"] = [r for r in list(target.get("refs") or []) + [r for r in (e.get("refsAdd") or []) if r not in (target.get("refs") or [])] if r not in (e.get("refsRemove") or [])]
    for s in e.get("sourcesAdd") or []:
        kind, src = any_source(data, s["fromArticle"], s["ref"])
        lst = art["sources"].setdefault(kind, [])
        if not any(x.get("ref") == s["ref"] for x in lst):
            lst.append(json.loads(json.dumps(src)))
    for s in e.get("sourcesNew") or []:
        lst = art["sources"].setdefault(s["kind"], [])
        if not any(x.get("ref") == s["source"]["ref"] for x in lst):
            lst.append(s["source"])
    for s in e.get("sourcesPending") or []:
        pend = art.setdefault("sourcesPending", [])
        if s not in pend:
            pend.append(s)
    for wf in list((art.get("withheldFields") or {}).keys()):
        if not art["withheldFields"][wf]:
            del art["withheldFields"][wf]
    touched[(e["file"] if e["file"] != "meta" else "p26", e["articleId"])] = True


def main_nachtrag(paths):
    data = load()
    touched = {}
    for path in paths:
        for e in json.loads(Path(path).read_text(encoding="utf-8")):
            apply_nachtrag(data, e, touched)
    for (file, aid) in touched:
        art = article_in(data, file, aid)
        if art.get("status") != "DRAFT" or art.get("reviews"):
            raise SystemExit(f"{aid}: only unreviewed drafts may be corrected")
        art["version"] += 1
        move_foreign_refs(art)
    for k, p in FILES.items():
        p.write_text(json.dumps(data[k], ensure_ascii=False, indent=2 if k == "meta" else 1) + "\n", encoding="utf-8")
    print(f"addendum applied; versions raised: {len(touched)}")


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "--nachtrag":
    main_nachtrag(sys.argv[2:])


# ---------------------------------------------------------------------------------------------------------------
# Source check v3 (KORREKTURLISTE-NACHTRAG-FABLE1.md, -KQ4.md): delta edits incl. source cards and the 19a–19e block.
# Usage: python3 scripts/knowledge/apply_quellenpruefung.py --v3 <edits.json>…
# ---------------------------------------------------------------------------------------------------------------

def apply_source(data, e):
    art = article_in(data, e["file"], e["articleId"])
    src = next((s for s in art["sources"].get(e["sourceKind"], []) if s.get("ref") == e["sourceRef"]), None)
    if src is None:
        raise SystemExit(f"{e['articleId']}: source {e['sourceRef']} not found")
    for ch in [{"sourceField": e.get("sourceField"), "old": e.get("old"), "new": e.get("new")}] + list(e.get("sourceFieldsAlso") or []):
        f = ch.get("sourceField")
        if not f or ch.get("new") is None:
            continue
        if src.get(f) != ch.get("old"):
            raise SystemExit(f"{e['articleId']} {e['sourceRef']}.{f}: old text differs")
        src[f] = ch["new"]
    if e.get("rewithhold"):
        src["withheld"] = True
        src["withheldUntil"] = None
        src["withheldReason"] = "Quellenprüfung v3: " + "; ".join(e["opusIds"])


def main_v3(paths):
    data = load()
    touched = {}
    for path in paths:
        for e in json.loads(Path(path).read_text(encoding="utf-8")):
            if e.get("status") == "bereits":
                continue
            if e["field"] == "source":
                apply_source(data, e)
                touched[(e["file"], e["articleId"])] = True
            else:
                apply_nachtrag(data, e, touched)
                art, target, key, marks = holders(data, e)
                if e.get("blocked19"):
                    marks[0]["blocked19"] = True
                    marks[0]["withheld"] = True
                    marks[0]["withheldUntil"] = None
                    marks[0]["withheldReason"] = (marks[0].get("withheldReason", "") + "; GESPERRT_19A-E (v3)").lstrip("; ")
                for k in e.get("withheldFieldsClear") or []:
                    (art.get("withheldFields") or {}).pop(k, None)
            for s in e.get("sourcesNew") or []:
                pass  # handled in apply_nachtrag
    for (file, aid) in touched:
        art = article_in(data, file, aid)
        if art.get("status") != "DRAFT" or art.get("reviews"):
            raise SystemExit(f"{aid}: only unreviewed drafts may be corrected")
        art["version"] += 1
        move_foreign_refs(art)
    for k, p in FILES.items():
        p.write_text(json.dumps(data[k], ensure_ascii=False, indent=2 if k == "meta" else 1) + "\n", encoding="utf-8")
    print(f"v3 applied; versions raised: {len(touched)}")


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "--v3":
    main_v3(sys.argv[2:])
