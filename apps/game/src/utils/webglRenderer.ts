import { WebGLRenderer, type WebGLRendererParameters } from "three";

export type WebGLFaultReason = "unsupported" | "init-failed" | "context-lost";

export interface WebGLFaultState {
  reason: WebGLFaultReason;
  message?: string;
}

export type CreateSafeWebGLRendererResult =
  | { ok: true; renderer: WebGLRenderer }
  | { ok: false; fault: WebGLFaultState };

export interface SafeWebGLRendererDeps {
  checkSupport?: () => boolean;
  createRenderer?: (params: WebGLRendererParameters) => WebGLRenderer;
}

export interface WebGLContextEventHandlers {
  onContextLost: (event: Event) => void;
  onContextRestored: (event: Event) => void;
}

export interface DisposableWebGLRenderer {
  dispose: () => void;
  forceContextLoss?: () => void;
  domElement?: {
    parentNode: Node | null;
  };
}

const UNSUPPORTED_WEBGL_RE =
  /not supported|unsupported|webgl.*disabled|no webgl/i;

export function isWebGLEnvironmentSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    typeof window.WebGL2RenderingContext !== "undefined" ||
    typeof window.WebGLRenderingContext !== "undefined"
  );
}

function classifyInitError(error: unknown): WebGLFaultState {
  const message =
    error instanceof Error && error.message.trim()
      ? error.message.trim()
      : typeof error === "string" && error.trim()
        ? error.trim()
        : undefined;

  if (message && UNSUPPORTED_WEBGL_RE.test(message)) {
    return { reason: "unsupported", message };
  }

  return { reason: "init-failed", message };
}

export function createSafeWebGLRenderer(
  params: WebGLRendererParameters,
  deps?: SafeWebGLRendererDeps,
): CreateSafeWebGLRendererResult {
  const checkSupport = deps?.checkSupport ?? isWebGLEnvironmentSupported;
  if (!checkSupport()) {
    return {
      ok: false,
      fault: { reason: "unsupported" },
    };
  }

  const createRenderer =
    deps?.createRenderer ??
    ((options: WebGLRendererParameters) => new WebGLRenderer(options));

  try {
    const renderer = createRenderer(params);
    if (typeof renderer.getContext === "function" && !renderer.getContext()) {
      disposeWebGLRenderer(renderer);
      return {
        ok: false,
        fault: { reason: "init-failed" },
      };
    }
    return { ok: true, renderer };
  } catch (error) {
    return {
      ok: false,
      fault: classifyInitError(error),
    };
  }
}

export function bindWebGLContextEvents(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  handlers: WebGLContextEventHandlers,
): () => void {
  const handleContextLost = (event: Event) => {
    event.preventDefault();
    handlers.onContextLost(event);
  };

  const handleContextRestored = (event: Event) => {
    handlers.onContextRestored(event);
  };

  target.addEventListener("webglcontextlost", handleContextLost, false);
  target.addEventListener("webglcontextrestored", handleContextRestored, false);

  return () => {
    target.removeEventListener("webglcontextlost", handleContextLost, false);
    target.removeEventListener(
      "webglcontextrestored",
      handleContextRestored,
      false,
    );
  };
}

export function disposeWebGLRenderer(
  renderer: DisposableWebGLRenderer,
  host?: { removeChild: (child: Node) => Node } | null,
): void {
  try {
    renderer.dispose();
  } catch {
    // Ignore dispose errors during teardown
  }

  try {
    renderer.forceContextLoss?.();
  } catch {
    // Context may already be lost or unavailable
  }

  if (
    host &&
    renderer.domElement &&
    renderer.domElement.parentNode === (host as unknown as Node)
  ) {
    host.removeChild(renderer.domElement as unknown as Node);
  }
}
