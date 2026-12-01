export type Manifest = {
  id: string;
  name: string;
  description: string;
  version: string;
  apiVersion: number;
  ui: string;
};
export type Installed = Manifest & {
  enabled: boolean;
  previousVersion: string | null;
};
export type Snapshot = {
  installed: Installed[];
  catalog: Manifest[];
  version: string;
};
export type OpenRequest = { input?: unknown };
declare global {
  interface Window {
    desktop: {
      state(): Promise<Snapshot>;
      importZip(): Promise<Installed | null>;
      installBundled(id: string): Promise<Installed>;
      setEnabled(id: string, enabled: boolean): Promise<Installed>;
      rollback(id: string): Promise<Installed>;
      extension(id: string, method: string, args: unknown[]): Promise<unknown>;
      onProgress(
        callback: (update: { id: string; message: string }) => void,
      ): () => void;
    };
  }
}

export function messageOf(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );
}
