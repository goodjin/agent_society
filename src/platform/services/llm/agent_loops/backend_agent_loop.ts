import type { AgentLoopAdapter, AgentLoopExecutionInput, AgentLoopId } from './agent_loop.js';

type BackendAgentLoopOptions = {
  id: AgentLoopId;
  getBackendForAgent: (agentId: string, serviceId: string) => Promise<any | null>;
  interruptBackend: (agentId: string) => Promise<boolean>;
};

export class BackendAgentLoop implements AgentLoopAdapter {
  readonly id: AgentLoopId;
  private readonly getBackendForAgent: BackendAgentLoopOptions['getBackendForAgent'];
  private readonly interruptBackend: BackendAgentLoopOptions['interruptBackend'];

  constructor(options: BackendAgentLoopOptions) {
    this.id = options.id;
    this.getBackendForAgent = options.getBackendForAgent;
    this.interruptBackend = options.interruptBackend;
  }

  async execute(input: AgentLoopExecutionInput): Promise<void> {
    const backend = await this.getBackendForAgent(input.agentId, input.serviceId);
    if (!backend) {
      throw new Error(`agent_loop_service_unavailable: ${this.id}:${input.serviceId}`);
    }
    await input.runtimeLlm.handleWithProviderManagedBackend(
      input.ctx,
      input.message,
      input.agentId,
      backend,
      input.workspacePath
    );
  }

  interrupt(agentId: string): Promise<boolean> {
    return this.interruptBackend(agentId);
  }
}
