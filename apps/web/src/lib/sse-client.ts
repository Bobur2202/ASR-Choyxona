export interface SseMessage {
  event: string;
  data: Record<string, unknown>;
}

/**
 * Connect to a Bearer-authenticated FastAPI SSE endpoint using fetch stream.
 * Reconnects cleanly with capped backoff on disconnect until disposed.
 */
export function subscribeProtectedSse(params: {
  url: string;
  token: string;
  onEvent: (msg: SseMessage) => void;
  onStatusChange?: (connected: boolean) => void;
}): () => void {
  const controller = new AbortController();
  let stopped = false;
  let retryDelayMs = 1500;

  async function pump() {
    while (!stopped) {
      try {
        const res = await fetch(params.url, {
          headers: {
            Accept: "text/event-stream",
            Authorization: `Bearer ${params.token}`,
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }
        params.onStatusChange?.(true);
        retryDelayMs = 1500;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            let eventName = "message";
            const dataLines: string[] = [];
            for (const line of frame.split("\n")) {
              if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length > 0) {
              try {
                const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
                params.onEvent({ event: eventName, data: parsed });
              } catch {
                params.onEvent({ event: eventName, data: {} });
              }
            }
          }
        }
      } catch {
        params.onStatusChange?.(false);
        if (stopped) break;
        await new Promise((r) => setTimeout(r, retryDelayMs));
        retryDelayMs = Math.min(retryDelayMs * 2, 15000);
      }
    }
  }

  void pump();
  return () => {
    stopped = true;
    controller.abort();
  };
}
