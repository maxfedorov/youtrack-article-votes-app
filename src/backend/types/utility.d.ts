/**
 * Extracts RPC signature from HTTP handler function.
 * Converts handler context types to client-callable functions with Promise return types.
 * 
 * @template T - Handler function type
 * @returns Function signature for the generated API client
 * 
 * @example
 * // Backend handler
 * export default function handle(ctx: CtxPost<CreateBody, Response>) { ... }
 * export type Handle = typeof handle;
 * 
 * // Generated API client method
 * api.global.create: (body: CreateBody, query?: Partial<{}>) => Promise<Response>
 */
export type ExtractRPCFromHandler<T> = T extends (ctx: infer C) => void
  ? C extends {
      request: {json: () => infer Body; query: infer Query};
      response: {json: (object: infer Res) => void};
    }
    // GET and DELETE contexts type the body as `never`; POST and PUT carry a real one. Matching on
    // the request and response members, rather than on `CtxGet<…, string>`, keeps the extraction
    // working for scoped handlers: `string` is not a valid scope argument, and a union of every
    // scope's context is not assignable to one scope's, so the old form resolved to `never`.
    ? [Body] extends [never]
      ? (query?: Partial<Query>) => Promise<Res>
      : (body: Body, query?: Partial<Query>) => Promise<Res>
    : never
  : never;
