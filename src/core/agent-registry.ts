/**
 * AgentRegistry — registro único de los seis agentes (contrato idéntico).
 */
import type { AgentId } from './contracts';
import type { BaseAgent } from './base-agent';
import { instantiateAgents } from './agents';
import type { ModelGateway } from './model-gateway';
import { ToolExecutor } from './tool-executor';

export class AgentRegistry {
  private agents = new Map<AgentId, BaseAgent>();

  register(agent: BaseAgent): void {
    if (this.agents.has(agent.id)) {
      throw new Error(`Agente duplicado: ${agent.id}`);
    }
    this.agents.set(agent.id, agent);
  }

  get(id: AgentId): BaseAgent {
    const agent = this.agents.get(id);
    if (!agent) {
      throw new Error(`Agente no registrado: ${id}`);
    }
    return agent;
  }

  getAvailable(): AgentId[] {
    return [...this.agents.keys()];
  }
}

export function createDefaultRegistry(model: ModelGateway, tools: ToolExecutor): AgentRegistry {
  const registry = new AgentRegistry();
  for (const agent of instantiateAgents(model, tools)) {
    registry.register(agent);
  }
  return registry;
}
