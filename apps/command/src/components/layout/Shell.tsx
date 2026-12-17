import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Cpu,
  Database,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Radio,
  RefreshCw,
  Settings,
  Shield,
  Target,
  Workflow,
  X,
} from 'lucide-react';
import type { NavRouteId, PreviewActor, SystemHealthResponse } from '../../types/command';
import { PREVIEW_TOKENS } from '../../services/api';

export interface NavItemSpec {
  id: NavRouteId;
  num: string;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItemSpec[] = [
  { id: 'command', num: '01', label: 'Command Center', subtitle: 'Centro de operaciones', icon: LayoutDashboard },
  { id: 'agents', num: '02', label: 'Agent Control', subtitle: 'Gestión de agentes', icon: Bot },
  { id: 'orchestrator', num: '03', label: 'Orchestrator', subtitle: 'Coordinación multiagente', icon: Cpu },
  { id: 'missions', num: '04', label: 'Mission Control', subtitle: 'Misiones y ejecuciones', icon: Target },
  { id: 'automations', num: '05', label: 'Automation Studio', subtitle: 'Automatizaciones', icon: Workflow },
  { id: 'workflows', num: '06', label: 'Workflow Builder', subtitle: 'Editor visual de procesos', icon: GitBranch },
  { id: 'memory', num: '07', label: 'Memory Center', subtitle: 'Memoria y conocimiento', icon: Database },
  { id: 'integrations', num: '08', label: 'Integrations', subtitle: 'VANTS-BUS, Discord, GitHub', icon: Plug },
  { id: 'security', num: '09', label: 'Security Center', subtitle: 'Permisos y auditoría', icon: Shield },
  { id: 'monitor', num: '10', label: 'System Monitor', subtitle: 'Infraestructura y rendimiento', icon: Activity },
  { id: 'analytics', num: '11', label: 'Analytics', subtitle: 'Rendimiento de agentes', icon: BarChart3 },
  { id: 'settings', num: '12', label: 'System Settings', subtitle: 'Configuración general', icon: Settings },
];

interface ShellProps {
  activeRoute: NavRouteId;
  onNavigate: (id: NavRouteId) => void;
  health: SystemHealthResponse | null;
  actor: PreviewActor | null;
  authMode: 'preview_fixture' | 'production_github';
  token: string;
  onTokenChange: (token: string) => void;
  onLogout?: () => void;
  sseConnected: boolean;
  loading: boolean;
  onRefresh: () => void;
  children: React.ReactNode;
}

export function Shell({
  activeRoute,
  onNavigate,
  health,
  actor,
  authMode,
  token,
  onTokenChange,
  onLogout,
  sseConnected,
  loading,
  onRefresh,
  children,
}: ShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const current = NAV_ITEMS.find((n) => n.id === activeRoute) || NAV_ITEMS[0];
  const isOnline = health?.status === 'online';
  const isProd = authMode === 'production_github' || health?.env === 'production';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0D0D0E] border-r border-white/[0.08]">
      {/* Brand header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('command');
            setMobileOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-[7px] bg-[#E52332] flex items-center justify-center font-extrabold text-white text-sm tracking-wider shadow-sm">
            V
          </div>
          <div>
            <div className="text-[13px] font-bold tracking-[0.08em] text-[#F5F5F5] leading-none">VANTS.AI.CC</div>
            <div className="text-[10px] font-mono-tech text-[#929292] mt-1 tracking-[0.06em]">VANTS COMMAND</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-[#929292] hover:text-white"
          aria-label="Cerrar menú"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* System Status Pill */}
      <div className="px-4 py-3 border-b border-white/[0.06]">
        <div className="flex items-center justify-between text-[11px] font-mono-tech">
          <span className="flex items-center gap-2 font-semibold" style={{ color: isOnline ? '#28C781' : '#F0AE43' }}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: isOnline ? '#28C781' : '#F0AE43' }} />
            {isOnline ? 'SYSTEM ONLINE' : 'CONNECTING...'}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
              isProd
                ? 'bg-[#28C781]/15 text-[#28C781] border-[#28C781]/35'
                : 'bg-[#E52332]/15 text-[#E52332] border-[#E52332]/30'
            }`}
          >
            {isProd ? 'PROD LIVE' : 'PREVIEW'}
          </span>
        </div>
        <div className="mt-1.5 text-[10px] font-mono-tech text-[#929292] flex items-center justify-between">
          <span>{isProd ? 'GEMINI LIVE' : 'DRY_RUN=ON'}</span>
          <span>{health ? `${health.counts.activeAgents}/${health.counts.totalAgents} AGENTS` : '12 AGENTS'}</span>
        </div>
      </div>

      {/* 12-item Main Navigation */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="px-2 pb-2 text-[10px] font-mono-tech uppercase tracking-[0.12em] text-[#6E6E76]">
          Navegación Principal
        </div>
        <nav className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeRoute;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[7px] text-left transition-colors cursor-pointer border ${
                  active
                    ? 'bg-[#181818] border-[#E52332]/45 text-[#F5F5F5]'
                    : 'bg-transparent border-transparent text-[#929292] hover:bg-[#141416] hover:text-[#F5F5F5]'
                }`}
              >
                <span
                  className={`font-mono-tech text-[10px] w-4 shrink-0 ${
                    active ? 'text-[#E52332] font-bold' : 'text-[#5C5C64]'
                  }`}
                >
                  {item.num}
                </span>
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#E52332]' : 'text-[#787880]'}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium leading-tight truncate">{item.label}</div>
                  <div className="text-[10.5px] text-[#6E6E76] leading-tight truncate">{item.subtitle}</div>
                </div>
                {item.id === 'security' && (health?.counts.pendingApprovals || 0) > 0 && (
                  <span className="font-mono-tech text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E52332] text-white">
                    {health?.counts.pendingApprovals}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer environment badge */}
      <div className="p-3 border-t border-white/[0.08] bg-[#0A0A0B]">
        <div className="text-[10px] font-mono-tech text-[#929292] flex items-center justify-between">
          <span>{isProd ? 'ZERO-TRUST OAUTH' : 'PR-0 ISOLATION'}</span>
          <span className="text-[#28C781]">{isProd ? 'LIVE' : 'PROD SAFE'}</span>
        </div>
        <div className="text-[10px] text-[#6E6E76] mt-0.5 truncate">
          DB: {isProd ? 'vants-gateway-db' : 'vants-gateway-preview-db'}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#090909] text-[#F5F5F5]">
      {/* Desktop fixed 240px sidebar */}
      <aside className="hidden lg:block w-[240px] shrink-0 fixed inset-y-0 left-0 z-30">{sidebarContent}</aside>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[240px] h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/70" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[240px] flex flex-col min-w-0">
        {/* Global 64px Topbar */}
        <header className="h-16 sticky top-0 z-20 bg-[#090909]/95 backdrop-blur border-b border-white/[0.08] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden cmd-btn !p-2"
              aria-label="Abrir navegación"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono-tech text-[11px] font-bold text-[#E52332]">{current.num}</span>
                <h1 className="text-[15px] font-semibold tracking-tight text-[#F5F5F5] truncate">{current.label}</h1>
              </div>
              <p className="text-[11.5px] text-[#929292] truncate hidden sm:block">{current.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#111111] font-mono-tech text-[11px]"
              title="Server-Sent Events (/api/v1/events/stream)"
            >
              <Radio className={`w-3 h-3 ${sseConnected ? 'text-[#28C781]' : 'text-[#F0AE43]'}`} />
              <span className={sseConnected ? 'text-[#28C781]' : 'text-[#F0AE43]'}>
                {sseConnected ? 'SSE LIVE' : 'SSE SYNC'}
              </span>
            </div>

            {isProd ? (
              <div className="flex items-center gap-2">
                {actor && (
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#111111] font-mono-tech text-[11px] text-[#F5F5F5]">
                    @{actor.login || actor.subject}
                  </span>
                )}
                {onLogout && (
                  <button type="button" onClick={onLogout} className="cmd-btn !px-2.5 !py-1.5" title="Cerrar sesión GitHub">
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Salir</span>
                  </button>
                )}
              </div>
            ) : (
              <select
                aria-label="Rol de Preview"
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                className="cmd-input text-[11.5px] font-mono-tech px-2.5 py-1.5 max-w-[205px]"
                title="Cambiar actor de Preview para probar RBAC (Owner / Operator / Player)"
              >
                {PREVIEW_TOKENS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="cmd-btn !px-2.5 !py-1.5"
              title="Actualizar estado desde el Gateway"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          </div>
        </header>

        {/* Environment reminder strip */}
        {actor && (
          <div className="px-4 lg:px-6 py-1.5 bg-[#111111] border-b border-white/[0.06] flex items-center justify-between gap-2 text-[11px] font-mono-tech text-[#929292] flex-wrap">
            <span>
              ACTOR: <strong className="text-[#F5F5F5]">@{actor.login || actor.subject}</strong> · ROLE:{' '}
              <strong className={actor.role === 'platform_owner' ? 'text-[#28C781]' : actor.role === 'org_owner' ? 'text-[#F0AE43]' : 'text-[#929292]'}>
                {actor.role.toUpperCase()}
              </strong>
            </span>
            <span>
              {isProd
                ? 'PRODUCCIÓN EN VIVO · GITHUB OAUTH + GEMINI + VANTS-BUS + DISCORD · POLÍTICA A0–A4'
                : 'PREVIEW AISLADO · DRY_RUN=TRUE · EXTERNAL_ACTIONS=FALSE · CERO IMPACTO EN PRODUCCIÓN'}
            </span>
          </div>
        )}

        {/* Active Interface Canvas */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
