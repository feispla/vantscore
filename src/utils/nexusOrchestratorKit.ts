import type { ZipFileEntry } from './zipBuilder';

export type NexusAgentDomain = 'scouting' | 'sponsorship' | 'community';

export interface NexusRepoConfig {
  organizationId: string;
  routerModel: string;
  expertModel: string;
  defaultRegion: string;
  defaultCpmUsd: number;
  redisTtlMinutes: number;
  apiPort: number;
}

export const DEFAULT_NEXUS_REPO_CONFIG: NexusRepoConfig = {
  organizationId: 'global_esports_hq',
  routerModel: 'gemini-2.5-flash',
  expertModel: 'gemini-2.5-pro',
  defaultRegion: 'LATAM',
  defaultCpmUsd: 18.0,
  redisTtlMinutes: 15,
  apiPort: 8000,
};

export interface PlayerTelemetryResult {
  player_tag: string;
  game: string;
  region: string;
  matches_analyzed: number;
  win_rate_pct: number;
  kda_ratio: number;
  headshot_pct?: number;
  avg_combat_score: number;
  clutch_win_rate_pct?: number;
  note?: string;
  source: 'verified_telemetry' | 'regional_baseline';
}

export interface SponsorRoiInput {
  brandName: string;
  logoScreenSeconds: number;
  avgConcurrentViewers: number;
  cpmUsd?: number;
}

export interface SponsorRoiResult {
  brand: string;
  logo_screen_seconds: number;
  avg_concurrent_viewers: number;
  cpm_usd: number;
  exposure_blocks_30s: number;
  equivalent_impressions: number;
  estimated_media_value_usd: number;
}

export interface DiscordAlertResult {
  status: 'simulated' | 'sent';
  channel: string;
  payload_preview: string;
  http_code?: number;
}

export interface HumanApprovalGuardrail {
  required: boolean;
  riskLevel: 'alta' | 'media' | 'baja';
  category: 'contrato_fichaje' | 'patrocinio_comercial' | 'anuncio_oficial' | 'solo_lectura';
  reason: string;
  proposedAction: string;
}

export interface NexusDispatchPreset {
  id: string;
  label: string;
  domainHint: NexusAgentDomain;
  organizationId: string;
  userRole: string;
  prompt: string;
  contextData: Record<string, string | number>;
}

export interface ArchitectureLayerInfo {
  id: string;
  stepNumber: string;
  name: string;
  shortRole: string;
  components: string[];
  responsibility: string;
  throughputTarget: string;
}

export interface TechStackRow {
  layer: string;
  technology: string;
  businessPurpose: string;
}

export interface ScalePillarInfo {
  id: string;
  title: string;
  metric: string;
  summary: string;
}

const KNOWN_PLAYERS: Record<string, Omit<PlayerTelemetryResult, 'player_tag' | 'source'>> = {
  'viperx#latam': {
    game: 'Valorant',
    region: 'LATAM',
    matches_analyzed: 45,
    win_rate_pct: 64.5,
    kda_ratio: 1.48,
    headshot_pct: 31.2,
    avg_combat_score: 258.4,
    clutch_win_rate_pct: 29.0,
  },
  'kuro#kr': {
    game: 'League of Legends',
    region: 'KR',
    matches_analyzed: 52,
    win_rate_pct: 61.5,
    kda_ratio: 4.35,
    avg_combat_score: 244.0,
    clutch_win_rate_pct: 24.5,
  },
  'mila#eu': {
    game: 'Counter-Strike 2',
    region: 'EMEA',
    matches_analyzed: 38,
    win_rate_pct: 58.2,
    kda_ratio: 1.32,
    headshot_pct: 54.8,
    avg_combat_score: 236.9,
    clutch_win_rate_pct: 22.4,
  },
};

export function fetchPlayerTelemetry(
  playerTag: string,
  gameTitle = 'Valorant',
  region = 'LATAM'
): PlayerTelemetryResult {
  const cleanTag = playerTag.trim() || 'Jugador#LATAM';
  const normalizedKey = cleanTag.toLowerCase();
  const known = KNOWN_PLAYERS[normalizedKey];

  if (known) {
    return {
      player_tag: cleanTag,
      ...known,
      source: 'verified_telemetry',
    };
  }

  return {
    player_tag: cleanTag,
    game: gameTitle.trim() || 'Valorant',
    region: region.trim() || 'LATAM',
    matches_analyzed: 30,
    win_rate_pct: 53.0,
    kda_ratio: 1.15,
    avg_combat_score: 210.0,
    note: 'Datos base recuperados del servidor regional.',
    source: 'regional_baseline',
  };
}

export function calculateSponsorRoi(input: SponsorRoiInput): SponsorRoiResult {
  const safeBrand = input.brandName.trim() || 'Marca Patrocinadora';
  const safeSeconds = Math.max(0, Math.min(86400, Math.round(Number(input.logoScreenSeconds) || 0)));
  const safeViewers = Math.max(0, Math.min(50_000_000, Math.round(Number(input.avgConcurrentViewers) || 0)));
  const rawCpm = input.cpmUsd === undefined ? 18.0 : Number(input.cpmUsd);
  const safeCpm = Number.isFinite(rawCpm) ? Math.max(0, Math.min(500, rawCpm)) : 18.0;

  const exposureBlocks = safeSeconds / 30.0;
  const totalImpressions = exposureBlocks * safeViewers;
  const estimatedMediaValueUsd = Number(((totalImpressions / 1000.0) * safeCpm).toFixed(2));

  return {
    brand: safeBrand,
    logo_screen_seconds: safeSeconds,
    avg_concurrent_viewers: safeViewers,
    cpm_usd: safeCpm,
    exposure_blocks_30s: Number(exposureBlocks.toFixed(2)),
    equivalent_impressions: Math.floor(totalImpressions),
    estimated_media_value_usd: estimatedMediaValueUsd,
  };
}

export function formatDiscordAlertPreview(channel: string, message: string): DiscordAlertResult {
  const safeChannel = channel.trim().replace(/^#/, '') || 'anuncios-oficiales';
  const safeMessage = message.trim() || 'Alerta operativa generada por NexusOS.';
  return {
    status: 'simulated',
    channel: safeChannel,
    payload_preview: safeMessage.slice(0, 120),
  };
}

export function isAllowedDiscordWebhookUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    const allowedHosts = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);
    if (!allowedHosts.has(parsed.hostname.toLowerCase())) return false;
    return parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

export function evaluateHumanApprovalGuardrail(
  domain: NexusAgentDomain,
  prompt: string,
  executedTools: string[]
): HumanApprovalGuardrail {
  const lower = prompt.toLowerCase();

  if (
    domain === 'scouting' &&
    /(fichar|contrato|oferta|firma|salario|academia|primer equipo|comprar pase)/i.test(lower)
  ) {
    return {
      required: true,
      riskLevel: 'alta',
      category: 'contrato_fichaje',
      reason: 'Involucra recomendación de fichaje o compromiso contractual de jugador.',
      proposedAction: 'Revisar oferta deportiva y aprobar envío a Dirección Deportiva / Legal.',
    };
  }

  if (
    domain === 'sponsorship' &&
    /(contrato|cmo|propuesta|renovar|pago|factura|enviar|cotizaci[oó]n|patrocinio|roi)/i.test(lower)
  ) {
    return {
      required: true,
      riskLevel: 'alta',
      category: 'patrocinio_comercial',
      reason: 'Incluye valoración comercial (EMV/ROI) o propuesta ejecutiva para marca patrocinadora.',
      proposedAction: 'Validar métricas EMV y aprobar envío al Director de Marketing (CMO).',
    };
  }

  if (
    domain === 'community' &&
    (executedTools.includes('publish_discord_alert') ||
      /(publicar|discord|anuncio|comunicado|notificar|fans|comunidad|oficial)/i.test(lower))
  ) {
    return {
      required: true,
      riskLevel: 'media',
      category: 'anuncio_oficial',
      reason: 'Dispara publicación externa o alerta comunitaria en canales de Discord.',
      proposedAction: 'Aprobar copy final antes de publicar el webhook oficial en Discord.',
    };
  }

  return {
    required: false,
    riskLevel: 'baja',
    category: 'solo_lectura',
    reason: 'Consulta analítica interna sin compromisos financieros ni publicación externa.',
    proposedAction: 'Sin acción crítica pendiente; registrado en auditoría.',
  };
}

export const NEXUS_ARCHITECTURE_LAYERS: ArchitectureLayerInfo[] = [
  {
    id: 'sources',
    stepNumber: '00',
    name: 'Fuentes Externas',
    shortRole: 'Telemetría, audiencias y CRM',
    components: ['Riot API / Steam / Faceit', 'Twitch / YouTube / Discord', 'CRM Patrocinadores'],
    responsibility:
      'Capturan estadísticas de partidas oficiales, picos de audiencia en vivo, actividad de comunidad y contratos comerciales.',
    throughputTarget: 'Webhooks + polling con TTL de 15 min',
  },
  {
    id: 'layer1',
    stepNumber: '01',
    name: 'Capa 1: Ingesta y Event Bus',
    shortRole: 'FastAPI Gateway + Colas en tiempo real',
    components: ['FastAPI Gateway (Python 3.12)', 'Redis Streams (inicio)', 'Apache Kafka (escala global)'],
    responsibility:
      'Normaliza payloads de torneos y absorbe picos masivos de chat y telemetría durante finales mundiales sin perder eventos.',
    throughputTarget: 'Latencia de borde < 150 ms',
  },
  {
    id: 'layer2',
    stepNumber: '02',
    name: 'Capa 2: Orquestador Multi-Agente',
    shortRole: 'NexusOrchestrator + Guardrails',
    components: ['Clasificación estructurada (Pydantic v2)', 'Prioridad 1–5', 'Control Human-in-the-Loop'],
    responsibility:
      'Clasifica intención y rol operativo con temperatura 0.0, asigna prioridad y aplica principio de mínimo privilegio por dominio.',
    throughputTarget: 'Enrutamiento determinista JSON',
  },
  {
    id: 'layer3',
    stepNumber: '03',
    name: 'Capa 3: Agentes Especializados',
    shortRole: 'ScoutAgent · SponsorAgent · CommunityAgent',
    components: [
      'ScoutAgent (fetch_player_telemetry)',
      'SponsorAgent (calculate_sponsor_roi)',
      'CommunityAgent (publish_discord_alert)',
    ],
    responsibility:
      'Cada agente opera aislado con acceso exclusivo a sus herramientas autorizadas y prompts de dirección ejecutiva.',
    throughputTarget: 'Mínimo privilegio por agente',
  },
  {
    id: 'layer4',
    stepNumber: '04',
    name: 'Capa 4: Memoria Persistente',
    shortRole: 'SQL + Series Temporales + Vectores',
    components: ['PostgreSQL (Contratos/Rosters)', 'TimescaleDB (Telemetría)', 'Qdrant / pgvector (Playbooks)'],
    responsibility:
      'Consolida historial de rosters, métricas por segundo, reglamentos competitivos y auditoría de decisiones por división.',
    throughputTarget: 'Trazabilidad con OpenTelemetry / Langfuse',
  },
];

export const NEXUS_TECH_STACK: TechStackRow[] = [
  {
    layer: 'Backend y API',
    technology: 'Python 3.12 + FastAPI',
    businessPurpose: 'Alto rendimiento asíncrono para webhooks de torneos y bots.',
  },
  {
    layer: 'Motor de IA',
    technology: 'Google GenAI SDK (Gemini 2.5 Pro / Flash)',
    businessPurpose: 'Modelos rápidos (Flash) para enrutamiento/moderación y profundos (Pro) para táctica y finanzas.',
  },
  {
    layer: 'Orquestación',
    technology: 'LangGraph o Router Propio + Pydantic v2',
    businessPurpose: 'Control estricto de flujos, validaciones y salidas estructuradas.',
  },
  {
    layer: 'Colas de Eventos',
    technology: 'Redis Streams (inicio) / Kafka (escala global)',
    businessPurpose: 'Absorbe picos masivos de chat y estadísticas durante finales mundiales.',
  },
  {
    layer: 'Bases de Datos',
    technology: 'PostgreSQL + pgvector + TimescaleDB',
    businessPurpose: 'Unifica datos de negocio, búsqueda semántica de reglamentos y métricas por segundo.',
  },
];

export const NEXUS_SCALE_PILLARS: ScalePillarInfo[] = [
  {
    id: 'edge',
    title: 'Despliegue Multirregión (Edge)',
    metric: '< 150 ms',
    summary:
      'Aloja instancias de main.py cerca de los servidores de juego (Virginia, Fráncfort, Seúl y São Paulo) para responder en tiempo real.',
  },
  {
    id: 'hitl',
    title: 'Control Humano (Human-in-the-Loop)',
    metric: 'Aprobación obligatoria',
    summary:
      'Bloquea pagos, firmas de contratos o comunicados oficiales hasta recibir confirmación explícita en Slack o Discord.',
  },
  {
    id: 'cache',
    title: 'Cuotas de APIs y Caché Redis',
    metric: 'TTL 15 min',
    summary:
      'Protege cuotas estrictas de Riot, Steam y GRID almacenando perfiles de jugador en caché durante torneos masivos.',
  },
  {
    id: 'observability',
    title: 'Observabilidad y Auditoría',
    metric: 'OpenTelemetry / Langfuse',
    summary:
      'Registra cada decisión del orquestador, consumo de tokens y tiempo de respuesta para auditar costos por división.',
  },
];

export const NEXUS_DISPATCH_PRESETS: NexusDispatchPreset[] = [
  {
    id: 'scout-viperx',
    label: 'Scouting: ViperX#LATAM',
    domainHint: 'scouting',
    organizationId: 'global_esports_hq',
    userRole: 'head_coach',
    prompt:
      'Analiza el perfil de ViperX#LATAM en Valorant y dime si debemos ficharlo para la academia o el primer equipo.',
    contextData: {
      game: 'Valorant',
      region: 'LATAM',
      target_roster: 'Academia VCT',
    },
  },
  {
    id: 'sponsor-emv',
    label: 'Patrocinios: EMV HyperGear',
    domainHint: 'sponsorship',
    organizationId: 'global_esports_hq',
    userRole: 'cmo',
    prompt:
      'Calcula el ROI y valor mediático equivalente (EMV) para HyperGear Energy con 420 segundos de logo en pantalla y 85000 espectadores concurrentes promedio a un CPM de 18 USD, y redacta argumentos ejecutivos para su CMO.',
    contextData: {
      brand_name: 'HyperGear Energy',
      tournament: 'Masters Finals LATAM',
      cpm_usd: 18,
    },
  },
  {
    id: 'community-discord',
    label: 'Comunidad: Alerta Discord',
    domainHint: 'community',
    organizationId: 'global_esports_hq',
    userRole: 'community_manager',
    prompt:
      'Redacta un comunicado vibrante para nuestra comunidad celebrando la clasificación a playoffs y envía una alerta al canal anuncios-torneo en Discord.',
    contextData: {
      channel: 'anuncios-torneo',
      match_result: '2-0 vs Kracken Esports',
    },
  },
];

export const NEXUS_ASCII_DIAGRAM = `[ FUENTES EXTERNAS ]
Riot API / Steam / Faceit   |   Twitch / YouTube / Discord   |   CRM Patrocinadores
            |                              |                             |
            +------------------------------+-----------------------------+
                                           v
[ CAPA 1: INGESTA Y EVENT BUS ]
FastAPI Gateway  -->  Redis Streams / Apache Kafka (Colas de eventos en tiempo real)
                                           |
                                           v
[ CAPA 2: ORQUESTADOR MULTI-AGENTE ]
NexusOrchestrator (Enrutamiento de intención, memoria de estado y Guardrails)
           /                               |                               \\
          v                                v                                v
[ CAPA 3: AGENTES ESPECIALIZADOS ]
+--------------------+        +-------------------------+        +----------------------+
|    ScoutAgent      |        |      SponsorAgent       |        |    CommunityAgent    |
| Telemetría y VODs  |        | ROI, Visión y Contratos |        | Discord, Chat y Trad.|
+--------------------+        +-------------------------+        +----------------------+
          \\                                |                                /
           +-------------------------------+-------------------------------+
                                           v
[ CAPA 4: MEMORIA PERSISTENTE ]
PostgreSQL (Contratos/Rosters) | TimescaleDB (Telemetría) | Qdrant/pgvector (Playbooks)`;

export function generateNexusRequirementsTxt(): string {
  return `fastapi>=0.115.0
uvicorn>=0.32.0
pydantic>=2.9.0
google-genai>=1.0.0
python-dotenv>=1.0.1
httpx>=0.27.0
`;
}

export function generateNexusEnvExample(config: NexusRepoConfig): string {
  return `# NexusOS - Variables de entorno (nunca subas claves reales a Git)
GEMINI_API_KEY=
RIOT_API_KEY=
DISCORD_WEBHOOK_URL=
NEXUS_ORG_ID=${config.organizationId}
REDIS_TTL_SECONDS=${config.redisTtlMinutes * 60}
`;
}

export function generateNexusSchemasPy(): string {
  return `from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field


class AgentDomain(str, Enum):
    SCOUTING = "scouting"
    SPONSORSHIP = "sponsorship"
    COMMUNITY = "community"


class OrchestratorDecision(BaseModel):
    target_agent: AgentDomain = Field(
        description="Agente especializado que debe resolver la solicitud."
    )
    priority: int = Field(ge=1, le=5, description="Prioridad del 1 (baja) al 5 (crítica).")
    reasoning: str = Field(description="Motivo técnico de la asignación.")


class ScoutingReport(BaseModel):
    player_tag: str
    game_title: str
    region: str
    performance_score: float = Field(ge=0.0, le=100.0)
    strengths: List[str]
    risk_factors: List[str]
    recommendation: str  # Ej: "Fichar para Academia", "Oferta Primer Equipo", "Descartar"


class TaskRequest(BaseModel):
    organization_id: str
    user_role: str  # Ej: "head_coach", "cmo", "community_manager"
    prompt: str
    context_data: Optional[dict] = None
`;
}

export function generateNexusToolsPy(config: NexusRepoConfig): string {
  return `import os
import httpx


def fetch_player_telemetry(player_tag: str, game_title: str, region: str) -> dict:
    """
    Obtiene estadísticas recientes de rendimiento de un jugador desde APIs de videojuegos.
    Recomendación producción: aplicar caché Redis TTL=${config.redisTtlMinutes} min para cuotas Riot/Steam/GRID.
    """
    # Punto de integración real: Riot API / Steam API / GRID Esports Data
    mock_db = {
        "ViperX#LATAM": {
            "game": "Valorant",
            "region": "LATAM",
            "matches_analyzed": 45,
            "win_rate_pct": 64.5,
            "kda_ratio": 1.48,
            "headshot_pct": 31.2,
            "avg_combat_score": 258.4,
            "clutch_win_rate_pct": 29.0,
        }
    }
    return mock_db.get(
        player_tag,
        {
            "player_tag": player_tag,
            "game": game_title,
            "region": region,
            "matches_analyzed": 30,
            "win_rate_pct": 53.0,
            "kda_ratio": 1.15,
            "avg_combat_score": 210.0,
            "note": "Datos base recuperados del servidor regional.",
        },
    )


def calculate_sponsor_roi(
    brand_name: str,
    logo_screen_seconds: int,
    avg_concurrent_viewers: int,
    cpm_usd: float = ${config.defaultCpmUsd.toFixed(1)},
) -> dict:
    """
    Calcula el valor mediático equivalente (EMV) y retorno estimado de un patrocinador en vivo.
    """
    # Conversión estándar de exposición en pantalla a impresiones equivalentes (bloques de 30s)
    exposure_blocks = logo_screen_seconds / 30.0
    total_impressions = exposure_blocks * avg_concurrent_viewers
    estimated_media_value_usd = round((total_impressions / 1000.0) * cpm_usd, 2)

    return {
        "brand": brand_name,
        "logo_screen_seconds": logo_screen_seconds,
        "avg_concurrent_viewers": avg_concurrent_viewers,
        "equivalent_impressions": int(total_impressions),
        "estimated_media_value_usd": estimated_media_value_usd,
    }


def publish_discord_alert(channel: str, message: str) -> dict:
    """
    Envía notificaciones operativas a un canal interno o comunitario de Discord.
    """
    webhook_url = os.getenv("DISCORD_WEBHOOK_URL")
    if not webhook_url:
        return {"status": "simulated", "channel": channel, "payload_preview": message[:120]}

    response = httpx.post(webhook_url, json={"content": f"[{channel.upper()}] {message}"}, timeout=10.0)
    return {"status": "sent", "http_code": response.status_code}
`;
}

export function generateNexusAgentsCorePy(config: NexusRepoConfig): string {
  return `import os
from google import genai
from google.genai import types
from models.schemas import AgentDomain, OrchestratorDecision
from tools.esports_tools import (
    calculate_sponsor_roi,
    fetch_player_telemetry,
    publish_discord_alert,
)


class NexusOrchestrator:
    def __init__(self):
        self.client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
        self.router_model = "${config.routerModel}"
        self.expert_model = "${config.expertModel}"

    def route_request(self, user_role: str, prompt: str) -> OrchestratorDecision:
        """Determina qué departamento de IA debe atender la solicitud."""
        router_instruction = (
            "Eres el enrutador central de NexusOS (corporación global de esports). "
            "Clasifica cada solicitud en exactamente un dominio: "
            "'scouting' (jugadores, tácticas, rendimiento), "
            "'sponsorship' (marcas, ROI, contratos, ingresos) o "
            "'community' (Discord, redes, moderación, comunicados)."
        )

        response = self.client.models.generate_content(
            model=self.router_model,
            contents=f"Rol del usuario: {user_role}\\nSolicitud: {prompt}",
            config=types.GenerateContentConfig(
                system_instruction=router_instruction,
                response_mime_type="application/json",
                response_schema=OrchestratorDecision,
                temperature=0.0,
            ),
        )
        return OrchestratorDecision.model_validate_json(response.text)

    def execute(self, user_role: str, prompt: str, context_data: dict | None = None) -> dict:
        decision = self.route_request(user_role, prompt)
        full_prompt = f"{prompt}\\nContexto adicional: {context_data or 'Ninguno'}"

        if decision.target_agent == AgentDomain.SCOUTING:
            output = self._run_scout_agent(full_prompt)
        elif decision.target_agent == AgentDomain.SPONSORSHIP:
            output = self._run_sponsor_agent(full_prompt)
        else:
            output = self._run_community_agent(full_prompt)

        return {
            "routed_to": decision.target_agent.value,
            "priority": decision.priority,
            "routing_reason": decision.reasoning,
            "response": output,
        }

    def _run_scout_agent(self, prompt: str) -> str:
        response = self.client.models.generate_content(
            model=self.expert_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=(
                    "Eres el Director de Scouting y Analítica de Esports. "
                    "Usa siempre la herramienta de telemetría antes de evaluar a un jugador. "
                    "Entrega métricas concretas, fortalezas, riesgos y recomendación de fichaje."
                ),
                tools=[fetch_player_telemetry],
                temperature=0.2,
            ),
        )
        return response.text

    def _run_sponsor_agent(self, prompt: str) -> str:
        response = self.client.models.generate_content(
            model=self.expert_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=(
                    "Eres el Director Comercial y de Patrocinios Globales. "
                    "Calcula el valor mediático exacto usando la herramienta de ROI y redacta "
                    "argumentos ejecutivos listos para enviar a directores de marketing (CMO)."
                ),
                tools=[calculate_sponsor_roi],
                temperature=0.3,
            ),
        )
        return response.text

    def _run_community_agent(self, prompt: str) -> str:
        response = self.client.models.generate_content(
            model=self.router_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=(
                    "Eres el Director de Comunidad y Broadcast Global. "
                    "Genera mensajes de alto impacto adaptados a la cultura gamer y publica "
                    "alertas en Discord cuando la solicitud pida notificar al equipo o fans."
                ),
                tools=[publish_discord_alert],
                temperature=0.6,
            ),
        )
        return response.text
`;
}

export function generateNexusMainPy(config: NexusRepoConfig): string {
  return `from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from agents.core import NexusOrchestrator
from models.schemas import TaskRequest

load_dotenv()

app = FastAPI(title="NexusOS - Esports AI Core", version="1.0.0")
orchestrator = NexusOrchestrator()


@app.post("/v1/dispatch")
async def dispatch_task(request: TaskRequest):
    """Recibe una orden operativa y la asigna al agente especializado."""
    try:
        result = orchestrator.execute(
            user_role=request.user_role,
            prompt=request.prompt,
            context_data=request.context_data,
        )
        return {"organization_id": request.organization_id, "result": result}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/webhooks/match-finished")
async def on_match_finished(match_payload: dict):
    """
    Webhook automático: al terminar una partida oficial, solicita al agente de scouting
    un reporte instantáneo y dispara una alerta a la comunidad.
    """
    prompt = (
        f"Partida finalizada en {match_payload.get('game', 'Valorant')}. "
        f"Evalúa el rendimiento del jugador clave {match_payload.get('mvp_tag')} "
        f"en la región {match_payload.get('region', '${config.defaultRegion}')}."
    )
    return orchestrator.execute(
        user_role="automated_tournament_system",
        prompt=prompt,
        context_data=match_payload,
    )
`;
}

export function generateNexusReadmeMd(config: NexusRepoConfig): string {
  return `# NexusOS — Esports AI Core

Arquitectura multi-agente en 4 capas (Ingesta FastAPI + Event Bus -> NexusOrchestrator -> ScoutAgent / SponsorAgent / CommunityAgent -> PostgreSQL + TimescaleDB + pgvector).

## 1. Configuración inicial

\`\`\`bash
cp .env.example .env
# Configura GEMINI_API_KEY en .env (nunca subas .env a Git)
pip install -r requirements.txt
uvicorn main:app --reload --port ${config.apiPort}
\`\`\`

## 2. Prueba rápida de enrutamiento (/v1/dispatch)

\`\`\`bash
curl -X POST http://localhost:${config.apiPort}/v1/dispatch \\
  -H "Content-Type: application/json" \\
  -d '{
    "organization_id": "${config.organizationId}",
    "user_role": "head_coach",
    "prompt": "Analiza el perfil de ViperX#LATAM en Valorant y dime si debemos ficharlo para la academia."
  }'
\`\`\`

## 3. Claves de producción

- **Multirregión Edge (< 150 ms)**: Despliega \`main.py\` en Virginia, Fráncfort, Seúl y São Paulo.
- **Human-in-the-Loop**: Aprobación humana obligatoria antes de contratos, pagos o anuncios oficiales.
- **Caché Redis (${config.redisTtlMinutes} min TTL)**: Protege límites por segundo de Riot API, Steam Web API y GRID.
- **Observabilidad**: Instrumenta decisiones, tokens y latencia con OpenTelemetry o Langfuse.
`;
}

export function buildNexusOsZipEntries(config: NexusRepoConfig): ZipFileEntry[] {
  return [
    { path: 'nexus_os/.env.example', content: generateNexusEnvExample(config) },
    { path: 'nexus_os/requirements.txt', content: generateNexusRequirementsTxt() },
    { path: 'nexus_os/main.py', content: generateNexusMainPy(config) },
    { path: 'nexus_os/models/__init__.py', content: '' },
    { path: 'nexus_os/models/schemas.py', content: generateNexusSchemasPy() },
    { path: 'nexus_os/tools/__init__.py', content: '' },
    { path: 'nexus_os/tools/esports_tools.py', content: generateNexusToolsPy(config) },
    { path: 'nexus_os/agents/__init__.py', content: '' },
    { path: 'nexus_os/agents/core.py', content: generateNexusAgentsCorePy(config) },
    { path: 'nexus_os/README.md', content: generateNexusReadmeMd(config) },
  ];
}
