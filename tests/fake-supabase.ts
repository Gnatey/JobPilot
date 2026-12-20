// Fausse base en mémoire pour tester les routes sans réseau : juste assez de l'API de supabase-js (select, insert, update, delete, filtres, order, limit,
// maybeSingle, single, count, upsert). Pas de sécurité par ligne (une seule personne). `unique` : colonnes qui doivent rester uniques par table (erreur 23505, comme Postgres).
export type Row = Record<string, unknown>;

/** `missing` : tables qui n'existent pas encore (mise à jour de la base pas lancée) : toute requête dessus répond l'erreur de PostgREST (PGRST205). */
export function fakeSupabase(seed: Record<string, Row[]> = {}, unique: Record<string, string[]> = {}, opts: { missing?: string[]; /** Réponses de `rpc(nom, args)` : { data, error }. Sans entrée, la fonction répond « vrai » comme avant. */ rpc?: Record<string, (args: unknown) => { data: unknown; error: unknown }> } = {}) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  let n = 0;
  const log: string[] = [];
  class Q {
    private filters: ((r: Row) => boolean)[] = [];
    private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    private conflict = "id";
    private ignore = false;
    private patch: Row | Row[] | null = null;
    private head = false;
    private selected = false;
    private wantCount = false;
    private lim = Infinity;
    private from_ = 0;
    private sort: [string, boolean][] = [];
    private mode: "one" | "maybe" | null = null;
    constructor(private t: string) {}
    select(_cols?: string, o?: { count?: string; head?: boolean }) { this.selected = true; if (o?.count) this.wantCount = true; if (o?.head) this.head = true; return this; }
    insert(r: Row | Row[]) { this.op = "insert"; this.patch = r; return this; }
    upsert(r: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) { this.op = "upsert"; this.patch = r; this.conflict = o?.onConflict ?? "id"; this.ignore = o?.ignoreDuplicates === true; return this; }
    update(p: Row) { this.op = "update"; this.patch = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
    /** `or("a.eq.1,b.eq.2")` : seulement les égalités, assez pour les lectures de documents. */
    or(spec: string) { const eqs = spec.split(",").map((p) => p.split(".eq.")); this.filters.push((r) => eqs.some(([c, v]) => String(r[c]) === v)); return this; }
    neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
    in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
    /** `like(colonne, "motif%")` : % = n'importe quelle suite de signes, sans majuscules ni minuscules (comme ilike ; assez pour « autre:% »). */
    like(c: string, pattern: string) { const re = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i"); this.filters.push((r) => typeof r[c] === "string" && re.test(r[c] as string)); return this; }
    gte(c: string, v: unknown) { this.filters.push((r) => r[c] != null && String(r[c]) >= String(v)); return this; }
    lt(c: string, v: unknown) { this.filters.push((r) => r[c] != null && String(r[c]) < String(v)); return this; }
    range(a: number, b: number) { this.from_ = a; this.lim = b - a + 1; return this; }
    is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
    /** `not(colonne, "is", null)` : seulement ce cas (colonne renseignée). */
    not(c: string, op: string, v: unknown) { if (op === "is") this.filters.push((r) => (r[c] ?? null) !== v); return this; }
    order(c: string, o?: { ascending?: boolean }) { this.sort.push([c, o?.ascending !== false]); return this; }
    limit(k: number) { this.lim = k; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    single() { this.mode = "one"; return this; }
    then<T>(res: (v: { data: unknown; error: unknown; count?: number }) => T, rej?: (e: unknown) => T) { return Promise.resolve(this.run()).then(res, rej); }
    private run(): { data: unknown; error: unknown; count?: number } {
      log.push(`${this.op} ${this.t}`);
      if (opts.missing?.includes(this.t)) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${this.t}' in the schema cache` } };
      const rows = (tables[this.t] ??= []);
      if (this.op === "upsert") {
        // Plusieurs lignes et clé composée (« user_id,dedupe_key ») : comme PostgREST ; avec `ignoreDuplicates` + `select`, seules les lignes NOUVELLES sont rendues
        const cols = this.conflict.split(",").map((c) => c.trim());
        const made: Row[] = [];
        for (const r of Array.isArray(this.patch) ? this.patch : [this.patch as Row]) {
          const hit = rows.find((x) => cols.every((c) => x[c] === r[c]));
          if (hit) { if (!this.ignore) Object.assign(hit, r); continue; }
          const row = { id: `${this.t}-${++n}`, created_at: `2026-11-07T04:${String(n).padStart(2, "0")}:00Z`, ...r };
          rows.push(row);
          made.push(row);
        }
        return this.selected && this.ignore ? this.shape(made) : { data: null, error: null };
      }
      if (this.op === "insert") {
        const made: Row[] = [];
        for (const r of Array.isArray(this.patch) ? this.patch : [this.patch as Row]) {
          const cols = unique[this.t] ?? [];
          if (cols.length && rows.some((x) => cols.every((c) => x[c] === r[c]))) return { data: null, error: { code: "23505", message: "doublon" } };
          const row = { id: `${this.t}-${++n}`, created_at: `2026-11-07T04:${String(n).padStart(2, "0")}:00Z`, ...r };
          rows.push(row);
          made.push(row);
        }
        return this.shape(made);
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      // `update(...).select()` rend les lignes modifiées, comme PostgREST (sans `select`, rien)
      if (this.op === "update") { for (const r of hit) Object.assign(r, this.patch); return this.selected ? this.shape(hit) : { data: null, error: null }; }
      if (this.op === "delete") { tables[this.t] = rows.filter((r) => !hit.includes(r)); return { data: null, error: null }; }
      for (const [c, asc] of [...this.sort].reverse()) hit.sort((a, b) => (String(a[c] ?? "") < String(b[c] ?? "") ? -1 : String(a[c] ?? "") > String(b[c] ?? "") ? 1 : 0) * (asc ? 1 : -1));
      return this.shape(hit.slice(this.from_, this.from_ + this.lim), hit.length);
    }
    private shape(rows: Row[], total = rows.length) {
      const count = this.wantCount ? total : undefined;
      if (this.head) return { data: null, error: null, count };
      if (this.mode) return { data: rows[0] ?? null, error: this.mode === "one" && !rows[0] ? { message: "aucune ligne" } : null, count };
      return { data: rows, error: null, count };
    }
  }
  const sb = { from: (t: string) => new Q(t), rpc: async (fn: string, args?: unknown) => (opts.rpc?.[fn] ? opts.rpc[fn](args) : { data: true, error: null }) };
  return { sb: sb as never, tables, log };
}
