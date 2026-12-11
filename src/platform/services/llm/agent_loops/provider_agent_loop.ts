import {
  AGENT_LOOP_IDS,
  type AgentLoopAdapter,
  type AgentLoopExecutionInput,
} from './agent_loop.js';

export class ProviderAgentLoop implements AgentLoopAdapter {
  readonly id = AGENT_LOOP_IDS.PROVIDER;

  async execute(input: AgentLoopExecutionInput): Promise<void> {
    await input.runtimeLlm.handleWithRuntimeManagedProvider(
      input.ctx,
      input.message,
      input.agentId,
      input.serviceId
    );
  }

  interrupt(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
