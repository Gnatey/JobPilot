// Fausse base en mémoire du BANC D'ESSAI NAVIGATEUR (e2e/bench) : assez de l'API de supabase-js pour que les vraies pages s'affichent
// avec des données d'exemple. Plus complète que tests/fake-supabase.ts (sélections liées « offers(score) », neq, gt, gte, lte, ilike, contains…).
// Jamais importée par l'application : le banc la copie dans un dossier temporaire (voir setup.mjs).
export type Row = Record<string, unknown>;
type Result = { data: unknown; error: unknown; count?: number };

const singular = (t: string) => t.replace(/ies$/, "y").replace(/s$/, "");

/** Découpe « a, b, offers(score), x:docs(id, y(z)) » au niveau le plus haut. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  let n = 1000;
  const cmp = (a: unknown, b: unknown) => (a == null || b == null ? 0 : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

  function embed(t: string, rows: Row[], select: string): Row[] {
    const parts = splitTop(select).filter((p) => p.includes("("));
    if (!parts.length) return rows;
    return rows.map((row) => {
      const copy: Row = { ...row };
      for (const p of parts) {
        const m = /^(?:(\w+):)?(\w+)(?:![\w]+)?\((.*)\)$/s.exec(p);
        if (!m) continue;
        const [, alias, rel, inner] = m;
        const relRows = tables[rel] ?? [];
        const fk = `${singular(rel)}_id`;
        let value: unknown;
        if (fk in row) value = embed(rel, relRows.filter((r) => r.id === row[fk]), inner)[0] ?? null;
        else value = embed(rel, relRows.filter((r) => r[`${singular(t)}_id`] === row.id), inner);
        copy[alias ?? rel] = value;
      }
      return copy;
    });
  }

  class Q implements PromiseLike<Result> {
    private filters: ((r: Row) => boolean)[] = [];
    private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    private conflict = "id";
    private ignore = false;
    private patch: Row | Row[] | null = null;
    private head = false;
    private selected = false;
    private selectStr = "*";
    private wantCount = false;
    private lim = Infinity;
    private from_ = 0;
    private sort: [string, boolean][] = [];
    private mode: "one" | "maybe" | null = null;
    constructor(private t: string) {}
    select(cols?: string, o?: { count?: string; head?: boolean }) { this.selected = true; this.selectStr = cols ?? "*"; if (o?.count) this.wantCount = true; if (o?.head) this.head = true; return this; }
    insert(r: Row | Row[]) { this.op = "insert"; this.patch = r; return this; }
    upsert(r: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) { this.op = "upsert"; this.patch = r; this.conflict = o?.onConflict ?? (this.t === "profiles" ? "user_id" : "id"); this.ignore = o?.ignoreDuplicates === true; return this; }
    update(p: Row) { this.op = "update"; this.patch = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
    neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
    gt(c: string, v: unknown) { this.filters.push((r) => r[c] != null && cmp(r[c], v) > 0); return this; }
    gte(c: string, v: unknown) { this.filters.push((r) => r[c] != null && cmp(r[c], v) >= 0); return this; }
    lt(c: string, v: unknown) { this.filters.push((r) => r[c] != null && cmp(r[c], v) < 0); return this; }
    lte(c: string, v: unknown) { this.filters.push((r) => r[c] != null && cmp(r[c], v) <= 0); return this; }
    like(c: string, v: string) { const re = new RegExp("^" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$"); this.filters.push((r) => re.test(String(r[c] ?? ""))); return this; }
    ilike(c: string, v: string) { const re = new RegExp("^" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i"); this.filters.push((r) => re.test(String(r[c] ?? ""))); return this; }
    in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
    contains(c: string, v: unknown[]) { this.filters.push((r) => Array.isArray(r[c]) && v.every((x) => (r[c] as unknown[]).includes(x))); return this; }
    or(spec: string) { const eqs = spec.split(",").map((p) => p.split(".eq.")); this.filters.push((r) => eqs.some(([c, v]) => String(r[c]) === v)); return this; }
    is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
    not(c: string, op: string, v: unknown) {
      if (op === "is") this.filters.push((r) => (r[c] ?? null) !== v);
      else if (op === "in") { const vs = String(v).replace(/[()]/g, "").split(","); this.filters.push((r) => !vs.includes(String(r[c]))); }
      else if (op === "eq") this.filters.push((r) => r[c] !== v);
      return this;
    }
    order(c: string, o?: { ascending?: boolean }) { this.sort.push([c, o?.ascending !== false]); return this; }
    limit(k: number) { this.lim = k; return this; }
    range(a: number, b: number) { this.from_ = a; this.lim = b - a + 1; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    single() { this.mode = "one"; return this; }
    then<A = Result, B = never>(res?: ((v: Result) => A | PromiseLike<A>) | null, rej?: ((e: unknown) => B | PromiseLike<B>) | null) { return Promise.resolve(this.run()).then(res, rej); }
    private run(): Result {
      const rows = (tables[this.t] ??= []);
      if (this.op === "upsert" || this.op === "insert") {
        const cols = this.conflict.split(",").map((c) => c.trim());
        const made: Row[] = [];
        for (const r of Array.isArray(this.patch) ? this.patch : [this.patch as Row]) {
          const hit = this.op === "upsert" ? rows.find((x) => cols.every((c) => x[c] === r[c])) : undefined;
          if (hit) { if (!this.ignore) Object.assign(hit, r); made.push(hit); continue; }
          const row = { id: `${this.t}-${++n}`, created_at: new Date().toISOString(), ...r };
          rows.push(row);
          made.push(row);
        }
        return this.selected ? this.shape(made) : { data: null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { for (const r of hit) Object.assign(r, this.patch); return this.selected ? this.shape(hit) : { data: null, error: null }; }
      if (this.op === "delete") { tables[this.t] = rows.filter((r) => !hit.includes(r)); return { data: null, error: null }; }
      for (const [c, asc] of [...this.sort].reverse()) hit.sort((a, b) => cmp(a[c], b[c]) * (asc ? 1 : -1));
      return this.shape(hit.slice(this.from_, this.from_ + this.lim), hit.length);
    }
    private shape(rows: Row[], total = rows.length): Result {
      const count = this.wantCount ? total : undefined;
      if (this.head) return { data: null, error: null, count };
      const withRel = embed(this.t, rows, this.selectStr);
      if (this.mode) return { data: withRel[0] ?? null, error: this.mode === "one" && !withRel[0] ? { message: "aucune ligne" } : null, count };
      return { data: withRel, error: null, count };
    }
  }

  const user = { id: "u-demo", email: "camille.martin@exemple.fr" };
  const sb = {
    from: (t: string) => new Q(t),
    rpc: async (name: string) => ({ data: name === "spend_ai" ? true : true, error: null }),
    auth: {
      getClaims: async () => ({ data: { claims: { sub: user.id, email: user.email, aal: "aal1" } }, error: null }),
      getUser: async () => ({ data: { user: { ...user, created_at: "2026-10-01T08:00:00Z", last_sign_in_at: new Date().toISOString(), app_metadata: { provider: "email" }, identities: [{ provider: "email" }] } }, error: null }),
      getSession: async () => ({ data: { session: { user: { id: user.id, email: user.email }, access_token: "bench" } }, error: null }),
      signOut: async () => ({ error: null }),
      mfa: {
        listFactors: async () => ({ data: { all: [], totp: [] }, error: null }),
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
      },
    },
  };
  return { sb, tables, user };
}
