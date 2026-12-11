export type AuditResult = 'success' | 'failure' | 'denied';

export interface StandardAuditRecord {
  actor: string;
  action: string;
  target: string;
  time: string;
  result: AuditResult;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export function createAuditRecord(input: {
  actor: string;
  action: string;
  target: string;
  result: AuditResult;
  reason?: string;
  metadata?: Record<string, unknown>;
  time?: string | Date;
}): StandardAuditRecord {
  if (!input.actor || !input.action || !input.target || !input.result) {
    throw new Error('audit_record_missing_required_field');
  }

  return {
    actor: input.actor,
    action: input.action,
    target: input.target,
    time:
      input.time instanceof Date
        ? input.time.toISOString()
        : (input.time ?? new Date().toISOString()),
    result: input.result,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}

export function validateAuditRecord(record: StandardAuditRecord): boolean {
  return Boolean(
    record.actor &&
    record.action &&
    record.target &&
    record.time &&
    ['success', 'failure', 'denied'].includes(record.result) &&
    !Number.isNaN(Date.parse(record.time))
  );
}

export class InMemoryStandardAuditLog {
  private records: StandardAuditRecord[] = [];

  record(input: Parameters<typeof createAuditRecord>[0]): StandardAuditRecord {
    const record = createAuditRecord(input);
    this.records.push(record);
    return record;
  }

  list(): StandardAuditRecord[] {
    return [...this.records];
  }

  clear(): void {
    this.records = [];
  }
}
