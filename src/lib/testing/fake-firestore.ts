/**
 * A tiny in-memory stand-in for the Firestore Admin API — only what the server code under
 * test uses (doc / collection / where / orderBy / limit / get / set(merge) / delete / add /
 * batch / runTransaction). Tests only; never imported by the app.
 */
import { randomUUID } from "node:crypto";

type Data = Record<string, unknown>;
type Op = "==" | "!=" | ">" | ">=" | "<" | "<=" | "in";

function comparable(value: unknown) {
  return value instanceof Date ? value.getTime() : value;
}

function matches(value: unknown, op: Op, expected: unknown) {
  const left = comparable(value) as number | string;
  const right = comparable(expected) as number | string;
  switch (op) {
    case "==": return left === right;
    case "!=": return value !== undefined && left !== right;
    case ">": return value !== undefined && value !== null && left > right;
    case ">=": return value !== undefined && value !== null && left >= right;
    case "<": return value !== undefined && value !== null && left < right;
    case "<=": return value !== undefined && value !== null && left <= right;
    case "in": return Array.isArray(expected) && expected.includes(value);
  }
}

function clone(data: Data): Data {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Array.isArray(value) ? [...value] : value]));
}

export class FakeFirestore {
  readonly docs = new Map<string, Data>();

  doc(path: string) {
    return new FakeDocRef(this, path);
  }

  collection(path: string) {
    return new FakeQuery(this, path, [], null, null);
  }

  batch() {
    const ops: Array<() => void> = [];
    return {
      set: (ref: FakeDocRef, data: Data, options?: { merge?: boolean }) => { ops.push(() => ref.write(data, options)); },
      delete: (ref: FakeDocRef) => { ops.push(() => { this.docs.delete(ref.path); }); },
      commit: async () => { ops.forEach((op) => op()); },
    };
  }

  async runTransaction<T>(fn: (tx: {
    get: (ref: FakeDocRef) => Promise<FakeSnapshot>;
    set: (ref: FakeDocRef, data: Data, options?: { merge?: boolean }) => void;
  }) => Promise<T>) {
    const writes: Array<() => void> = [];
    const result = await fn({
      get: (ref) => ref.get(),
      set: (ref, data, options) => { writes.push(() => ref.write(data, options)); },
    });
    writes.forEach((write) => write());
    return result;
  }

  /** Every document of a collection (direct children only). */
  childrenOf(path: string) {
    const prefix = `${path}/`;
    return [...this.docs.entries()]
      .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
      .map(([key, data]) => ({ path: key, id: key.slice(prefix.length), data }));
  }
}

class FakeSnapshot {
  constructor(readonly ref: FakeDocRef, private readonly value: Data | undefined) {}
  get id() { return this.ref.id; }
  get exists() { return this.value !== undefined; }
  data() { return this.value ? clone(this.value) : undefined; }
  get(field: string) { return this.value?.[field]; }
}

class FakeDocRef {
  constructor(private readonly db: FakeFirestore, readonly path: string) {}
  get id() { return this.path.split("/").pop()!; }
  async get() { return new FakeSnapshot(this, this.db.docs.get(this.path)); }
  async set(data: Data, options?: { merge?: boolean }) { this.write(data, options); }
  async delete() { this.db.docs.delete(this.path); }
  collection(name: string) { return this.db.collection(`${this.path}/${name}`); }
  write(data: Data, options?: { merge?: boolean }) {
    const current = this.db.docs.get(this.path);
    this.db.docs.set(this.path, options?.merge && current ? { ...current, ...clone(data) } : clone(data));
  }
}

class FakeQuery {
  constructor(
    private readonly db: FakeFirestore,
    readonly path: string,
    private readonly filters: Array<[string, Op, unknown]>,
    private readonly order: [string, "asc" | "desc"] | null,
    private readonly max: number | null,
  ) {}

  doc(id?: string) { return new FakeDocRef(this.db, `${this.path}/${id ?? randomUUID().replace(/-/g, "").slice(0, 20)}`); }
  async add(data: Data) {
    const ref = this.doc();
    ref.write(data);
    return ref;
  }
  where(field: string, op: Op, value: unknown) {
    return new FakeQuery(this.db, this.path, [...this.filters, [field, op, value]], this.order, this.max);
  }
  orderBy(field: string, direction: "asc" | "desc" = "asc") {
    return new FakeQuery(this.db, this.path, this.filters, [field, direction], this.max);
  }
  limit(count: number) {
    return new FakeQuery(this.db, this.path, this.filters, this.order, count);
  }
  /** Field projection: the fake returns whole documents (the code reads only the named fields). */
  select(...fields: string[]) {
    void fields;
    return this;
  }
  async get() {
    let rows = this.db.childrenOf(this.path).filter(({ data }) => this.filters.every(([field, op, value]) => matches(data[field], op, value)));
    if (this.order) {
      const [field, direction] = this.order;
      rows = rows.sort((left, right) => {
        const a = comparable(left.data[field]) as number;
        const b = comparable(right.data[field]) as number;
        return (a > b ? 1 : a < b ? -1 : 0) * (direction === "asc" ? 1 : -1);
      });
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    const docs = rows.map(({ path, data }) => new FakeSnapshot(new FakeDocRef(this.db, path), data));
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}
