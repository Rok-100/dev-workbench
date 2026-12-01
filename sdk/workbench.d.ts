export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: 1;
  description: string;
  ui: string;
  backend?: string;
}

export interface WorkbenchAPI {
  invoke<T = unknown>(command: string, input?: JsonValue): Promise<T>;
  getSetting<T = JsonValue>(key: string): Promise<T | null | undefined>;
  setSetting(key: string, value: JsonValue): Promise<void>;
  chooseDirectory(): Promise<string | null>;
  copyText(text: string): Promise<void>;
  openTool(id: string, input?: JsonValue): Promise<void>;
  onOpen(listener: (input?: JsonValue) => void): () => void;
  onProgress(listener: (message: string) => void): () => void;
}

export interface BackendContext {
  getSetting<T = JsonValue>(key: string): Promise<T | null | undefined>;
  setSetting(key: string, value: JsonValue): Promise<void>;
  progress(message: string): void;
}

declare global {
  interface Window {
    workbench: WorkbenchAPI;
  }
}
