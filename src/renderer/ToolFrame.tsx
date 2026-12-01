import { useEffect, useLayoutEffect, useRef } from "react";
import { messageOf, type Manifest, type OpenRequest } from "./host";

type Props = {
  tool: Manifest;
  request: OpenRequest;
  active: boolean;
  open: (id: string, input?: unknown) => void;
};
const channel = "dev-workbench";
const methods = new Set([
  "getSetting",
  "setSetting",
  "chooseDirectory",
  "copyText",
  "invoke",
]);

export function ToolFrame({ tool, request, active, open }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const latest = useRef({ open, request });
  latest.current = { open, request };
  const origin = "workbench-extension://tool-" + tool.id;

  useLayoutEffect(() => {
    const handle = async (event: MessageEvent) => {
      const source = frame.current?.contentWindow;
      if (!source || event.source !== source || event.origin !== origin) return;
      const data = event.data;
      if (data?.channel !== channel) return;
      if (data.type === "ready") {
        ready.current = true;
        source.postMessage(
          { channel, type: "open", value: latest.current.request.input },
          origin,
        );
        return;
      }
      if (
        data.type !== "request" ||
        typeof data.requestId !== "string" ||
        !Array.isArray(data.args)
      )
        return;
      try {
        let value;
        if (data.method === "openTool")
          value = latest.current.open(data.args[0], data.args[1]);
        else {
          if (!methods.has(data.method)) throw new Error("未知的扩展接口");
          value = await window.desktop.extension(
            tool.id,
            data.method,
            data.args,
          );
        }
        source.postMessage(
          { channel, type: "response", requestId: data.requestId, value },
          origin,
        );
      } catch (error) {
        source.postMessage(
          {
            channel,
            type: "response",
            requestId: data.requestId,
            error: messageOf(error),
          },
          origin,
        );
      }
    };
    window.addEventListener("message", handle);
    const off = window.desktop.onProgress(({ id, message }) => {
      if (id === tool.id)
        frame.current?.contentWindow?.postMessage(
          { channel, type: "progress", value: message },
          origin,
        );
    });
    return () => {
      ready.current = false;
      window.removeEventListener("message", handle);
      off();
    };
  }, [tool.id, origin]);

  useEffect(() => {
    if (ready.current)
      frame.current?.contentWindow?.postMessage(
        { channel, type: "open", value: request.input },
        origin,
      );
  }, [request, origin]);

  return (
    <iframe
      hidden={!active}
      className="tool-frame"
      ref={frame}
      title={tool.name}
      sandbox="allow-scripts allow-same-origin"
      src={origin + "/" + tool.ui.split("/").map(encodeURIComponent).join("/")}
    />
  );
}
