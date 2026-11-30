import { useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Radio, Webhook } from 'lucide-react';
import type { MatchEventProvider, MatchEventRecord } from '../../types/vantsCore';

interface VantsMatchEventsViewProps {
  events: MatchEventRecord[];
  isDispatching: boolean;
  onTriggerWebhook: (payload: {
    provider: MatchEventProvider;
    gameTitle: string;
    tournament: string;
    region: string;
    mvpTag: string;
    score: string;
  }) => Promise<void>;
}

const PROVIDERS: Array<{ id: MatchEventProvider; label: string; category: string }> = [
  { id: 'riot', label: 'Riot Games API', category: 'Valorant · LoL' },
  { id: 'steam', label: 'Steam Web API', category: 'CS2 · Dota 2' },
  { id: 'faceit', label: 'FACEIT Data API', category: 'Torneos competitivos' },
  { id: 'twitch', label: 'Twitch EventSub', category: 'Stream · Viewers' },
  { id: 'youtube', label: 'YouTube Live', category: 'Broadcast global' },
  { id: 'discord', label: 'Discord Gateway', category: 'Comunidad · Alertas' },
];

export function VantsMatchEventsView({
  events,
  isDispatching,
  onTriggerWebhook,
}: VantsMatchEventsViewProps) {
  const [provider, setProvider] = useState<MatchEventProvider>('riot');
  const [gameTitle, setGameTitle] = useState('Valorant');
  const [tournament, setTournament] = useState('VANTS Masters Playoffs LATAM');
  const [region, setRegion] = useState('LATAM');
  const [mvpTag, setMvpTag] = useState('ViperX#LATAM');
  const [score, setScore] = useState('2-0');
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!mvpTag.trim()) {
      setFormError('Indica el mvpTag del jugador destacado para simular el webhook.');
      return;
    }
    setFormError(null);
    await onTriggerWebhook({
      provider,
      gameTitle: gameTitle.trim() || 'Valorant',
      tournament: tournament.trim() || 'VANTS Masters Playoffs LATAM',
      region: region.trim() || 'LATAM',
      mvpTag: mvpTag.trim(),
      score: score.trim() || '2-0',
    });
  }

  return (
    <div className="space-y-6">
      {/* Connectors overview */}
      <section
        aria-labelledby="layer1-connectors-heading"
        className="rounded-lg border border-zinc-800 bg-[#111114] p-5"
      >
        <div className="pb-4 border-b border-zinc-800">
          <h2
            id="layer1-connectors-heading"
            className="text-sm font-semibold uppercase tracking-wider text-zinc-100 flex items-center gap-2"
          >
            <Webhook className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
            <span>Capa 1 · Conectores de ingesta y webhooks externos</span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Las credenciales privadas de Riot API, Steam, Faceit y Discord permanecen siempre en el
            servidor o Cloud Functions, nunca en el navegador.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {PROVIDERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setProvider(item.id)}
              className={`text-left rounded-md border p-3 transition-colors cursor-pointer ${
                provider === item.id
                  ? 'border-red-600 bg-red-950/30 text-zinc-50'
                  : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div className="text-xs font-semibold">{item.label}</div>
              <div className="text-[11px] font-mono text-zinc-500 mt-1">{item.category}</div>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Simulator Form */}
        <section
          aria-labelledby="webhook-simulator-heading"
          className="xl:col-span-5 rounded-lg border border-zinc-800 bg-[#111114] p-5"
        >
          <h2
            id="webhook-simulator-heading"
            className="text-sm font-semibold uppercase tracking-wider text-zinc-100 pb-4 border-b border-zinc-800"
          >
            Simulador de partida finalizada
          </h2>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="wh-provider"
                  className="block text-xs font-mono uppercase text-zinc-400 mb-1"
                >
                  Proveedor
                </label>
                <select
                  id="wh-provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as MatchEventProvider)}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-red-600 focus:outline-none"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wh-game"
                  className="block text-xs font-mono uppercase text-zinc-400 mb-1"
                >
                  Título
                </label>
                <input
                  id="wh-game"
                  type="text"
                  value={gameTitle}
                  onChange={(e) => setGameTitle(e.target.value)}
                  maxLength={64}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-red-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="wh-tournament"
                className="block text-xs font-mono uppercase text-zinc-400 mb-1"
              >
                Torneo
              </label>
              <input
                id="wh-tournament"
                type="text"
                value={tournament}
                onChange={(e) => setTournament(e.target.value)}
                maxLength={100}
                className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-red-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label
                  htmlFor="wh-region"
                  className="block text-xs font-mono uppercase text-zinc-400 mb-1"
                >
                  Región
                </label>
                <input
                  id="wh-region"
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  maxLength={32}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm font-mono text-zinc-100 focus:border-red-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="wh-mvp"
                  className="block text-xs font-mono uppercase text-zinc-400 mb-1"
                >
                  MVP Tag
                </label>
                <input
                  id="wh-mvp"
                  type="text"
                  value={mvpTag}
                  onChange={(e) => {
                    setMvpTag(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  maxLength={64}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm font-mono text-zinc-100 focus:border-red-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="wh-score"
                  className="block text-xs font-mono uppercase text-zinc-400 mb-1"
                >
                  Marcador
                </label>
                <input
                  id="wh-score"
                  type="text"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  maxLength={32}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm font-mono text-zinc-100 focus:border-red-600 focus:outline-none"
                />
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-md border border-red-800/80 bg-red-950/40 px-3 py-2 text-xs text-red-200 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isDispatching}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
            >
              {isDispatching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Procesando evento y generando scouting...</span>
                </>
              ) : (
                <>
                  <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Disparar webhook /match-finished</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Match Events Feed */}
        <section
          aria-labelledby="match-events-feed-heading"
          className="xl:col-span-7 rounded-lg border border-zinc-800 bg-[#111114] p-5"
        >
          <div className="pb-4 border-b border-zinc-800 flex items-center justify-between gap-2">
            <div>
              <h2
                id="match-events-feed-heading"
                className="text-sm font-semibold uppercase tracking-wider text-zinc-100"
              >
                Registro de eventos (match_events)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {events.length} evento{events.length === 1 ? '' : 's'} enlazado
                {events.length === 1 ? '' : 's'} a ai_tasks
              </p>
            </div>
          </div>

          {events.length === 0 ? (
            <p className="py-10 text-center text-sm text-zinc-400">
              Aún no se han recibido eventos de torneo.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 font-mono uppercase text-zinc-500">
                    <th className="py-2.5 pr-4 font-medium">Proveedor</th>
                    <th className="py-2.5 pr-4 font-medium">Torneo / Título</th>
                    <th className="py-2.5 pr-4 font-medium">MVP</th>
                    <th className="py-2.5 pr-4 font-medium">Marcador</th>
                    <th className="py-2.5 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {events.map((ev) => (
                    <tr key={ev.id} className="text-zinc-200">
                      <td className="py-3 pr-4 font-mono uppercase text-red-400 font-semibold whitespace-nowrap">
                        {ev.provider}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-zinc-100">{ev.tournament}</div>
                        <div className="text-zinc-500 font-mono">
                          {ev.gameTitle} · {ev.region} · {ev.createdAtLabel}
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-zinc-100 whitespace-nowrap">
                        {ev.mvpTag}
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap">
                        {ev.score}
                      </td>
                      <td className="py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 font-mono uppercase text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{ev.status}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
