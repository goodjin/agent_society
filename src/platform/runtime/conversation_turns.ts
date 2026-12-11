// @ts-nocheck

/**
 * Runtime-only turn draft helpers.
 *
 * A ConversationTurn is created only after an external request closes. During
 * processing we keep a TurnDraft so model-visible context can still be grouped
 * without pretending the request has finished.
 */

export class TurnDraftBuilder {
  constructor(options = {}) {
    this._idFactory = options.idFactory ?? (() => `draft-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  }

  create({ agentId, taskId = null, trigger = {}, records = [] } = {}) {
    return {
      id: this._idFactory(),
      agentId: agentId ?? null,
      taskId,
      trigger: {
        type: trigger.type ?? 'user_input',
        messageId: trigger.messageId ?? null,
        sourceId: trigger.sourceId ?? null
      },
      startedAt: new Date().toISOString(),
      records
    };
  }
}

export const ConversationTurnOutcome = Object.freeze({
  REPLIED: 'replied',
  TOOL_COMPLETED: 'tool_completed',
  FAILED: 'failed',
  INTERRUPTED: 'interrupted'
});

export function closeConversationTurn(draft = {}, input = {}) {
  const records = Array.isArray(input.records) ? input.records : Array.isArray(draft.records) ? draft.records : [];
  const startedAt = draft.startedAt ?? new Date().toISOString();
  const endedAt = input.endedAt ?? new Date().toISOString();

  return {
    id: input.id ?? draft.id ?? `turn-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    agentId: input.agentId ?? draft.agentId ?? null,
    taskId: input.taskId ?? draft.taskId ?? null,
    trigger: {
      type: input.trigger?.type ?? draft.trigger?.type ?? 'user_input',
      messageId: input.trigger?.messageId ?? draft.trigger?.messageId ?? null,
      sourceId: input.trigger?.sourceId ?? draft.trigger?.sourceId ?? null
    },
    startedAt,
    endedAt,
    outcome: input.outcome ?? ConversationTurnOutcome.REPLIED,
    recordIds: records.map(record => record.id).filter(Boolean),
    recordCount: records.length,
    metadata: input.metadata ?? {}
  };
}
