import { describe, it, expect, vi } from "vitest";
import { diffAudit, toAuditJson, validateAuditEntry, writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";

describe("toAuditJson", () => {
  it("keeps money exact as strings, dates as ISO UTC", () => {
    const row = {
      invoiceAmount: d("1234.56"),
      gstAmount: d("222.22"),
      dueDate: new Date("2026-03-01T00:00:00.000Z"),
      gstRate: 18,
      status: "PARTIAL",
      isGstInclusive: false,
      notes: null,
      skipped: undefined,
    };
    expect(toAuditJson(row)).toEqual({
      invoiceAmount: "1234.56",
      gstAmount: "222.22",
      dueDate: "2026-03-01T00:00:00.000Z",
      gstRate: 18,
      status: "PARTIAL",
      isGstInclusive: false,
      notes: null,
    });
  });

  it("does not round sub-paisa values (exact representation)", () => {
    expect(toAuditJson(d("0.105"))).toBe("0.105");
  });

  it("handles nested arrays and objects, null and undefined", () => {
    expect(toAuditJson([d("1.00"), { a: undefined, b: [null] }])).toEqual(["1", { b: [null] }]);
    expect(toAuditJson(undefined)).toBeNull();
    expect(toAuditJson(BigInt(10))).toBe("10");
  });
});

describe("validateAuditEntry", () => {
  const base = { actorId: "u1", entity: "Invoice" as const, entityId: "i1" };
  it("accepts CREATE with after, UPDATE with both, DELETE with before", () => {
    expect(() => validateAuditEntry({ ...base, action: "CREATE", after: {} })).not.toThrow();
    expect(() =>
      validateAuditEntry({ ...base, action: "UPDATE", before: {}, after: {} })
    ).not.toThrow();
    expect(() => validateAuditEntry({ ...base, action: "DELETE", before: {} })).not.toThrow();
  });
  it("rejects missing actor, id or required snapshots", () => {
    expect(() => validateAuditEntry({ ...base, actorId: "", action: "CREATE", after: {} })).toThrow(
      /actorId/
    );
    expect(() =>
      validateAuditEntry({ ...base, entityId: "", action: "CREATE", after: {} })
    ).toThrow(/entityId/);
    expect(() => validateAuditEntry({ ...base, action: "UPDATE", after: {} })).toThrow(/before/);
    expect(() => validateAuditEntry({ ...base, action: "CREATE" })).toThrow(/after/);
  });
});

describe("writeAudit", () => {
  it("writes one row with serialised snapshots through the given transaction", async () => {
    const create = vi.fn(async () => ({}));
    await writeAudit(
      { auditLog: { create } },
      {
        actorId: "u1",
        entity: "Invoice",
        entityId: "i1",
        action: "UPDATE",
        before: { paidAmount: d("0.00") },
        after: { paidAmount: d("500.50") },
      }
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        actorId: "u1",
        entity: "Invoice",
        entityId: "i1",
        action: "UPDATE",
        before: { paidAmount: "0" },
        after: { paidAmount: "500.5" },
      },
    });
  });

  it("omits before for CREATE (stored as NULL)", async () => {
    const create = vi.fn(async () => ({}));
    await writeAudit(
      { auditLog: { create } },
      { actorId: "u1", entity: "Expense", entityId: "e1", action: "CREATE", after: { a: 1 } }
    );
    expect(create.mock.calls[0]).toEqual([
      {
        data: {
          actorId: "u1",
          entity: "Expense",
          entityId: "e1",
          action: "CREATE",
          after: { a: 1 },
        },
      },
    ]);
  });

  it("throws before writing when the entry is invalid", async () => {
    const create = vi.fn(async () => ({}));
    await expect(
      writeAudit(
        { auditLog: { create } },
        { actorId: "", entity: "Invoice", entityId: "i", action: "CREATE", after: {} }
      )
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("diffAudit", () => {
  it("lists only changed fields, ignoring id/organizationId/createdAt", () => {
    const before = {
      id: "x",
      organizationId: "o",
      paidAmount: "0",
      status: "UNPAID",
      invoiceNo: "A1",
    };
    const after = {
      id: "x",
      organizationId: "o",
      paidAmount: "500.5",
      status: "PARTIAL",
      invoiceNo: "A1",
    };
    expect(diffAudit(before, after)).toEqual([
      { field: "paidAmount", from: "0", to: "500.5" },
      { field: "status", from: "UNPAID", to: "PARTIAL" },
    ]);
  });
  it("treats a CREATE (no before) as every field new", () => {
    expect(diffAudit(null, { amount: "10" })).toEqual([
      { field: "amount", from: undefined, to: "10" },
    ]);
  });
});
