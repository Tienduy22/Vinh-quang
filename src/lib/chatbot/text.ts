export function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
export function tokens(s: string) {
  return [...new Set(normalize(s).split(" ").filter(Boolean))];
}
export function matchExpression(s: string) {
  return tokens(s)
    .slice(0, 32)
    .map((t) => '"' + t + '"')
    .join(" OR ");
}
export async function hash(s: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / Math.sqrt(aa * bb) || 0;
}
export function jaccard(a: string, b: string) {
  const x = tokens(a),
    y = new Set(tokens(b));
  return x.filter((t) => y.has(t)).length / (new Set([...x, ...y]).size || 1);
}
const lexicalStats = new WeakMap<string[], Map<string, number>>();
export function lexical(query: string, example: string, corpus: string[]) {
  let df=lexicalStats.get(corpus);
  if(!df){df=new Map();for(const doc of corpus)for(const t of tokens(doc))df.set(t,(df.get(t)||0)+1);lexicalStats.set(corpus,df);}
  const vocabulary=[...new Set([...tokens(query),...tokens(example)])];
  const vector=(s:string)=>{const counts=new Map<string,number>();for(const t of normalize(s).split(' '))counts.set(t,(counts.get(t)||0)+1);return vocabulary.map(t=>(counts.get(t)||0)*(1+Math.log((corpus.length+1)/(1+(df!.get(t)||0)))));};
  return 0.4*jaccard(query,example)+0.6*cosine(vector(query),vector(example));
}
export function clean(s: string) {
  return s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}
/** Keep paragraphs/headings together; Vietnamese whitespace units approximate tokens conservatively. */
export function chunkText(text: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/).filter(Boolean)) {
    const words = paragraph.trim().split(/\s+/);
    if (words.length > 250) {
      if (current.length) {
        out.push(current.join(" "));
        current = [];
      }
      for (let i = 0; i < words.length; i += 210)
        out.push(words.slice(i, i + 250).join(" "));
      continue;
    }
    if (current.length + words.length > 250) {
      out.push(current.join(" "));
      current = current.slice(-35);
    }
    current.push(...words, "\n");
  }
  if (current.length) out.push(current.join(" ").trim());
  return [...new Set(out.filter(Boolean))].filter(
    (text, index, all) =>
      !all
        .slice(0, index)
        .some(
          (previous) =>
            semanticGuard(text, previous) && jaccard(text, previous) > 0.98,
        ),
  );
}
export function publicText(value: unknown): string {
  if (typeof value === "string") return clean(value);
  if (Array.isArray(value))
    return value.map(publicText).filter(Boolean).join("\n\n");
  if (!value || typeof value !== "object") return "";
  const o = value as Record<string, unknown>;
  if (o._type === "span") return String(o.text || "");
  if (o.children) return publicText(o.children);
  return Object.entries(o)
    .filter(
      ([k]) =>
        !/^(_|id$|.*[Ii]d$|.*[Uu]rl$|.*image.*|.*color.*|.*class.*|.*style.*|.*token.*|.*secret.*|.*password.*|.*email.*|.*phone.*|.*storage.*)/.test(
          k,
        ),
    )
    .map(([, v]) => publicText(v))
    .filter(Boolean)
    .join("\n\n");
}
export function sensitive(s: string) {
  return /(?:\+?84|0)\d[\d .-]{7,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[A-HJ-NPR-Z0-9]{17}\b|\b\d{2}[A-Z][ -]?\d?[ -]?\d{4,5}\b/i.test(
    s,
  );
}
export function semanticGuard(a: string, b: string) {
  const signature = (s: string) => {
    const n = normalize(s);
    return JSON.stringify({
      topics: [
        "common rail",
        "abs",
        "esp",
        "ebd",
        "turbo",
        "xpander",
        "triton",
        "outlander",
        "vios",
        "ranger",
      ].filter((t) => n.includes(t)),
      numbers: n.match(/\b\w*\d\w*\b/g)?.sort() || [],
      neg: tokens(n)
        .filter((x) =>
          ["khong", "chua", "chang", "neu", "tru", "chi"].includes(x),
        )
        .sort(),
    });
  };
  return signature(a) === signature(b);
}
