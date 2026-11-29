/**
 * dsh-orchestrator — Host plugin, scaffold stage.
 *
 * Registers a virtual LLM route `dsh-orchestrator` so it appears in the model
 * picker. `stream()` is currently a pure passthrough to the configured planner
 * route; the planner -> executor -> review loop described in docs/research/ is
 * deliberately NOT implemented yet.
 *
 * The guard in `stream()` refuses a call whose provider/model already equals
 * the passthrough target, so a misconfigured route cannot recurse into itself.
 */
import type { Context } from '@deepseek-ai/cordis'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { Config } from './config.js'
import type { Config as OrchestratorConfig } from './config.js'

export { Config } from './config.js'
export type { Config as OrchestratorConfig } from './config.js'

export const name = 'dsh-orchestrator'
export const inject = ['llm']

const ROUTE = 'dsh-orchestrator'

class OrchestratorAdapter extends LlmAdapter {
  constructor(
    private readonly ctx: Context,
    private readonly config: OrchestratorConfig,
  ) {
    super()
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Orchestrator' }
  }

  override listModels(_provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve([{ provider: ROUTE, id: 'orchestrator', name: 'Orchestrator' }])
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: 'Orchestrator' })
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const provider = this.config.planner.provider.get()
    const model = this.config.planner.model.get()
    // Self-call guard: the passthrough target must not be the virtual route
    // itself (would recurse), and must be configured (empty → NO_ADAPTER).
    if (provider === ROUTE) {
      throw new Error(`dsh-orchestrator: passthrough target is the virtual route itself (${ROUTE}/${model})`)
    }
    if (!provider || !model) {
      throw new Error('dsh-orchestrator: planner provider/model not configured (run /orchestrator config)')
    }
    return this.ctx.llm.stream({ ...options, provider, model })
  }
}

export function apply(ctx: Context, config: OrchestratorConfig = Config({})): void {
  // registerAdapter's disposer is owned by this plugin's fiber via ctx.effect.
  ctx.llm.registerAdapter([ROUTE], new OrchestratorAdapter(ctx, config))
}
