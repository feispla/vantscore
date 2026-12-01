/**
 * Máquina de estados de una misión (Fase 3 — HITL y auditoría).
 *
 * created → planning → running → aggregating → validating
 *   → (pending_approval → approved|rejected → completed) | completed | failed
 *
 * Regla esencial: una tarea que requiere aprobación nunca ejecuta la acción
 * antes de recibir una decisión humana válida.
 */
import type { MissionStatus } from './contracts';

const TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  created: ['planning', 'failed'],
  planning: ['running', 'failed'],
  running: ['aggregating', 'failed'],
  aggregating: ['validating', 'failed'],
  validating: ['pending_approval', 'completed', 'failed'],
  pending_approval: ['approved', 'rejected'],
  approved: ['completed'],
  rejected: ['completed'],
  completed: [],
  failed: [],
};

export function canTransition(from: MissionStatus, to: MissionStatus): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function assertMissionTransition(from: MissionStatus, to: MissionStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Transición de misión inválida: ${from} → ${to}`);
  }
}

export function missionProgress(status: MissionStatus): number {
  switch (status) {
    case 'created':
      return 5;
    case 'planning':
      return 20;
    case 'running':
      return 50;
    case 'aggregating':
      return 65;
    case 'validating':
      return 80;
    case 'pending_approval':
      return 90;
    case 'approved':
    case 'rejected':
      return 95;
    case 'completed':
      return 100;
    case 'failed':
      return 100;
    default:
      return 0;
  }
}
