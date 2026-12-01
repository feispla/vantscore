/**
 * Persistencia del motor multiagente (Fase 1/3).
 *
 * - LocalMissionRepository: memoria local para vista previa sin sesión y pruebas.
 * - FirestoreMissionRepository: escrituras owner-scoped a las colecciones nuevas
 *   (agent_runs, ai_usage, agent_tool_logs, approval_requests) bajo las reglas
 *   endurecidas de firestore.rules. Las decisiones HITL se consumen en una
 *   transacción: dos aprobaciones simultáneas no pueden consumir la misma
 *   solicitud dos veces; la segunda falla con ALREADY_DECIDED.
 *
 * Toda operación es best-effort y devuelve { ok, error } para que un fallo de
 * persistencia nunca pierda el resultado de la misión.
 */
import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { buildFirestoreSafeId } from '../utils/vantsCoreEngine';
import type { AgentId, MissionStatus, ProposedAction } from './contracts';

export interface AgentRunLog {
  id: string;
  taskId: string;
  agentId: AgentId;
  status: 'completed' | 'failed';
  summary: string;
  elapsedMs: number;
  modelUsed: string;
  confidence: number;
}

export interface UsageLog {
  id: string;
  taskId: string;
  agentId: AgentId;
  model: string;
  elapsedMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  fellBackToDeterministic: boolean;
}

export interface ToolAuditLog {
  id: string;
  taskId: string;
  agentId: AgentId;
  toolName: string;
  blocked: boolean;
  blockedReason?: string;
  argsJson: string;
}

export type ApprovalDecision = 'approved' | 'rejected';

export interface AgentMessageRecord {
  id: string;
  taskId: string;
  fromAgentId: string;
  toAgentId: string;
  content: string;
}

export interface AgentMemoryRecord {
  id: string;
  taskId: string;
  agentId: string;
  summary: string;
  confidence: number;
}

export interface ApprovalRequestRecord {
  id: string;
  taskId: string;
  actionId: string;
  tool: string;
  label: string;
  argumentsJson: string;
  risk: ProposedAction['risk'];
  status: 'pending' | ApprovalDecision;
  createdAtLabel: string;
  decidedByUid?: string;
  decisionNote?: string;
}

export interface RepoWriteResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export interface MissionRepository {
  logAgentRun(entry: Omit<AgentRunLog, 'id'>): Promise<RepoWriteResult>;
  logUsage(entry: Omit<UsageLog, 'id'>): Promise<RepoWriteResult>;
  logTool(entry: Omit<ToolAuditLog, 'id'>): Promise<RepoWriteResult>;
  logAgentMessage(entry: Omit<AgentMessageRecord, 'id'>): Promise<RepoWriteResult>;
  logAgentMemory(entry: Omit<AgentMemoryRecord, 'id'>): Promise<RepoWriteResult>;
  getAgentMemories(agentId: string, limit: number): Promise<AgentMemoryRecord[]>;
  createApprovalRequest(
    entry: Omit<ApprovalRequestRecord, 'id' | 'status' | 'createdAtLabel'>
  ): Promise<RepoWriteResult>;
  decideApprovalRequest(
    requestId: string,
    decision: ApprovalDecision,
    decidedByUid: string,
    decisionNote?: string
  ): Promise<RepoWriteResult>;
}

/* ── Local (vista previa y pruebas) ────────────────────────────────────────── */

export class LocalMissionRepository implements MissionRepository {
  public runs: AgentRunLog[] = [];
  public usage: UsageLog[] = [];
  public tools: ToolAuditLog[] = [];
  public messages: AgentMessageRecord[] = [];
  public memories: AgentMemoryRecord[] = [];
  public approvals: ApprovalRequestRecord[] = [];
  private seq = 0;

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${Date.now()}-${this.seq}`;
  }

  async logAgentRun(entry: Omit<AgentRunLog, 'id'>): Promise<RepoWriteResult> {
    const id = this.nextId('run');
    this.runs.unshift({ ...entry, id });
    return { ok: true, id };
  }

  async logUsage(entry: Omit<UsageLog, 'id'>): Promise<RepoWriteResult> {
    const id = this.nextId('usage');
    this.usage.unshift({ ...entry, id });
    return { ok: true, id };
  }

  async logTool(entry: Omit<ToolAuditLog, 'id'>): Promise<RepoWriteResult> {
    const id = this.nextId('tool');
    this.tools.unshift({ ...entry, id });
    return { ok: true, id };
  }

  async logAgentMessage(entry: Omit<AgentMessageRecord, 'id'>): Promise<RepoWriteResult> {
    const id = this.nextId('msg');
    this.messages.unshift({ ...entry, id });
    return { ok: true, id };
  }

  async logAgentMemory(entry: Omit<AgentMemoryRecord, 'id'>): Promise<RepoWriteResult> {
    // Idempotencia: la misma memoria (misma tarea + agente) no se duplica.
    const existing = this.memories.find((m) => m.taskId === entry.taskId && m.agentId === entry.agentId);
    if (existing) {
      return { ok: true, id: existing.id };
    }
    const id = this.nextId('mem');
    this.memories.unshift({ ...entry, id });
    return { ok: true, id };
  }

  async getAgentMemories(agentId: string, limit: number): Promise<AgentMemoryRecord[]> {
    return this.memories.filter((m) => m.agentId === agentId).slice(0, limit);
  }

  async createApprovalRequest(
    entry: Omit<ApprovalRequestRecord, 'id' | 'status' | 'createdAtLabel'>
  ): Promise<RepoWriteResult> {
    // Idempotencia: la misma acción (misma herramienta + argumentos) no se duplica.
    const existing = this.approvals.find((r) => r.taskId === entry.taskId && r.actionId === entry.actionId);
    if (existing) {
      return { ok: true, id: existing.id };
    }
    const id = this.nextId('apr');
    this.approvals.unshift({
      ...entry,
      id,
      status: 'pending',
      createdAtLabel: new Date().toLocaleTimeString('es-419', { hour: '2-digit', minute: '2-digit' }),
    });
    return { ok: true, id };
  }

  async decideApprovalRequest(
    requestId: string,
    decision: ApprovalDecision,
    decidedByUid: string,
    decisionNote?: string
  ): Promise<RepoWriteResult> {
    const record = this.approvals.find((r) => r.id === requestId);
    if (!record) {
      return { ok: false, error: 'NOT_FOUND' };
    }
    // Una decisión pendiente solo puede consumirse una vez.
    if (record.status !== 'pending') {
      return { ok: false, error: 'ALREADY_DECIDED' };
    }
    record.status = decision;
    record.decidedByUid = decidedByUid;
    record.decisionNote = decisionNote;
    return { ok: true, id: requestId };
  }
}

/* ── Firestore (sesión autenticada) ────────────────────────────────────────── */

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class FirestoreMissionRepository implements MissionRepository {
  constructor(private readonly ownerUid: string) {}

  private async createDoc(collectionName: string, idPrefix: string, data: Record<string, unknown>): Promise<RepoWriteResult> {
    const id = buildFirestoreSafeId(idPrefix);
    try {
      await setDoc(doc(db, collectionName, id), {
        ...data,
        ownerUid: this.ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { ok: true, id };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  }

  logAgentRun(entry: Omit<AgentRunLog, 'id'>): Promise<RepoWriteResult> {
    return this.createDoc('agent_runs', 'run', { ...entry, summary: entry.summary.slice(0, 4000) });
  }

  logUsage(entry: Omit<UsageLog, 'id'>): Promise<RepoWriteResult> {
    return this.createDoc('ai_usage', 'usage', entry);
  }

  logTool(entry: Omit<ToolAuditLog, 'id'>): Promise<RepoWriteResult> {
    return this.createDoc('agent_tool_logs', 'tool', { ...entry, argsJson: entry.argsJson.slice(0, 1500) });
  }

  logAgentMessage(entry: Omit<AgentMessageRecord, 'id'>): Promise<RepoWriteResult> {
    return this.createDoc('agent_messages', 'msg', { ...entry, content: entry.content.slice(0, 4000) });
  }

  logAgentMemory(entry: Omit<AgentMemoryRecord, 'id'>): Promise<RepoWriteResult> {
    return this.createDoc('agent_memory', 'mem', {
      ...entry,
      summary: entry.summary.slice(0, 2000),
    });
  }

  async getAgentMemories(agentId: string, limit: number): Promise<AgentMemoryRecord[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'agent_memory'),
          where('ownerUid', '==', this.ownerUid),
          where('agentId', '==', agentId)
        )
      );
      const docs = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            taskId: String(data.taskId ?? ''),
            agentId: String(data.agentId ?? agentId),
            summary: String(data.summary ?? ''),
            confidence: Number(data.confidence) || 0,
          } satisfies AgentMemoryRecord;
        })
        .slice(0, limit);
      return docs;
    } catch {
      // Sin las reglas nuevas desplegadas, la memoria queda vacía de forma segura.
      return [];
    }
  }

  createApprovalRequest(
    entry: Omit<ApprovalRequestRecord, 'id' | 'status' | 'createdAtLabel'>
  ): Promise<RepoWriteResult> {
    return this.createDoc('approval_requests', 'apr', {
      ...entry,
      label: entry.label.slice(0, 120),
      argumentsJson: entry.argumentsJson.slice(0, 2000),
      status: 'pending',
    });
  }

  async decideApprovalRequest(
    requestId: string,
    decision: ApprovalDecision,
    decidedByUid: string,
    decisionNote?: string
  ): Promise<RepoWriteResult> {
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'approval_requests', requestId);
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('NOT_FOUND');
        }
        const data = snap.data() as Record<string, unknown>;
        // Verificación 1: la solicitud sigue pendiente (idempotencia de la decisión).
        if (data.status !== 'pending') {
          throw new Error('ALREADY_DECIDED');
        }
        // Verificación 2: solo el propietario consume su propia solicitud.
        if (data.ownerUid !== this.ownerUid || decidedByUid !== this.ownerUid) {
          throw new Error('PERMISSION_DENIED');
        }
        tx.update(ref, {
          status: decision,
          decidedByUid,
          decisionNote: decisionNote ?? '',
          updatedAt: serverTimestamp(),
        });
      });
      return { ok: true, id: requestId };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  }
}

export function missionStatusLabel(status: MissionStatus): string {
  const labels: Record<MissionStatus, string> = {
    created: 'Creada',
    planning: 'Planificando',
    running: 'Ejecutando',
    aggregating: 'Consolidando',
    validating: 'Validando',
    pending_approval: 'Pendiente HITL',
    approved: 'Aprobada',
    rejected: 'Rechazada',
    completed: 'Completada',
    failed: 'Fallida',
  };
  return labels[status] ?? status;
}
