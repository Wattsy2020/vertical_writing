export function createConverter(module: WebAssembly.Module, assets: Fetcher): () => Promise<{
  readonly memoryBytes: number;
  convert(text: string, height: number): Response;
}>;
