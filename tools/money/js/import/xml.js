// Small tolerant XML reader (no DOM, so it also runs in Node tests). Namespaces are dropped
// ("ns:Ntry" → "Ntry"). Result: { name, attrs, text, children }. No entity expansion beyond the
// five predefined ones and numeric references, DOCTYPE/entity declarations are ignored (no XXE).

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ""; } }
  return ENT[e] ?? m;
});

export function parseXml(src) {
  const text = String(src).replace(/^﻿/, "");
  const root = { name: "#root", attrs: {}, text: "", children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*(?:\[[\s\S]*?\])?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decode(m[6]); continue; }
    if (m[3] === undefined) continue;
    const name = m[3].replace(/^[\w.-]+:/, "");
    if (m[2] === "/") {
      if (stack.length > 1 && top.name === name) stack.pop();
      else if (stack.length > 1) throw new Error("XML: closing tag does not match");
      continue;
    }
    const attrs = {};
    for (const a of (m[4] || "").matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^[\w.-]+:/, "")] = decode(a[2] ?? a[3]);
    const el = { name, attrs, text: "", children: [] };
    top.children.push(el);
    if (m[5]) continue;
    stack.push(el);
  }
  if (stack.length !== 1) throw new Error("XML: unclosed tag");
  return root;
}

/** First descendant (depth first) along a path of names, e.g. find(el, "Bal", "Amt"). */
export function child(el, ...path) {
  let cur = el;
  for (const n of path) { cur = cur?.children.find((c) => c.name === n); if (!cur) return null; }
  return cur;
}
export const kids = (el, name) => (el?.children || []).filter((c) => c.name === name);
export const textOf = (el, ...path) => { const c = path.length ? child(el, ...path) : el; return c ? c.text.trim() : ""; };
export function descendants(el, name, out = []) {
  for (const c of el.children) { if (c.name === name) out.push(c); descendants(c, name, out); }
  return out;
}
